import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { env } from './config/env.ts';
import { parsePositiveNumber } from './utils/parse-positive-number.ts';

/**
 * Заголовки безопасности (#856) и ограничение частоты запросов (#858).
 *
 * Контекст, который определяет настройки: сниппеты Runit встраиваются в чужие
 * страницы (уроки, статьи), а каждый клик «Выполнить» у читателя — это
 * исполнение кода на нашем сервере. Значит нельзя ни запрещать фрейминг всему
 * подряд, ни оставлять запуск кода без лимита.
 */

/** Лимиты подобраны так, чтобы не мешать человеку, но гасить автоматический абьюз. */
const LIMITS = {
  /** Запуск кода: дороже всего, поэтому строже всего. */
  runnerPerMinute: parsePositiveNumber(process.env.RATE_LIMIT_RUNNER, 12),
  /** Остальные процедуры: обычная работа в редакторе создаёт десятки запросов. */
  apiPerMinute: parsePositiveNumber(process.env.RATE_LIMIT_API, 300),
  /** oEmbed запрашивают площадки, ответ кэшируется на 5 минут. */
  oembedPerMinute: parsePositiveNumber(process.env.RATE_LIMIT_OEMBED, 60),
  /**
   * Вход, регистрация и смена пароля: перебор пароля общим лимитом 300/мин не
   * остановить. Порог накрывает весь префикс auth.* — в том числе
   * auth.changePassword, где угадывают текущий пароль.
   *
   * Этого недостаточно против ботнета: лимит по IP обходится распределением
   * запросов между адресами. Поэтому в дополнение к нему в authRouter.login
   * (#858) есть второй, независимый рубеж — счётчик неудач на конкретный
   * email в таблице login_attempts (см. src/auth/bruteforce.ts): его
   * распределением запросов по IP не обойти, потому что ключ — не адрес
   * клиента, а сам логин, который пытаются подобрать.
   */
  authPerMinute: parsePositiveNumber(process.env.RATE_LIMIT_AUTH, 10),
};

/**
 * Процедура tRPC, которую вызывает запрос, или null.
 *
 * Берётся из маршрута, а не из request.url. Пока адрес сравнивался строкой,
 * проверки обходились его написанием: `/TRPC/auth.login` не подпадал под лимит
 * вовсе, `/trpc/auth%2Elogin` — под общий вместо строгого, хотя роутер приводил
 * оба к той же процедуре. Здесь имя уже разобрано роутером, и tRPC получит
 * ровно его.
 *
 * Одно имя на запрос гарантирует allowBatching: false в index.ts.
 */
const procedureOf = (request: FastifyRequest): string | null => {
  if (!request.routeOptions.url?.startsWith('/trpc/')) return null;
  return (request.params as { path?: string }).path ?? null;
};

/**
 * Процедуры, где угадывают пароль: вход, регистрация, смена пароля.
 * users.createUser и users.getUserByEmail оставлены в списке: они стали
 * admin-only, но остаются точками, где перебор имел бы смысл.
 *
 * Список именно перечислен, а не задан префиксом `/trpc/auth.`: под префикс
 * попадали auth.me и auth.csrfToken, которые фронтенд вызывает при каждой
 * загрузке страницы. С лимитом 10/мин пятая перезагрузка (или несколько
 * открытых вкладок) отвечала 429 на восстановление сессии, и приложение
 * показывало вошедшего пользователя гостем. Эти процедуры требуют живой
 * сессии, подбирать в них нечего — им хватает общего лимита.
 */
const AUTH_PROCEDURES = new Set([
  'auth.login',
  'auth.register',
  'auth.changePassword',
  'users.createUser',
  'users.getUserByEmail',
]);

const BACKEND_ROUTES = ['/trpc', '/oembed', '/s/'];

/**
 * Что вообще считается запросом к бэкенду.
 *
 * Нужно с тех пор, как на PaaS интерфейс раздаёт сам Fastify (staticSite.ts):
 * лимит применим к работе, за которой стоит база или docker, а не к файлам
 * страницы. Одна загрузка редактора — это десятки запросов (Monaco приезжает
 * чанками), и под общим лимитом 300/мин вторая-третья перезагрузка отдавала бы
 * 429 вместо приложения. В docker-схеме этой развилки не было: до бэкенда
 * доходило только то, что Caddy ему проксировал.
 *
 * `/s/` здесь есть намеренно, хотя людям по этому пути уходит статика: ботам
 * там отдаётся HTML с метатегами, а он ходит в базу.
 */
const isBackendRequest = (request: FastifyRequest): boolean => {
  const route = request.routeOptions.url;
  if (route && BACKEND_ROUTES.some((prefix) => route.startsWith(prefix))) {
    return true;
  }
  // Маршрут не найден или это раздача файлов: смотрим на сам адрес. Регистр
  // роутер не различает, поэтому и здесь он не важен.
  const url = request.url.toLowerCase();
  return BACKEND_ROUTES.some((prefix) => url.startsWith(prefix));
};

/**
 * Что не проверяется на CSRF и почему.
 *
 * login/register/refresh — на этот момент у клиента ещё нет сессии, которую
 * можно было бы угнать этой атакой (см. CORS_ORIGIN и access/refresh cookie в
 * auth/plugins.ts). Токен, который они выдают, защищает все последующие мутации.
 *
 * runner.run — единственная мутация, доступная без сессии: гость запускает код
 * в редакторе и во встроенном виджете, и CSRF-токена у него нет вовсе. Требовать
 * его здесь означало бы сломать основную функцию сайта для неавторизованных.
 * Защищать тут нечего: запуск не меняет данные пользователя, а от абьюза стоит
 * отдельный лимит (LIMITS.runnerPerMinute) — злоумышленнику незачем ходить
 * через браузер жертвы, тот же запрос он сделает со своего сервера.
 *
 * Все остальные мутации меняют данные аккаунта, требуют сессии — а значит, у
 * клиента уже есть выданный вместе с ней токен.
 */
const CSRF_EXEMPT_PROCEDURES = new Set([
  'auth.login',
  'auth.register',
  'auth.refresh',
  'runner.run',
]);

/** Какой лимит действует на запрос. Имя входит в ключ счётчика. */
const limitOf = (request: FastifyRequest): { name: string; max: number } => {
  const procedure = procedureOf(request);
  if (procedure === 'runner.run') {
    return { name: 'runner', max: LIMITS.runnerPerMinute };
  }
  if (procedure && AUTH_PROCEDURES.has(procedure)) {
    return { name: 'auth', max: LIMITS.authPerMinute };
  }
  if (request.routeOptions.url === '/oembed') {
    return { name: 'oembed', max: LIMITS.oembedPerMinute };
  }
  return { name: 'api', max: LIMITS.apiPerMinute };
};

export async function registerSecurity(server: FastifyInstance): Promise<void> {
  await server.register(cors, {
    // Cookie с JWT (см. auth/plugins.ts) должны доходить до бэкенда, а браузер
    // отправляет их в кросс-сайтовых запросах только при credentials: true —
    // и только если Access-Control-Allow-Origin — конкретный origin, не '*'.
    origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
    credentials: true,
  });

  await server.register(helmet, {
    // Политика рассчитана на API и служебный HTML (/s/:code/meta) — в них нет ни
    // скриптов, ни стилей. К страницам приложения и embed-виджету она
    // неприменима, поэтому тот, кто их раздаёт, её снимает: в docker-схеме
    // заголовки задаёт Caddy (frontend/Caddyfile.docker), на PaaS — хук в
    // staticSite.ts. Иначе интерфейс встал бы белым экраном, а встраивание
    // сломалось бы политикой фрейминга.
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        // В /s/:code/meta нет скриптов и стилей — только текст и ссылка.
        baseUri: ["'self'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    // Клиенту незачем знать, чем мы отвечаем.
    hidePoweredBy: true,
    // HSTS включаем только в проде: в разработке ходим по http.
    strictTransportSecurity:
      process.env.NODE_ENV === 'production'
        ? { maxAge: 15_552_000, includeSubDomains: true }
        : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    // Ответы API — не документы, поэтому фрейминг API запрещаем целиком.
    xFrameOptions: { action: 'deny' },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    // Виджет живёт в iframe на чужом домене, а COEP ломает такие вложения.
    crossOriginEmbedderPolicy: false,
  });

  /**
   * Проверяем CSRF-токен только на мутациях (tRPC различает их HTTP-методом:
   * query — GET, mutation — POST) и только у запросов с сессией.
   *
   * Условие «есть cookie сессии» важно не для безопасности, а для внятности
   * ошибок. Атака подделки запроса имеет смысл лишь тогда, когда браузер жертвы
   * приложит её cookie: без них подделывать нечего — все мутации, меняющие
   * данные, требуют авторизации и ответят UNAUTHORIZED. Пока проверка стояла
   * раньше, гость получал на «Сохранить» сырой 403 CSRF вместо понятного
   * «нужно войти», и то же видел монитор ошибок.
   *
   * Любой запрос, принёсший cookie сессии, проверяется — то есть защита
   * остаётся ровно там, где от неё есть польза.
   */
  server.addHook('preHandler', (request, reply, done) => {
    const hasSession =
      request.cookies?.accessToken != null ||
      request.cookies?.refreshToken != null;

    const procedure = procedureOf(request);
    const isExempt = procedure != null && CSRF_EXEMPT_PROCEDURES.has(procedure);

    if (request.method !== 'POST' || !hasSession || isExempt) {
      done();
      return;
    }

    server.csrfProtection(request, reply, done);
  });

  await server.register(rateLimit, {
    global: true,
    // Разные лимиты по маршрутам: tRPC ходит одним путём /trpc/<процедура>,
    // поэтому отдельный контекст не нужен — см. limitOf.
    max: (request: FastifyRequest) => limitOf(request).max,
    timeWindow: '1 minute',
    // Health-check не должен получать 429: иначе оркестратор решит, что
    // приложение умерло, и начнёт перезапускать живой инстанс. Заодно из-под
    // лимита выведены файлы интерфейса — см. isBackendRequest.
    allowList: (request: FastifyRequest) => !isBackendRequest(request),
    /**
     * Ключ — адрес клиента по версии fastify (см. trustProxy в index.ts).
     *
     * Раньше здесь брался первый элемент X-Forwarded-For напрямую. Этот
     * заголовок подставляет кто угодно: меняя его в каждом запросе, клиент
     * получал новую корзину и обходил все лимиты — перебор пароля шёл без
     * ограничений. Обратная сторона той же ошибки: за нашим прокси, который
     * заголовок перезаписывает, все посетители попадали в один бакет, и один
     * скрипт мог выключить вход для всех.
     *
     * request.ip учитывает заголовок, только если запрос пришёл от прокси из
     * переменной TRUST_PROXY.
     *
     * Имя лимита в ключе разделяет счётчики. С общим счётчиком обычные запросы
     * расходовали строгие лимиты: десяток запросов при работе в редакторе — и
     * вход или запуск кода отвечал 429 с первой же попытки.
     */
    keyGenerator: (request: FastifyRequest) =>
      `${limitOf(request).name}:${request.ip}`,
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      error: 'Too Many Requests',
      message: `Слишком много запросов. Попробуйте через ${Math.ceil(context.ttl / 1000)} с.`,
    }),
  });
}
