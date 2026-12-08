# OpenSpark (UI 미리보기)

Ollama 데스크톱 앱(`ollama-main/app/ui`)의 화면 구성만 참고해 만든 **가벼운 Tauri v2 데스크톱 앱 UI**입니다.
백엔드 연결 없이 모든 응답·모델 목록·연결 상태는 가짜(mock) 데이터입니다.

| 항목 | 내용 |
| --- | --- |
| 프레임워크 | Tauri 2 + Vite + TypeScript (React 등 UI 라이브러리 없음) |
| 프런트 번들 | JS 약 29KB + CSS 약 14KB (gzip 약 15KB) |
| 화면 | 새 채팅(시작 화면), 대화, 모델 선택기, 설정, 앱 연결 |
| 저장 | 대화·설정은 WebView localStorage에만 저장 |

## 준비물 (Windows)

1. Node.js 18 이상
2. Rust (https://rustup.rs) — `stable-x86_64-pc-windows-msvc`
3. Visual Studio Build Tools의 "C++를 사용한 데스크톱 개발"
4. WebView2 런타임 (Windows 10/11에는 대부분 설치되어 있음)

## 실행

```bat
npm install
npm run tauri:dev      :: 개발 모드 창 실행
npm run tauri:build    :: 설치 파일 생성 → src-tauri\target\release\bundle\(nsis|msi)
```

또는 `dev.cmd` / `build.cmd`를 더블클릭하세요. 브라우저로만 UI를 보려면 `npm run dev` 후 http://localhost:1420 을 엽니다.

## 단축키

| 키 | 동작 |
| --- | --- |
| Enter / Shift+Enter | 보내기 / 줄바꿈 |
| Ctrl+N | 새 채팅 |
| Ctrl+B | 사이드바 열기·닫기 |
| Ctrl+, | 설정 |
| Esc | 모델 선택기 닫기 |

## 구조

```
src/main.ts      화면 렌더링·상태·이벤트
src/styles.css   Ollama 스타일 기반 라이트/다크 테마
src/icons.ts     인라인 SVG 아이콘
src/markdown.ts  응답용 초경량 마크다운 렌더러
src/mock.ts      가짜 응답 (백엔드 연결 시 교체할 부분)
src-tauri/       Tauri 셸 (명령 없음)
```

백엔드를 붙일 때는 `main.ts`의 `startReply()`에서 `mockReply()` 대신 서버 스트리밍 응답을 쓰면 됩니다.

## Screenshots

| Chat | Model picker |
| --- | --- |
| ![Chat](docs/screenshots/01-chat.png) | ![Model picker](docs/screenshots/02-model-picker.png) |

| Setting | Setting (more) |
| --- | --- |
| ![Setting](docs/screenshots/03-setting.png) | ![Setting more](docs/screenshots/04-setting-more.png) |
