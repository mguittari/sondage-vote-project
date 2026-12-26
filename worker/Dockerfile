FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 CONTRATS_DIR=/contrats/evenements
COPY worker/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY worker/ .
COPY contrats/evenements/ /contrats/evenements/
CMD ["python", "main.py"]
