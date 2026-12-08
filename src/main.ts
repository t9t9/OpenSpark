import "./styles.css";
import { icons, logo } from "./icons";
import { renderMarkdown, escapeHtml } from "./markdown";
import { mockReply, mockThinking } from "./mock";

// ---------------------------------------------------------------------------
// Types & state (UI only — no backend; everything is mocked and kept locally)
// ---------------------------------------------------------------------------
type Route = "chat" | "settings";
type Theme = "system" | "light" | "dark";

interface Message {
  role: "user" | "assistant";
  content: string;
  thinking?: string;
  attachments?: string[];
}
interface Chat {
  id: string;
  title: string;
  updatedAt: number;
  messages: Message[];
}
interface ModelInfo {
  name: string;
  size: string;
  think?: boolean;
  cloud?: boolean;
  local?: boolean; // served by the bundled llama.cpp server (everything else is still a mock)
}
interface Settings {
  theme: Theme;
  cloud: boolean;
  autoUpdate: boolean;
  expose: boolean;
  agentMode: boolean;
  toolsMode: boolean;
  modelDir: string;
  contextIdx: number;
}

const MODELS: ModelInfo[] = [
  { name: "OpenSpark 4.2", size: "", think: true, local: true },
];
const CONTEXT_STEPS = ["4k", "8k", "16k", "32k", "64k", "128k", "256k"];

const STORE_KEY = "openspark-ui-v1";
const defaults = {
  chats: [] as Chat[],
  model: MODELS[0].name,
  sidebarOpen: true,
  settings: {
    theme: "system",
    cloud: true,
    autoUpdate: true,
    expose: false,
    agentMode: true,
    toolsMode: false,
    modelDir: "C:\\Users\\사용자\\.openspark\\models",
    contextIdx: 1,
  } as Settings,
};

function load(): typeof defaults {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      // Saved before the llama.cpp backend existed: switch to the new default model once.
      if (!p.llamaDefault || !MODELS.some((m) => m.name === p.model)) p.model = defaults.model;
      return { ...defaults, ...p, settings: { ...defaults.settings, ...p.settings } };
    }
  } catch {
    /* storage unavailable — start fresh */
  }
  return structuredClone(defaults);
}

const persisted = load();
if (persisted.chats.length === 0) persisted.chats = seedChats();

const state = {
  ...persisted,
  route: "chat" as Route,
  currentId: "new",
  draft: "",
  attachments: [] as string[],
  webSearch: false,
  think: true,
  pickerOpen: false,
  pickerQuery: "",
  streaming: false,
  openThinking: new Set<string>(),
  moreOpen: false,
};

// The placeholder model folder from the UI preview is replaced by the real default (~/.openspark/models).
if (state.settings.modelDir.includes("사용자")) {
  (window as unknown as { __TAURI_INTERNALS__?: { invoke: (c: string) => Promise<string> } }).__TAURI_INTERNALS__
    ?.invoke("default_model_dir")
    .then((dir) => {
      state.settings.modelDir = dir;
      save();
      if (state.route === "settings") render();
    })
    .catch(() => {});
}

function save() {
  try {
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({ chats: state.chats, model: state.model, sidebarOpen: state.sidebarOpen, settings: state.settings, llamaDefault: true }),
    );
  } catch {
    /* ignore */
  }
}

function seedChats(): Chat[] {
  const now = Date.now();
  const day = 86_400_000;
  return [
    {
      id: uid(),
      title: "OpenSpark 에이전트 구조 설명",
      updatedAt: now - 1000 * 60 * 20,
      messages: [
        { role: "user", content: "OpenSpark 에이전트 구조를 간단히 설명해줘" },
        { role: "assistant", content: mockReply("OpenSpark 에이전트 구조"), thinking: mockThinking("에이전트 구조") },
      ],
    },
    { id: uid(), title: "회의록 요약 템플릿", updatedAt: now - day - 5000, messages: [{ role: "user", content: "회의록 요약 템플릿 만들어줘" }, { role: "assistant", content: mockReply("회의록 요약 템플릿") }] },
    { id: uid(), title: "Python CSV 정리 스크립트", updatedAt: now - day * 3, messages: [{ role: "user", content: "CSV 중복 제거 스크립트" }, { role: "assistant", content: mockReply("CSV 정리") }] },
    { id: uid(), title: "로컬 모델 성능 비교", updatedAt: now - day * 12, messages: [{ role: "user", content: "로컬 모델 성능 비교해줘" }, { role: "assistant", content: mockReply("로컬 모델 비교") }] },
  ];
}

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------
const media = window.matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const t = state.settings.theme;
  const dark = t === "dark" || (t === "system" && media.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
media.addEventListener("change", applyTheme);

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
const app = document.getElementById("app")!;
const currentChat = () => state.chats.find((c) => c.id === state.currentId);
// Link apps that are "Connected" show up as extra (Cloud) models in the picker.
const allModels = (): ModelInfo[] => [
  ...MODELS,
  ...APPS.filter((a) => ledOf(a.id) === "ok").map((a) => ({ name: a.name, size: "", think: true, cloud: true }) as ModelInfo),
];
const currentModel = () => allModels().find((m) => m.name === state.model) ?? MODELS[0];

function render() {
  const focused = document.activeElement as HTMLElement | null;
  const focusId = focused?.id;
  const sel = focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement ? [focused.selectionStart, focused.selectionEnd] : null;

  const titles: Record<Route, string> = { chat: "", settings: "Setting" };
  const title = titles[state.route];

  app.innerHTML = `
    <div class="layout ${state.sidebarOpen ? "sidebar-open" : ""}">
      <div class="topbar-controls">
        <button class="icon-btn" data-act="toggle-sidebar" title="${state.sidebarOpen ? "사이드바 숨기기" : "사이드바 보기"}">${icons.sidebar}</button>
        ${!title ? `<button class="icon-btn ${state.sidebarOpen ? "hidden" : ""}" data-act="new-chat" title="Chat">${icons.newChat}</button>` : ""}
      </div>
      <aside class="sidebar ${state.sidebarOpen ? "open" : ""}">
        <div class="sidebar-spacer"></div>
        ${state.sidebarOpen ? renderSidebar() : ""}
      </aside>
      <main class="main">
        ${title ? `<div class="main-header"><h1>${title}</h1></div>` : `<div class="main-header"></div>`}
        ${state.route === "chat" ? renderChat() : renderSettings()}
      </main>
    </div>
    <div class="toast" id="toast"></div>`;

  // restore focus / caret after re-render
  if (focusId) {
    const el = document.getElementById(focusId) as HTMLTextAreaElement | HTMLInputElement | null;
    if (el) {
      el.focus();
      if (sel && sel[0] != null) el.setSelectionRange(sel[0], sel[1] ?? sel[0]);
    }
  }
  const ta = document.getElementById("prompt") as HTMLTextAreaElement | null;
  if (ta) autosize(ta);
  scrollMessages(false);
}

function renderSidebar() {
  const nav = (r: Route, icon: string, label: string) =>
    `<button class="nav-item ${state.route === r ? "active" : ""}" data-act="route" data-route="${r}">${icon}<span>${label}</span></button>`;

  const sorted = [...state.chats].sort((a, b) => b.updatedAt - a.updatedAt);
  const history = sorted.length
    ? `<div class="history-group">${sorted
        .map(
          (c) => `
          <div class="history-item ${state.route === "chat" && c.id === state.currentId ? "active" : ""}">
            <button class="history-title" data-act="open-chat" data-id="${c.id}" title="${escapeHtml(c.title)}">${escapeHtml(c.title)}</button>
            <button class="history-del" data-act="delete-chat" data-id="${c.id}" title="삭제">${icons.trash}</button>
          </div>`,
        )
        .join("")}</div>`
    : `<div class="history-empty">대화 기록이 없습니다</div>`;

  return `
    <nav class="nav">
      <button class="nav-item ${state.route === "chat" && state.currentId === "new" ? "active" : ""}" data-act="new-chat">${icons.newChat}<span>Chat</span></button>
      ${nav("settings", icons.settings, "Setting")}
    </nav>
    <div class="history">${history}</div>`;
}

function renderChat() {
  const chat = currentChat();
  const empty = !chat || chat.messages.length === 0;
  if (empty) {
    return `
      <div class="chat empty">
        <div class="welcome">
          ${logo}
          <h2>무엇을 도와드릴까요?</h2>
          <p>OpenSpark 로컬 에이전트와 대화를 시작하세요</p>
        </div>
        <div class="form-wrap">${renderForm()}</div>
      </div>`;
  }
  return `
    <div class="chat">
      <section class="messages" id="messages">
        <div class="messages-inner">
          ${chat!.messages.map((m, i) => renderMessage(chat!, m, i)).join("")}
        </div>
      </section>
      <div class="form-wrap">${renderForm()}<div class="form-hint">OpenSpark는 실수를 할 수 있습니다. 중요한 정보는 확인하세요.</div></div>
    </div>`;
}

function renderMessage(chat: Chat, m: Message, i: number) {
  if (m.role === "user") {
    const att = m.attachments?.length
      ? `<div class="attachments" style="padding:0 0 6px;justify-content:flex-end">${m.attachments.map((a) => `<div class="attachment">${icons.doc}<span>${escapeHtml(a)}</span></div>`).join("")}</div>`
      : "";
    return `
      <div class="msg-user">
        ${att}
        <div class="bubble">${escapeHtml(m.content)}</div>
        <div class="msg-actions">
          <button class="mini-btn" data-act="copy" data-i="${i}" title="복사">${icons.copy}</button>
          <button class="mini-btn" data-act="edit" data-i="${i}" title="수정">${icons.edit}</button>
        </div>
      </div>`;
  }
  const key = `${chat.id}:${i}`;
  const isLast = i === chat.messages.length - 1;
  const live = isLast && state.streaming;
  const open = state.openThinking.has(key);
  const thinking = m.thinking
    ? `<div class="thinking"><button class="thinking-toggle ${open ? "open" : ""}" data-act="toggle-thinking" data-key="${key}">${icons.chevronRight}<span>${live && !m.content ? "생각하는 중…" : "생각 과정 보기"}</span></button></div>
       ${open ? `<div class="thinking-body">${escapeHtml(m.thinking)}</div>` : ""}`
    : "";
  const body = m.content
    ? renderMarkdown(m.content)
    : live
      ? `<div class="typing"><span></span><span></span><span></span></div>`
      : "";
  return `
    <div class="msg-assistant" id="msg-${i}">
      ${thinking}
      <div class="md">${body}</div>
      ${live ? "" : `<div class="msg-actions">
        <button class="mini-btn" data-act="copy" data-i="${i}" title="복사">${icons.copy}</button>
        ${isLast ? `<button class="mini-btn" data-act="regenerate" title="다시 생성">${icons.refresh}</button>` : ""}
      </div>`}
    </div>`;
}

function renderForm() {
  const model = currentModel();
  const canSend = state.draft.trim().length > 0 || state.attachments.length > 0;
  const atts = state.attachments.length
    ? `<div class="attachments">${state.attachments
        .map((a, i) => `<div class="attachment">${icons.doc}<span>${escapeHtml(a)}</span><button class="x" data-act="remove-att" data-i="${i}" title="제거">${icons.x}</button></div>`)
        .join("")}</div>`
    : "";
  return `
    <div class="chat-form">
      ${atts}
      <textarea id="prompt" rows="1" placeholder="메시지를 입력하세요" ${state.streaming ? "" : ""}>${escapeHtml(state.draft)}</textarea>
      <div class="form-row">
        <button class="round-btn" data-act="attach" title="파일 첨부">${icons.plus}</button>
        <button class="round-btn ${state.webSearch ? "on" : ""}" data-act="toggle-web" title="웹 검색">${icons.globe}</button>
        <div class="spacer"></div>
        <div class="model-picker">
          <button class="model-btn" data-act="toggle-picker" title="모델 선택">
            ${model.cloud ? icons.cloud.replace("<svg", '<svg style="width:14px;height:14px;opacity:.7"') : ""}<span>${escapeHtml(model.name)}</span>${icons.chevronDown}
          </button>
          ${state.pickerOpen ? renderPicker() : ""}
        </div>
        ${
          state.streaming
            ? `<button class="send-btn" data-act="stop" title="중지">${icons.stop}</button>`
            : `<button class="send-btn" data-act="send" title="보내기" ${canSend ? "" : "disabled"}>${icons.arrowUp}</button>`
        }
      </div>
    </div>`;
}

function renderPicker() {
  const q = state.pickerQuery.toLowerCase();
  const list = allModels().filter((m) => m.name.toLowerCase().includes(q));
  const local = list.filter((m) => !m.cloud);
  const cloud = list.filter((m) => m.cloud);
  const item = (m: ModelInfo) => `
    <button class="popover-item" data-act="pick-model" data-name="${m.name}">
      <span class="name">${m.name}</span>
      ${m.size ? `<span class="tag">${m.size}</span>` : ""}
      ${m.name === state.model ? `<span class="check">${icons.check}</span>` : `<span style="width:16px"></span>`}
    </button>`;
  return `
    <div class="popover" data-popover>
      <div class="popover-list">
        ${local.length ? `<div class="popover-section">Local</div>${local.map(item).join("")}` : ""}
        ${cloud.length ? `<div class="popover-section">Cloud</div>${cloud.map(item).join("")}` : ""}
        ${!local.length && !cloud.length ? `<div class="popover-section" style="padding:12px">검색 결과 없음</div>` : ""}
      </div>
    </div>`;
}

function sw(key: keyof Settings, on: boolean) {
  return `<button class="switch ${on ? "on" : ""}" role="switch" aria-checked="${on}" data-act="toggle-setting" data-key="${key}"></button>`;
}

function renderSettings() {
  const s = state.settings;
  const row = (icon: string, label: string, desc: string, control: string, extra = "") => `
    <div class="row">
      <span class="row-icon">${icon}</span>
      <div class="row-text"><div class="row-label">${label}</div><div class="row-desc">${desc}</div>${extra}</div>
      ${control}
    </div>`;
  const theme = (t: Theme, label: string) => `<button class="${s.theme === t ? "active" : ""}" data-act="theme" data-theme="${t}">${label}</button>`;

  return `
    <div class="page"><div class="page-inner">
      <div class="card">
        <div class="card-title">일반</div>
        ${row(icons.sun, "테마", "시스템 설정을 따르거나 직접 선택합니다", `<div class="segmented">${theme("system", "시스템")}${theme("light", "라이트")}${theme("dark", "다크")}</div>`)}
        ${row(icons.download, "업데이트 자동 다운로드", "새 버전이 나오면 백그라운드에서 받아 둡니다", sw("autoUpdate", s.autoUpdate))}
      </div>

      ${renderApps()}

      ${state.moreOpen ? `
      <div class="card">
        <div class="card-title">모델</div>
        ${row(icons.folder, "모델 위치", "모델 파일이 저장되는 폴더", `<button class="btn" data-act="pick-folder">변경</button>`, `<div class="path-field" title="${escapeHtml(s.modelDir)}">${escapeHtml(s.modelDir)}</div>`)}
        <div class="row" style="padding-bottom:6px">
          <span class="row-icon">${icons.cpu}</span>
          <div class="row-text"><div class="row-label">컨텍스트 길이</div><div class="row-desc">길수록 긴 대화를 기억하지만 메모리를 더 사용합니다</div></div>
          <span class="row-label">${CONTEXT_STEPS[s.contextIdx]}</span>
        </div>
        <div class="slider-wrap">
          <input id="ctx" type="range" min="0" max="${CONTEXT_STEPS.length - 1}" step="1" value="${s.contextIdx}" />
          <div class="slider-labels">${CONTEXT_STEPS.map((c, i) => `<span class="${i === s.contextIdx ? "active" : ""}">${c}</span>`).join("")}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">에이전트</div>
        ${row(icons.bolt, "에이전트 모드", "여러 단계를 스스로 계획하고 실행합니다", sw("agentMode", s.agentMode))}
        ${row(icons.settings, "도구 모드", "파일·셸·브라우저 도구 호출을 허용합니다", sw("toolsMode", s.toolsMode))}
      </div>
      `: ""}

      <div style="display:flex;justify-content:center"><button class="btn" data-act="toggle-more">${state.moreOpen ? "less" : "more"}</button></div>

      <div class="page-footer">
        OpenSpark 0.1.0 (UI 미리보기) · <button style="text-decoration:underline" data-act="reset">설정 초기화</button>
      </div>
    </div></div>`;
}

const APPS = [
  { id: "claude-code", name: "Claude Code", kind: "코딩 에이전트", color: "#d97757", letter: "C", desc: "터미널 코딩 에이전트에서 OpenSpark 모델을 사용합니다.", cmd: "openspark launch claude" },
  { id: "codex", name: "Codex", kind: "코딩 에이전트", color: "#111827", letter: "X", desc: "Codex의 모델 공급자로 OpenSpark를 연결합니다.", cmd: "openspark launch codex" },
  { id: "antigravity", name: "Antigravity", kind: "코딩 에이전트", color: "#4285f4", letter: "A", desc: "Antigravity에서 OpenSpark 모델을 사용합니다.", cmd: "openspark launch antigravity" },
  { id: "grok", name: "Grok", kind: "코딩 에이전트", color: "#0f0f0f", letter: "G", desc: "Grok에서 OpenSpark 모델을 사용합니다.", cmd: "openspark launch grok" },
];
// LED state per app: off = gray, busy = gray blinking, ok = green, fail = red.
type Led = "off" | "busy" | "ok" | "fail";
const linkState: Record<string, Led> = {};
const ledOf = (id: string): Led => linkState[id] ?? "off";
const linkNote: Record<string, string> = {}; // status / error line shown under the app name

/** Install (if needed), configure and verify the CLI against the local llama-server — runs in the background. */
async function connectApp(id: string) {
  const rerender = () => state.route === "settings" && render();
  const note = (s: string) => {
    linkNote[id] = s;
    rerender();
  };
  linkState[id] = "busy";
  note("준비 중…");
  try {
    if (id !== "antigravity") {
      // Coding agents send long system prompts: the local server needs at least a 32k context.
      if (ctxTokens() < 32768) {
        state.settings.contextIdx = CONTEXT_STEPS.indexOf("32k");
        save();
      }
      await ensureLlama(new AbortController().signal, note);
    }
    note(id === "antigravity" ? "확인하는 중…" : "CLI 설치 확인 및 연결 테스트 중… (처음에는 설치로 몇 분 걸릴 수 있습니다)");
    const p = tauriInvoke<string>("cli_connect", { id, ctx: ctxTokens() });
    if (!p) throw new Error("데스크톱 앱에서만 연결할 수 있습니다.");
    linkNote[id] = await p;
    linkState[id] = "ok";
  } catch (err) {
    linkNote[id] = String((err as Error)?.message ?? err);
    linkState[id] = "fail";
  }
  rerender();
}

function renderApps() {
  return `
      <div class="card">
        <div class="card-title">Link</div>
        ${APPS.map(
          (a) => `
          <div class="row">
            <span class="led ${ledOf(a.id)}" title="${{ off: "Not linked", busy: "Linking…", ok: "Linked", fail: "Failed" }[ledOf(a.id)]}"></span>
            <div class="row-text"><div class="row-label">${a.name}</div>${linkNote[a.id] ? `<div class="row-desc" style="user-select:text;word-break:break-all">${escapeHtml(linkNote[a.id])}</div>` : ""}</div>
            <button class="btn ${ledOf(a.id) === "ok" ? "" : "primary"}" data-act="connect" data-id="${a.id}" ${ledOf(a.id) === "busy" ? "disabled" : ""}>${ledOf(a.id) === "ok" ? "Connected" : "Connect"}</button>
          </div>`,
        ).join("")}
      </div>`;
}

// ---------------------------------------------------------------------------
// Behaviour
// ---------------------------------------------------------------------------
function autosize(ta: HTMLTextAreaElement) {
  ta.style.height = "auto";
  ta.style.height = Math.min(ta.scrollHeight, 240) + "px";
}

function scrollMessages(smooth = true) {
  const el = document.getElementById("messages");
  if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
}

let toastTimer = 0;
function toast(msg: string) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove("show"), 1800);
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast("복사했습니다");
  } catch {
    toast("복사하지 못했습니다");
  }
}

let streamTimer = 0;
function send() {
  const text = state.draft.trim();
  if ((!text && !state.attachments.length) || state.streaming) return;
  let chat = currentChat();
  if (!chat) {
    chat = { id: uid(), title: (text || state.attachments[0]).slice(0, 40), updatedAt: Date.now(), messages: [] };
    state.chats.unshift(chat);
    state.currentId = chat.id;
  }
  chat.messages.push({ role: "user", content: text, attachments: state.attachments.length ? [...state.attachments] : undefined });
  state.draft = "";
  state.attachments = [];
  startReply(chat, text);
}

// ---------------------------------------------------------------------------
// llama.cpp backend (llama-server, OpenAI-compatible). The Tauri shell spawns it; we just stream.
// ---------------------------------------------------------------------------
const LLAMA_URL = "http://127.0.0.1:11435";
let llamaCtx = 0; // context size the running server was started with
let llamaAbort: AbortController | null = null;

const tauriInvoke = <T>(cmd: string, args?: Record<string, unknown>): Promise<T> | null => {
  const inv = (window as unknown as { __TAURI_INTERNALS__?: { invoke: (c: string, a?: unknown) => Promise<T> } }).__TAURI_INTERNALS__?.invoke;
  return inv ? inv(cmd, args) : null;
};
const ctxTokens = () => parseInt(CONTEXT_STEPS[state.settings.contextIdx], 10) * 1024;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function llamaHealthy(signal: AbortSignal): Promise<boolean> {
  try {
    return (await fetch(`${LLAMA_URL}/health`, { signal })).ok;
  } catch {
    return false;
  }
}

/** Start llama-server if needed and wait until the model is loaded (first run downloads it). */
async function ensureLlama(signal: AbortSignal, status: (s: string) => void): Promise<void> {
  const ctx = ctxTokens();
  if (llamaCtx && llamaCtx !== ctx) {
    await tauriInvoke("llama_stop");
    llamaCtx = 0;
  }
  if (!llamaCtx && !(await llamaHealthy(signal))) {
    const started = tauriInvoke<string>("llama_start", { modelDir: state.settings.modelDir, ctx });
    if (!started) throw new Error("llama.cpp 서버(11435 포트)에 연결할 수 없습니다. 데스크톱 앱으로 실행하세요.");
    status("llama.cpp 서버를 시작하는 중…");
    await started;
  }
  llamaCtx = ctx;
  const t0 = Date.now();
  while (!(await llamaHealthy(signal))) {
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    const sec = Math.round((Date.now() - t0) / 1000);
    status(`Gemma 4 E2B 모델을 불러오는 중… (${sec}초 · 처음 실행 시 모델을 내려받습니다)`);
    if (sec > 1800) throw new Error("모델 로딩 시간이 초과되었습니다. 모델 폴더의 llama-server.log를 확인하세요.");
    await sleep(1000);
  }
}

async function streamLlama(chat: Chat, msg: Message, withThinking: boolean, signal: AbortSignal) {
  let waiting = true;
  const status = (s: string) => {
    if (!waiting) return;
    msg.content = `_${s}_`;
    patchLast(chat);
  };
  try {
    await ensureLlama(signal, status);
    const history = chat.messages
      .slice(0, -1)
      .map((m) => ({ role: m.role, content: m.attachments?.length ? `${m.content}\n\n[첨부: ${m.attachments.join(", ")}]` : m.content }));
    const res = await fetch(`${LLAMA_URL}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        model: currentModel().name,
        messages: history,
        stream: true,
        chat_template_kwargs: { enable_thinking: withThinking },
      }),
    });
    if (!res.ok || !res.body) throw new Error(`서버 응답 오류 (${res.status})`);

    waiting = false;
    msg.content = "";
    const key = `${chat.id}:${chat.messages.length - 1}`;
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        const delta = JSON.parse(data).choices?.[0]?.delta ?? {};
        if (delta.reasoning_content && withThinking) {
          msg.thinking = (msg.thinking ?? "") + delta.reasoning_content;
          state.openThinking.add(key);
        }
        if (delta.content) {
          if (msg.thinking) state.openThinking.delete(key);
          msg.content += delta.content;
        }
      }
      patchLast(chat);
    }
  } catch (err) {
    if ((err as Error).name !== "AbortError") {
      waiting = false;
      msg.content = `⚠️ ${(err as Error).message}`;
    } else if (waiting) {
      msg.content = "";
    }
  } finally {
    llamaAbort = null;
    if (state.streaming) finishStream();
  }
}

function startReply(chat: Chat, prompt: string) {
  const model = currentModel();
  const withThinking = model.think && state.think;
  const msg: Message = { role: "assistant", content: "", thinking: withThinking ? "" : undefined };
  chat.messages.push(msg);
  chat.updatedAt = Date.now();
  state.streaming = true;
  render();
  scrollMessages();

  if (model.local) {
    llamaAbort = new AbortController();
    void streamLlama(chat, msg, !!withThinking, llamaAbort.signal);
    return;
  }

  const thinkText = withThinking ? mockThinking(prompt) : "";
  const full = mockReply(prompt, { web: state.webSearch, model: model.name });
  const key = `${chat.id}:${chat.messages.length - 1}`;
  if (withThinking) state.openThinking.add(key);
  let ti = 0;
  let ci = 0;

  streamTimer = window.setInterval(() => {
    if (withThinking && ti < thinkText.length) {
      ti = Math.min(thinkText.length, ti + 6);
      msg.thinking = thinkText.slice(0, ti);
      if (ti >= thinkText.length) state.openThinking.delete(key);
    } else {
      ci = Math.min(full.length, ci + 4);
      msg.content = full.slice(0, ci);
    }
    patchLast(chat);
    if (ci >= full.length) finishStream();
  }, 16);
}

function patchLast(chat: Chat) {
  const i = chat.messages.length - 1;
  const el = document.getElementById(`msg-${i}`);
  if (!el) return render();
  const wrap = document.createElement("div");
  wrap.innerHTML = renderMessage(chat, chat.messages[i], i);
  el.replaceWith(wrap.firstElementChild!);
  const box = document.getElementById("messages");
  if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 120) box.scrollTop = box.scrollHeight;
}

function finishStream() {
  clearInterval(streamTimer);
  llamaAbort?.abort();
  state.streaming = false;
  save();
  render();
}

// Event delegation for every data-act button.
app.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const el = target.closest<HTMLElement>("[data-act]");

  if (state.pickerOpen && !target.closest(".model-picker")) {
    state.pickerOpen = false;
    state.pickerQuery = "";
    if (!el) return render();
  }
  if (!el) return;
  const act = el.dataset.act!;
  const chat = currentChat();

  switch (act) {
    case "toggle-sidebar":
      state.sidebarOpen = !state.sidebarOpen;
      save();
      break;
    case "new-chat":
      if (state.streaming) finishStream();
      state.route = "chat";
      state.currentId = "new";
      state.draft = "";
      break;
    case "route":
      state.route = el.dataset.route as Route;
      break;
    case "open-chat":
      if (state.streaming) finishStream();
      state.route = "chat";
      state.currentId = el.dataset.id!;
      break;
    case "delete-chat":
      state.chats = state.chats.filter((c) => c.id !== el.dataset.id);
      if (state.currentId === el.dataset.id) state.currentId = "new";
      save();
      break;
    case "send":
      send();
      return;
    case "stop":
      finishStream();
      return;
    case "attach":
      pickFiles();
      return;
    case "remove-att":
      state.attachments.splice(Number(el.dataset.i), 1);
      break;
    case "toggle-web":
      state.webSearch = !state.webSearch;
      toast(state.webSearch ? "웹 검색 켜짐" : "웹 검색 꺼짐");
      break;
    case "toggle-think":
      state.think = !state.think;
      toast(state.think ? "생각 모드 켜짐" : "생각 모드 꺼짐");
      break;
    case "toggle-picker":
      state.pickerOpen = !state.pickerOpen;
      state.pickerQuery = "";
      render();
      document.getElementById("picker-q")?.focus();
      return;
    case "pick-model":
      state.model = el.dataset.name!;
      state.pickerOpen = false;
      save();
      break;
    case "toggle-thinking": {
      const k = el.dataset.key!;
      state.openThinking.has(k) ? state.openThinking.delete(k) : state.openThinking.add(k);
      break;
    }
    case "copy":
      if (chat) copy(chat.messages[Number(el.dataset.i)].content);
      return;
    case "copy-text":
      copy(el.dataset.text!);
      return;
    case "edit":
      if (chat && !state.streaming) {
        const i = Number(el.dataset.i);
        state.draft = chat.messages[i].content;
        chat.messages.splice(i);
        render();
        document.getElementById("prompt")?.focus();
      }
      return;
    case "regenerate":
      if (chat && !state.streaming) {
        chat.messages.pop();
        const lastUser = [...chat.messages].reverse().find((m) => m.role === "user");
        startReply(chat, lastUser?.content ?? "");
      }
      return;
    case "toggle-setting": {
      const k = el.dataset.key as keyof Settings;
      (state.settings[k] as boolean) = !state.settings[k];
      save();
      break;
    }
    case "toggle-more":
      state.moreOpen = !state.moreOpen;
      break;
    case "theme":
      state.settings.theme = el.dataset.theme as Theme;
      applyTheme();
      save();
      break;
    case "pick-folder":
      toast("UI 데모: 폴더 선택 대화상자는 연결되어 있지 않습니다");
      return;
    case "reset":
      state.settings = structuredClone(defaults.settings);
      applyTheme();
      save();
      toast("설정을 초기화했습니다");
      break;
    case "connect": {
      const id = el.dataset.id!;
      if (ledOf(id) === "ok") {
        linkState[id] = "off";
        delete linkNote[id];
      } else if (ledOf(id) !== "busy") {
        void connectApp(id);
      }
      break;
    }
    case "toast":
      toast(el.dataset.msg ?? "");
      return;
  }
  render();
});

app.addEventListener("input", (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "prompt") {
    const ta = t as HTMLTextAreaElement;
    state.draft = ta.value;
    autosize(ta);
    const btn = app.querySelector<HTMLButtonElement>('[data-act="send"]');
    if (btn) btn.disabled = !(state.draft.trim() || state.attachments.length);
  } else if (t.id === "picker-q") {
    state.pickerQuery = (t as HTMLInputElement).value;
    render();
  } else if (t.id === "ctx") {
    state.settings.contextIdx = Number((t as HTMLInputElement).value);
    save();
    render();
  }
});

app.addEventListener("keydown", (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "prompt" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send();
  }
  if (t.id === "picker-q" && e.key === "Enter") {
    const first = app.querySelector<HTMLElement>('[data-act="pick-model"]');
    first?.click();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.pickerOpen) {
    state.pickerOpen = false;
    render();
  }
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === "n") {
    e.preventDefault();
    state.route = "chat";
    state.currentId = "new";
    render();
    document.getElementById("prompt")?.focus();
  }
  if (mod && e.key === ",") {
    e.preventDefault();
    state.route = "settings";
    render();
  }
  if (mod && e.key.toLowerCase() === "b") {
    e.preventDefault();
    state.sidebarOpen = !state.sidebarOpen;
    save();
    render();
  }
});

function pickFiles() {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.onchange = () => {
    for (const f of Array.from(input.files ?? [])) state.attachments.push(f.name);
    render();
  };
  input.click();
}

// Drag-and-drop files onto the window (names only — UI demo).
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  const files = Array.from(e.dataTransfer?.files ?? []);
  if (!files.length) return;
  state.route = "chat";
  for (const f of files) state.attachments.push(f.name);
  render();
});

applyTheme();
render();
document.getElementById("prompt")?.focus();
