# OpenSpark

**English** | [한국어](README.ko.md)

A lightweight **Tauri v2 desktop app** that chats with a local model through [llama.cpp](https://github.com/ggml-org/llama.cpp)
and can link coding-agent CLIs (Claude Code, Codex, Grok, Antigravity). The layout is inspired by the Ollama desktop app.

| | |
| --- | --- |
| Framework | Tauri 2 + Vite + TypeScript (no UI library) |
| Chat backend | `llama-server` (llama.cpp), default model **Gemma 4 E2B** (`ggml-org/gemma-4-E2B-it-GGUF`) |
| Screens | New chat, conversation, model picker, Setting (general, Link, model, agent) |
| Storage | Chats and settings live in the WebView `localStorage` only |

> Status: UI preview. Chat with the local model is real; the other model entries and agent/tool switches are still mock.

## Screenshots

| Chat | Model picker |
| --- | --- |
| ![Chat](docs/screenshots/01-chat.png) | ![Model picker](docs/screenshots/02-model-picker.png) |

| Setting | Setting (more) |
| --- | --- |
| ![Setting](docs/screenshots/03-setting.png) | ![Setting more](docs/screenshots/04-setting-more.png) |

## Requirements (Windows)

1. Node.js 18+
2. Rust (https://rustup.rs), `stable-x86_64-pc-windows-msvc`
3. Visual Studio Build Tools, "Desktop development with C++"
4. WebView2 runtime (already present on most Windows 10/11 systems)
5. llama.cpp release binaries (not bundled), see below

## Run

```bat
npm install
npm run tauri:dev      :: development window
npm run tauri:build    :: installer -> src-tauri\target\release\bundle\(nsis|msi)
```

Or double-click `dev.cmd` / `build.cmd`. To view only the UI in a browser, run `npm run dev` and open http://localhost:1420
(the llama.cpp and Connect features need the desktop app).

## Local model (llama.cpp)

The app starts `llama-server` on `127.0.0.1:11435` when you send the first message and streams the reply.
On first run it downloads the Gemma 4 E2B GGUF into the model folder (default `~/.openspark/models`, changeable in Setting).

Put the llama.cpp Windows release in one folder per backend under `~/.openspark/bin`:

| Folder | Build | Used when |
| --- | --- | --- |
| `cuda13` | CUDA 13 | NVIDIA Blackwell (compute capability 12+) and driver 580+ |
| `cuda12` | CUDA 12 | NVIDIA compute capability 5.0 to 11.x (for example RTX 3060) and driver 551+ |
| `vulkan` | Vulkan | everything else (AMD/Intel GPUs, old drivers); falls back to CPU without a GPU |

The GPU is detected with `nvidia-smi` at launch. If the chosen build exits immediately, the app retries with Vulkan.
All layers are offloaded to the GPU when it has at least 4.5 GB of VRAM, otherwise the model runs on the CPU.
You can also point `OPENSPARK_LLAMA_SERVER` at a `llama-server.exe`.

## Link (coding-agent CLIs)

In **Setting > Link**, **Connect** does the following in the background:

1. Installs the CLI with the vendor's official installer if it is missing.
2. Points it at the local `llama-server` through an isolated config folder under `~/.openspark/`
   (your own CLI settings are never modified) and writes a launcher script `~/.openspark/bin/openspark-<name>.cmd`.
3. Verifies the setup with a one-shot prompt. The LED turns green on success and red with the error text on failure.

| App | Connection |
| --- | --- |
| Claude Code | Anthropic-compatible endpoint (`/v1/messages`) |
| Codex | Responses API (`/v1/responses`) |
| Grok | OpenAI-compatible (`chat_completions`) |
| Antigravity | Cannot use the local model (Google account models only); Connect only installs and checks the CLI |

Coding agents send long prompts, so Connect raises the context length to at least 32k.
Connected apps appear under **Cloud** in the chat model picker; chatting with them is not implemented yet and still returns mock replies.

## Shortcuts

| Key | Action |
| --- | --- |
| Enter / Shift+Enter | Send / new line |
| Ctrl+N | New chat |
| Ctrl+B | Toggle sidebar |
| Ctrl+, | Setting |
| Esc | Close model picker |

## Structure

```
src/main.ts          rendering, state, events, llama.cpp streaming, Connect UI
src/styles.css       light/dark theme
src/icons.ts         inline SVG icons
src/markdown.ts      tiny markdown renderer for replies
src/mock.ts          mock replies (non-local models)
src-tauri/src/lib.rs llama-server launcher, GPU detection, Tauri commands
src-tauri/src/cli.rs CLI install / configure / verify for Link
```
