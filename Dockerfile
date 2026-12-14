FROM node:24-bookworm-slim
WORKDIR /app
RUN groupadd --gid 10001 messenger && useradd --uid 10001 --gid messenger messenger && mkdir /data && chown messenger:messenger /data
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY *.mjs *.js *.css *.html *.sql ./
COPY migrations ./migrations
COPY locales ./locales
COPY assets ./assets
USER messenger
ENV HOST=0.0.0.0 PORT=8766 CHAT_DB=/data/workspace.sqlite3 CHAT_BACKUP_DIR=/data/backups
EXPOSE 8766
CMD ["node", "server.mjs"]
