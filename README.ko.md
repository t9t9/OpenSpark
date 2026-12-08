# OpenSpark

[English](README.md) | **한국어**

[llama.cpp](https://github.com/ggml-org/llama.cpp)로 로컬 모델과 대화하고, 코딩 에이전트 CLI(Claude Code, Codex, Grok, Antigravity)를
연결할 수 있는 가벼운 **Tauri v2 데스크톱 앱**입니다. 화면 구성은 Ollama 데스크톱 앱을 참고했습니다.

| 항목 | 내용 |
| --- | --- |
| 프레임워크 | Tauri 2 + Vite + TypeScript (UI 라이브러리 없음) |
| 채팅 백엔드 | `llama-server` (llama.cpp), 기본 모델 **Gemma 4 E2B** (`ggml-org/gemma-4-E2B-it-GGUF`) |
| 화면 | 새 채팅, 대화, 모델 선택기, Setting (일반, Link, 모델, 에이전트) |
| 저장 | 대화·설정은 WebView `localStorage`에만 저장 |

> 상태: UI 미리보기입니다. 로컬 모델과의 채팅은 실제로 동작하고, 그 외 모델 항목과 에이전트/도구 스위치는 아직 가짜(mock)입니다.

## 스크린샷

| Chat | 모델 선택기 |
| --- | --- |
| ![Chat](docs/screenshots/01-chat.png) | ![모델 선택기](docs/screenshots/02-model-picker.png) |

| Setting | Setting (more) |
| --- | --- |
| ![Setting](docs/screenshots/03-setting.png) | ![Setting more](docs/screenshots/04-setting-more.png) |

## 준비물 (Windows)

1. Node.js 18 이상
2. Rust (https://rustup.rs), `stable-x86_64-pc-windows-msvc`
3. Visual Studio Build Tools의 "C++를 사용한 데스크톱 개발"
4. WebView2 런타임 (Windows 10/11에는 대부분 설치되어 있음)
5. llama.cpp 릴리스 바이너리 (포함되어 있지 않음), 아래 참고

## 실행

```bat
npm install
npm run tauri:dev      :: 개발 모드 창 실행
npm run tauri:build    :: 설치 파일 생성 → src-tauri\target\release\bundle\(nsis|msi)
```

또는 `dev.cmd` / `build.cmd`를 더블클릭하세요. 브라우저로만 UI를 보려면 `npm run dev` 후 http://localhost:1420 을 엽니다
(llama.cpp 채팅과 Connect 기능은 데스크톱 앱에서만 동작합니다).

## 로컬 모델 (llama.cpp)

첫 메시지를 보낼 때 앱이 `127.0.0.1:11435`에서 `llama-server`를 시작하고 응답을 스트리밍합니다.
처음 실행하면 Gemma 4 E2B GGUF를 모델 폴더(기본 `~/.openspark/models`, Setting에서 변경 가능)로 내려받습니다.

llama.cpp Windows 릴리스를 `~/.openspark/bin` 아래에 백엔드별 폴더로 넣어 두세요.

| 폴더 | 빌드 | 사용 조건 |
| --- | --- | --- |
| `cuda13` | CUDA 13 | NVIDIA Blackwell (compute capability 12 이상) + 드라이버 580 이상 |
| `cuda12` | CUDA 12 | NVIDIA compute capability 5.0 ~ 11.x (예: RTX 3060) + 드라이버 551 이상 |
| `vulkan` | Vulkan | 그 외 전부 (AMD/Intel GPU, 오래된 드라이버). GPU가 없으면 CPU로 동작 |

실행할 때 `nvidia-smi`로 GPU를 확인해 빌드를 고릅니다. 고른 빌드가 바로 종료되면 Vulkan으로 다시 시도합니다.
VRAM이 4.5GB 이상이면 모든 레이어를 GPU에 올리고, 그보다 적으면 CPU로 실행합니다.
`OPENSPARK_LLAMA_SERVER` 환경 변수로 `llama-server.exe` 위치를 직접 지정할 수도 있습니다.

## Link (코딩 에이전트 CLI)

**Setting > Link**에서 **Connect**를 누르면 백그라운드에서 다음을 수행합니다.

1. CLI가 없으면 각 벤더의 공식 설치 스크립트로 설치합니다.
2. `~/.openspark/` 아래의 격리된 설정 폴더로 로컬 `llama-server`에 연결하고
   실행 스크립트 `~/.openspark/bin/openspark-<이름>.cmd`를 만듭니다. 사용 중인 기존 CLI 설정은 건드리지 않습니다.
3. 한 줄짜리 테스트 프롬프트로 연결을 확인합니다. 성공하면 LED가 초록색, 실패하면 빨간색과 함께 오류 내용이 표시됩니다.

| 앱 | 연결 방식 |
| --- | --- |
| Claude Code | Anthropic 호환 엔드포인트 (`/v1/messages`) |
| Codex | Responses API (`/v1/responses`) |
| Grok | OpenAI 호환 (`chat_completions`) |
| Antigravity | 로컬 모델 사용 불가 (Google 계정 모델만 지원). Connect는 CLI 설치와 실행 확인만 합니다 |

코딩 에이전트는 프롬프트가 길어서 Connect가 컨텍스트 길이를 32k 이상으로 올립니다.
연결된 앱은 채팅 모델 선택기의 **Cloud** 항목에 나타나지만, 이들과의 채팅은 아직 구현되지 않아 가짜 응답이 나옵니다.

## 단축키

| 키 | 동작 |
| --- | --- |
| Enter / Shift+Enter | 보내기 / 줄바꿈 |
| Ctrl+N | 새 채팅 |
| Ctrl+B | 사이드바 열기·닫기 |
| Ctrl+, | Setting |
| Esc | 모델 선택기 닫기 |

## 구조

```
src/main.ts          화면 렌더링·상태·이벤트, llama.cpp 스트리밍, Connect UI
src/styles.css       라이트/다크 테마
src/icons.ts         인라인 SVG 아이콘
src/markdown.ts      응답용 초경량 마크다운 렌더러
src/mock.ts          가짜 응답 (로컬이 아닌 모델용)
src-tauri/src/lib.rs llama-server 실행, GPU 감지, Tauri 명령
src-tauri/src/cli.rs Link용 CLI 설치·설정·확인
```
