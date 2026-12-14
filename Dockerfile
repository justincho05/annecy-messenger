FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONUTF8=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
RUN useradd --uid 10001 --create-home messenger && mkdir /data && chown messenger:messenger /data
COPY requirements-ai.txt ./
RUN pip install --no-cache-dir -r requirements-ai.txt
COPY server.py messenger_api.py messenger_features.py messenger_ai.py maintenance.py migration_runner.py ui_locale.py schema.sql feature_schema.sql index.html features.js ui-icons.js ai-features.js ui-language.js workspace-ui.js workspace-ui.css ui-surfaces.js ui-surfaces.css team-directory.js messenger_ai_search.py ai-search.js ui-links.js ./
COPY migrations ./migrations
COPY node_bridge.py node_file_http.py node_dm.mjs node_store.mjs node_chat_actions.mjs node_files.mjs node_ai.mjs package-lock.json ./
COPY locales ./locales
COPY assets ./assets
USER messenger
ENV HOST=0.0.0.0 PORT=8766 CHAT_DB=/data/workspace.sqlite3 CHAT_BACKUP_DIR=/data/backups
EXPOSE 8766
CMD ["python", "server.py"]
