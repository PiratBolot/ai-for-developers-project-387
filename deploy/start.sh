#!/bin/sh
# Стартовая точка контейнера (корневой Dockerfile): поднимает встроенный
# PostgreSQL, затем nginx (порт $PORT: статика + прокси /api), затем backend.
set -eu

: "${PORT:=8080}"
export PORT

PGDATA=/var/lib/postgresql/data
SOCKET_DIR=/tmp
DB_NAME=calendar
DB_USER=calendar

# --- PostgreSQL: инициализация кластера при первом старте --------------------
if [ ! -f "$PGDATA/PG_VERSION" ]; then
    mkdir -p "$PGDATA"
    chown postgres:postgres "$PGDATA"
    # trust — только внутри контейнера: Postgres слушает localhost,
    # наружу не выставлен; данные эфемерны (см. README, раздел «Деплой»).
    su-exec postgres initdb -D "$PGDATA" \
        --username=postgres --locale=C --encoding=UTF8 -A trust
fi

# --- PostgreSQL: запуск (localhost-only, настройки под 512 МБ Render) --------
su-exec postgres pg_ctl -D "$PGDATA" -w -t 60 -l /tmp/postgres.log \
    -o "-k $SOCKET_DIR -c listen_addresses=127.0.0.1 -c shared_buffers=32MB -c max_connections=30" \
    start

# Роль и база — под дефолтный datasource из application.yml (calendar/calendar).
if ! su-exec postgres psql -h "$SOCKET_DIR" -tAc \
    "SELECT 1 FROM pg_roles WHERE rolname = '$DB_USER'" | grep -q 1; then
    su-exec postgres psql -h "$SOCKET_DIR" -v ON_ERROR_STOP=1 \
        -c "CREATE ROLE $DB_USER LOGIN PASSWORD 'calendar'"
fi
if ! su-exec postgres psql -h "$SOCKET_DIR" -tAc \
    "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" | grep -q 1; then
    su-exec postgres psql -h "$SOCKET_DIR" -v ON_ERROR_STOP=1 \
        -c "CREATE DATABASE $DB_NAME OWNER $DB_USER"
fi

# --- nginx: конфиг под $PORT, статика /srv/www, прокси /api -> backend -------
sed "s/__PORT__/$PORT/g" /app/nginx.conf > /etc/nginx/http.d/default.conf
nginx

# --- backend: Liquibase накатывает схему, затем приложение -------------------
exec su-exec nobody:nobody \
    java -XX:MaxRAMPercentage=65.0 -XX:+ExitOnOutOfMemoryError -jar /app/app.jar
