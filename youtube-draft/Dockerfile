FROM python:3.12-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg nodejs \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY youtube-draft/requirements.txt ./requirements.txt
# basic-pitch is installed --no-deps first: its plain install pulls
# tensorflow<2.15.1, which has no Python 3.12 wheel (and TensorFlow is
# never imported at runtime — inference runs on the bundled ONNX model).
RUN pip install --no-cache-dir --no-deps "basic-pitch==0.4.0" \
    && pip install --no-cache-dir -r requirements.txt

COPY youtube-draft/youtube_draft ./youtube_draft

# Homr OMR models (~149MB) are baked into the image so the first
# recognition job does not pay the download.
RUN homr --init || true

EXPOSE 8787

# Railway 등 호스트가 PORT 환경변수를 주입하면 그 포트로 뜬다. 없으면 8787.
CMD ["sh", "-c", "python -m youtube_draft.server --host 0.0.0.0 --port ${PORT:-8787}"]
