import {
  type FastifyTRPCPluginOptions,
  fastifyTRPCPlugin,
} from '@trpc/server/adapters/fastify';
import { fastify } from 'fastify';

import { startLoginAttemptCleanup } from './auth/bruteforce.ts';
import { registerAuthPlugins } from './auth/plugins.ts';
import { env } from './config/env.ts';
import { createContext } from './context.ts';
import { runMigrations } from './db/connection.ts';
import { registerHealthRoute } from './health.ts';
import { registerMonitoring, reportError, sanitizeUrl } from './monitoring.ts';
import { registerOembedRoutes } from './oembed.ts';
import { type AppRouter, appRouter } from './router/index.ts';
import { runnerConfig } from './runner/config.ts';
import { prefetchImages } from './runner/images.ts';
import { startOrphanSweeper } from './runner/orphans.ts';
import { registerSecurity } from './security.ts';
import { registerStaticSite } from './staticSite.ts';

const getApp = async () => {
  try {
    await runMigrations();
  } catch (error) {
    console.error('Migration failed:', error);
    throw error;
  }

  /**
   * Предел размера тела запроса — первая линия защиты от простого способа
   * занять память сервера. Значение чуть больше самого крупного законного тела
   * (аватар до 700 000 символов base64 плюс служебные поля), чтобы отказ
   * получали только заведомо ненормальные запросы.
   *
   * Fastify по умолчанию ставит 1 МБ, и это работало, но молча: предел аватара
   * был выше лимита тела, поэтому крупная картинка получала 413 вместо
   * понятного сообщения. Теперь оба числа заданы явно и согласованы.
   */
  const BODY_LIMIT_BYTES = 1_000_000;

  const server = fastify({
    bodyLimit: BODY_LIMIT_BYTES,
    logger: {
      level: env.LOG_LEVEL,
      /**
       * Из лога запросов убрана строка запроса: tRPC кладёт в неё входные
       * данные процедуры, то есть в журнал попадали адреса почты, код сниппетов
       * и поисковые строки. Имя процедуры остаётся в пути — для разбора сбоя
       * этого достаточно.
       */
      serializers: {
        req(request) {
          return {
            method: request.method,
            url: sanitizeUrl(request.url),
            remoteAddress: request.ip,
          };
        },
      },
    },
    /**
     * Сколько прокси перед приложением считать доверенными (#858).
     *
     * Без этого fastify не разбирает X-Forwarded-For, а лимитер брал заголовок
     * напрямую — и обходился подстановкой любого значения. Теперь адрес
     * клиента определяет fastify, и заголовку верит, только если запрос пришёл
     * с адреса доверенного прокси. По умолчанию доверия нет — только адрес
     * сокета, подделать нельзя. Почему не число хопов — см. TRUST_PROXY в
     * config/env.ts.
     */
    trustProxy: env.TRUST_PROXY,
    routerOptions: {
      maxParamLength: 1000,
      caseSensitive: false,
      ignoreTrailingSlash: true,
    },
  });

  /*
   * Отладочных роутов здесь нет намеренно.
   *
   * Были два: `/` печатал страницу «WELCOME» со списком ВСЕХ процедур tRPC —
   * готовую карту API для того, кто ищет, что можно позвать, — и `/hello`,
   * отвечавший «Hello world». Ни один из них ничего не проверял: живость
   * приложения показывает /health (он же в HEALTHCHECK образа), а страницы
   * отдаёт фронтенд — Caddy в docker-схеме либо staticSite.ts на PaaS.
   */

  // Обработчик ошибок — раньше роутов, чтобы ловить сбои во всех из них.
  registerMonitoring(server);

  // cookie/JWT — до tRPC-контекста, которому они нужны для чтения пользователя.
  await registerAuthPlugins(server);

  // Заголовки безопасности и лимиты — до объявления роутов.
  await registerSecurity(server);

  registerHealthRoute(server);
  registerOembedRoutes(server);

  // Периодическая уборка login_attempts (#858) — без нового процесса/cron,
  // раз в час удаляет записи, по которым давно не было попыток входа.
  startLoginAttemptCleanup((error) =>
    reportError(error, { where: 'login-attempt-cleanup' }),
  );

  // Уборка контейнеров, переживших аварийное завершение прошлого процесса
  // (деплой, OOM, kill -9). Без этого вызова убитый на середине запуск
  // оставляет контейнер жить и жечь CPU: сам docker его не остановит.
  // Работает в фоне и молча — если docker недоступен, ничего не происходит.
  if (runnerConfig.enabled) {
    startOrphanSweeper();
    /**
     * Образы раннера должны быть на хосте до первого запуска: в обработчике
     * запроса мы их не тянем никогда (иначе первый же сниппет ждал бы
     * многоминутного скачивания). Локально их собирают, в проде — скачивают из
     * реестра, и делать это некому: раньше на новом стенде девять языков из
     * двенадцати отвечали «недоступно» при зелёном деплое.
     *
     * В фоне и без await: старт сервера ждать сети не должен, а итог попадает
     * в лог.
     */
    prefetchImages((message) => server.log.info(message));
  }

  try {
    await server.register(fastifyTRPCPlugin, {
      prefix: '/trpc',
      trpcOptions: {
        router: appRouter,
        createContext,
        /**
         * Пакетные запросы (`/trpc/a,b?batch=1`) выключены: лимиты и проверка
         * CSRF действуют на запрос целиком. В пакете десяток попыток входа
         * считался бы за одну, а мутация рядом с auth.login проходила бы без
         * CSRF-токена. Наш фронтенд пакетами не пользуется (httpLink).
         */
        allowBatching: false,
        onError({ path, error, req }) {
          reportError(error, { where: `trpc:${path}`, requestId: req.id });
        },
      } satisfies FastifyTRPCPluginOptions<AppRouter>['trpcOptions'],
    });
  } catch (error) {
    console.error('❌ Failed to register tRPC plugin:', error);
    throw error;
  }

  /**
   * Интерфейс — последним: внутри объявляется обработчик «не найдено», и он
   * должен видеть уже зарегистрированные маршруты API. Если каталога сборки
   * фронтенда нет (образ бэкенда, локальная разработка через Vite), вызов
   * ничего не делает и приложение остаётся чистым API.
   */
  await registerStaticSite(server);

  return server;
};

export default getApp;
