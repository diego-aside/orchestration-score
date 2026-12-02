# PoC-01: OSMD 렌더 + MusicXML 왕복 파이프라인

사보 에디터(Phase 1)의 기술 뼈대 검증용 스파이크. 데이터는 `그가 주신 선물` 피아노 인트로 1-2마디의 **전사 초안(검수 전)** 이며 연주·배포용이 아니다.

## 실행
```
npm install
npm run dev      # 개발 서버
npm run build    # tsc 타입체크 + vite build (dist/)
```

## 구성
- `public/present-b1-2.musicxml` — MusicXML 4.0, 확정 전사만 포함 (`tools/gen-musicxml.py`로 생성)
- `src/musicxml.ts` — DOMParser 파서 → 내부 모델(Score > Part > Measure > Note) → 직렬화. 외부 MusicXML 라이브러리 없음. 모델이 해석하지 않는 요소(attributes, direction)는 원문 그대로 보존
- `src/main.ts`, `index.html` — OSMD 렌더, DRAFT 배너, 검증 패널
- `public/reference-p1.png` — 원본 스캔 1쪽 (저작권 악보, 로컬 전용 — 저장소에 포함하지 않음)

## PoC 검증 항목
1. 렌더 성공 — 페이지 로드 시 OSMD가 악보를 그린다
2. 왕복 PASS — 원본과 왕복 후 MusicXML의 음표 수·음높이 목록 비교
3. 편집 데모 동작 — "2마디 Bb4 → A4" 버튼: 모델 수정 → 직렬화 → 재렌더 → 변경 내용 표시

## YouTube 초안 (배포본)

로컬에서는 환경변수 없이 기본 사이드카 주소 `http://127.0.0.1:8787`을 사용합니다. 배포본에서는 `VITE_SIDECAR_URL` 환경변수로 공개 사이드카 URL을 지정하고 다시 빌드·배포해야 합니다. 자세한 내용은 `youtube-draft/DEPLOY.md`를 참조하세요.
