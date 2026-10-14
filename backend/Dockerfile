FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY content ./content
# При старте: создаём таблицы, загружаем курс (если база пуста) и запускаем API
CMD ["sh", "-c", "python -m app.cli seed && uvicorn app.main:app --host 0.0.0.0 --port 8000"]
