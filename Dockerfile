# Образ бэкенда Runit (Fastify + tRPC + Drizzle).
# Фронтенд собирается отдельно: frontend/Dockerfile (статика + Caddy).
#
# Нативных модулей в прод-дереве больше нет: драйвер PostgreSQL (postgres-js) —
# чистый JS. Прежний better-sqlite3 требовал в образе python3, make и g++ и
# компилировался node-gyp на каждой сборке — тулчейн и эти стадии удалены.
# Осталась одна оговорка: bcrypt тоже нативный, но у него есть готовые сборки
# под Node 24, и npm ci их скачивает.

# ---------- Прод-зависимости ----------
FROM node:24-slim AS prod-deps

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---------- Сборка ----------
FROM node:24-slim AS build

WORKDIR /app

# Слой зависимостей кэшируется отдельно от кода.
COPY package.json package-lock.json ./
# npm ci нужен полный (в т.ч. dev): tsc и drizzle-kit — devDependencies.
RUN npm ci

# Конфиг бэкенда лежит в src/tsconfig.json и наследует опции по цепочке:
# tsconfig.base.node.json (окружение Node) → tsconfig.base.json (общие). Без
# любого из двух файлов `tsc` падает на `extends`. Корневой tsconfig.json здесь
# не нужен: это список проектов для редактора и `tsc -b`, сборка обращается к
# src напрямую.
COPY tsconfig.base.json tsconfig.base.node.json ./
COPY src ./src

# Сборка — один `tsc`. Расширения в импортах стоят в исходниках (`./x.ts`), и
# компилятор сам заменяет их на `.js`. Раньше импорты писались без расширений,
# и после компиляции их дописывал скрипт из bin/ — без него
# `node dist/server.js` падал с ERR_MODULE_NOT_FOUND.
RUN npm run build

# ---------- Рантайм ----------
FROM node:24-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Миграции берутся из репозитория, а не из стадии сборки: они версионируются
# вместе с кодом. Раньше их генерировал `npm run build`, и в образ попадала
# свежая «нулевая» миграция — на втором деплое журнал в боевой БД считал бы её
# уже применённой, и изменения схемы молча не доехали бы.
COPY drizzle ./drizzle

# CLI Docker — рабочий инструмент раннера, а не отладочная утилита: код
# сниппетов исполняется командой `docker run`, и без бинарника серверное
# исполнение недоступно в принципе. Раньше образ его не содержал, а раннер
# отвечал «Docker CLI не найден» — то есть девять из двенадцати языков в проде
# не работали, притом что подключить сокет мы предлагали в docs/runner.md.
# Берётся готовый статический бинарник из официального образа: apt-тянет
# демон и systemd, которые контейнеру не нужны.
COPY --from=docker:27-cli /usr/local/bin/docker /usr/local/bin/docker

ENV PORT=3001
ENV HOST=0.0.0.0

# DATABASE_URL по умолчанию не задаётся намеренно: в production приложение
# требует её явно и падает на старте, если переменной нет (см. config/env.ts).
# Значение по умолчанию указывало бы на localhost, и контейнер молча поднялся
# бы на пустой базе вместо боевой.

RUN chown -R node:node /app
USER node

EXPOSE 3001

# Контейнер считается живым, только если приложение отвечает и видит БД.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Миграции прогоняются в src/index.ts при старте (runMigrations).
CMD ["node", "dist/server.js"]
