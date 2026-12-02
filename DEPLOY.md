# YouTube 초안 사이드카 배포 안내

## 1. 왜 Vercel에 못 올리는지

에디터는 Vite 정적 사이트로 Vercel에 배포할 수 있지만, YouTube 초안 사이드카는 별도의 Docker 호스트가 필요합니다. 사이드카는 `yt-dlp`, `ffmpeg`, ONNX 추론, `librosa` 분석을 사용하며 다운로드와 전사가 장시간 실행될 수 있습니다. 이러한 작업은 정적 호스팅과 서버리스 실행 시간·용량 제한에 맞지 않습니다.

## 2. Docker 이미지 빌드와 로컬 실행 테스트

저장소 루트에서 이미지를 빌드합니다.

```sh
docker build -f youtube-draft/Dockerfile -t orchestration-score-youtube-sidecar .
```

로컬 에디터 오리진을 허용해 컨테이너를 실행합니다.

```sh
docker run --rm \
  -p 8787:8787 \
  -e SIDECAR_CORS_ORIGINS=http://127.0.0.1:4173,http://localhost:4173 \
  orchestration-score-youtube-sidecar
```

다른 터미널에서 상태를 확인합니다.

```sh
curl http://127.0.0.1:8787/health
```

응답에 `"status":"ok"`가 포함되어야 합니다.

## 3. Docker 호스트에 올리기

Fly.io 또는 Railway 중 하나를 선택합니다.

### Fly.io

Fly CLI에 로그인한 뒤 저장소 루트에서 앱을 생성합니다.

```sh
fly auth login
fly launch --dockerfile youtube-draft/Dockerfile
```

생성된 설정에서 내부 포트가 `8787`인지 확인합니다. 배포된 에디터 오리진을 환경변수로 등록합니다.

```sh
fly secrets set SIDECAR_CORS_ORIGINS=https://orchestration-score.vercel.app
```

이미지를 배포합니다.

```sh
fly deploy --dockerfile youtube-draft/Dockerfile
```

배포 후 Fly.io가 제공한 공개 HTTPS URL의 `/health`를 확인합니다.

```sh
curl https://<앱-이름>.fly.dev/health
```

### Railway

1. Railway에서 이 GitHub 저장소를 연결해 새 서비스를 만듭니다.
2. 서비스의 Dockerfile 경로를 `youtube-draft/Dockerfile`로 지정합니다.
3. 빌드 컨텍스트는 저장소 루트로 지정합니다.
4. 환경변수에 다음 값을 추가합니다.

```text
SIDECAR_CORS_ORIGINS=https://orchestration-score.vercel.app
```

5. 배포합니다. Railway가 `PORT` 환경변수를 주입하면 사이드카가 자동으로 그 포트로 뜹니다 (없으면 8787). 별도 포트 설정은 필요 없습니다.
6. Railway가 제공한 공개 HTTPS 도메인의 `/health`를 확인합니다.

## 4. 환경변수와 YouTube 쿠키

배포된 에디터만 사이드카를 호출하도록 다음 환경변수를 설정합니다.

```text
SIDECAR_CORS_ORIGINS=https://orchestration-score.vercel.app
```

여러 오리진이 필요하면 쉼표로 구분합니다.

일부 YouTube 영상은 다운로드에 쿠키가 필요할 수 있습니다. 쿠키 파일을 Docker 이미지나 저장소에 넣지 마세요. 호스트의 시크릿 파일 또는 영구 볼륨으로 주입하고, 사이드카가 사용하는 쿠키 경로에 마운트해야 합니다. YouTube의 봇 차단이나 세션 만료로 다운로드가 실패하면 쿠키를 갱신해야 할 수 있습니다.

## 5. 에디터 연결

Vercel 프로젝트의 환경변수에 공개 사이드카 URL을 등록합니다.

```text
VITE_SIDECAR_URL=https://<사이드카-공개-URL>
```

`VITE_SIDECAR_URL`은 Vite 빌드 시점에 포함되는 변수이므로 값을 추가하거나 변경한 뒤 에디터를 반드시 재배포해야 합니다.

## 6. 동작 확인

1. 배포된 에디터를 엽니다.
2. YouTube URL을 입력하고 초안 작업을 생성합니다.
3. 작업이 `done` 상태에 도달하는지 확인합니다.
4. 생성된 MusicXML 초안이 에디터에서 열리는지 확인합니다.
