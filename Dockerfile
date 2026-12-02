FROM python:3.12-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg nodejs \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY youtube-draft/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY youtube-draft/youtube_draft ./youtube_draft

EXPOSE 8787

CMD ["python", "-m", "youtube_draft.server", "--host", "0.0.0.0", "--port", "8787"]
