# syntax=docker/dockerfile:1
# Образ всего приложения для деплоя (Render) и автоматической проверки:
# один контейнер = статика фронтенда (nginx) + backend (Spring Boot) +
# встроенный PostgreSQL. Внешних зависимостей нет: Liquibase накатывает
# схему на пустую БД при первом старте. Порт наружу — из переменной
# окружения PORT (требование урока про деплой); отдельно для dev-стека
# используется backend/Dockerfile и docker-compose.yml.

# --- 1. Статика фронтенда (Vite build) --------------------------------------
FROM node:26-alpine AS frontend-build
WORKDIR /src

# Версия pnpm синхронизирована с mise.toml (packageManager в package.json).
RUN npm install -g pnpm@10.24.0

# Манифесты отдельно — слой кэшируется, пока lockfile не меняется.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/api-client/package.json packages/api-client/
COPY frontend/package.json frontend/
RUN pnpm install --frozen-lockfile --filter @call-calendar/web...

COPY packages/api-client packages/api-client
COPY frontend frontend
# tsc фронтенда резолвит типы SDK через dist — поэтому сначала api-client.
RUN pnpm --filter @call-calendar/api-client build \
    && pnpm --filter @call-calendar/web build

# --- 2. Backend (Spring Boot jar) --------------------------------------------
FROM eclipse-temurin:25-jdk-alpine AS backend-build
WORKDIR /app

COPY --chmod=755 backend/mvnw mvnw
COPY backend/pom.xml ./
COPY backend/.mvn .mvn
# Прогрев кэша зависимостей Maven (best effort: не всё из плагинов выкачивается).
RUN ./mvnw -q -B dependency:go-offline

COPY backend/src src
RUN ./mvnw -q -B -DskipTests package

# --- 3. Runtime: nginx + PostgreSQL + JRE -------------------------------------
FROM eclipse-temurin:25-jre-alpine

# nginx — статика фронтенда и проксирование /api на backend;
# PostgreSQL — БД внутри контейнера (не внешний сервис);
# su-exec — запуск Postgres и java под непривилегированными пользователями.
# Версии apk не пинуем (DL3018): точные сборки Alpine-пакетов исчезают из
# репозитория при его обновлении; версия базового образа зафиксирована тегом.
# hadolint ignore=DL3018
RUN apk add --no-cache nginx postgresql su-exec

COPY --from=backend-build /app/target/calendar-*.jar /app/app.jar
COPY --from=frontend-build /src/frontend/dist /srv/www
COPY deploy/nginx.conf /app/nginx.conf
COPY --chmod=755 deploy/start.sh /app/start.sh

# Логи nginx — в stdout/stderr контейнера; кластер Postgres — в его каталог.
RUN ln -sf /dev/stdout /var/log/nginx/access.log \
    && ln -sf /dev/stderr /var/log/nginx/error.log \
    && mkdir -p /var/lib/postgresql/data \
    && chown -R postgres:postgres /var/lib/postgresql

# PORT — порт наружу (nginx); 18080 — внутренний порт backend за nginx.
ENV PORT=8080
ENV SERVER_PORT=18080
EXPOSE 8080

# Контейнер стартует как root: initdb/nginx требуют привилегий, сами
# процессы Postgres и java работают под postgres/nobody (см. start.sh).
ENTRYPOINT ["/app/start.sh"]
