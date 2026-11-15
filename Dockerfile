FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV PORT=8001
EXPOSE 8001
# one worker (jobs live in memory), many threads (downloads are I/O bound)
CMD gunicorn -w 1 --threads 16 --timeout 300 -b 0.0.0.0:$PORT app:app
