FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONUTF8=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
RUN useradd --uid 10001 --create-home messenger && mkdir /data && chown messenger:messenger /data
COPY requirements-ai.txt requirements-translation.txt ./
RUN pip install --no-cache-dir -r requirements-ai.txt -r requirements-translation.txt
COPY chat-language.js chat_translation.py room-summaries.js room_summaries.py server.py messenger_api.py messenger_features.py maintenance.py migration_runner.py schema.sql feature_schema.sql index.html features.js ui-icons.js ./
COPY migrations ./migrations
USER messenger
ENV HOST=0.0.0.0 PORT=8766 CHAT_DB=/data/workspace.sqlite3 CHAT_BACKUP_DIR=/data/backups
EXPOSE 8766
CMD ["python", "server.py"]
