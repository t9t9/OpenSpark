// llama.cpp backend: the app launches `llama-server` (OpenAI-compatible HTTP API) on a local port
// and the UI streams chat completions from it. The default model is Gemma 4 E2B (instruction tuned).
mod cli;

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const PORT: u16 = 11435;
const DEFAULT_HF_REPO: &str = "ggml-org/gemma-4-E2B-it-GGUF";

#[derive(Default)]
struct Llama(Mutex<Option<Child>>);

pub(crate) fn home_dir() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn default_dir() -> PathBuf {
    home_dir().join(".openspark").join("models")
}

fn exe_name() -> &'static str {
    if cfg!(windows) {
        "llama-server.exe"
    } else {
        "llama-server"
    }
}

struct Gpu {
    name: String,
    vram_mb: u64,
    compute_cap: f32,
    driver: f32,
}

/// First NVIDIA GPU via nvidia-smi (None when there is no NVIDIA GPU / driver).
fn detect_nvidia() -> Option<Gpu> {
    let mut cmd = Command::new("nvidia-smi");
    cmd.args(["--query-gpu=name,memory.total,compute_cap,driver_version", "--format=csv,noheader,nounits"]);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
    let out = cmd.output().ok().filter(|o| o.status.success())?;
    let text = String::from_utf8_lossy(&out.stdout);
    let parts: Vec<&str> = text.lines().next()?.split(',').map(str::trim).collect();
    if parts.len() < 4 {
        return None;
    }
    Some(Gpu {
        name: parts[0].to_string(),
        vram_mb: parts[1].parse().ok()?,
        compute_cap: parts[2].parse().ok()?,
        driver: parts[3].parse().ok()?,
    })
}

/// Pick the llama.cpp build for this machine and how many layers to offload.
/// CUDA 13.5 build: Blackwell (cc >= 12) with driver >= 580. CUDA 12.4 build: cc 5.0-9.x with driver >= 551.
/// Everything else (AMD/Intel GPUs, old drivers) falls back to Vulkan, and Vulkan works without any GPU via CPU.
fn pick_backend(gpu: &Option<Gpu>) -> (&'static str, u32) {
    match gpu {
        Some(g) if g.compute_cap >= 12.0 && g.driver >= 580.0 => ("cuda13", gpu_layers(g)),
        Some(g) if (5.0..12.0).contains(&g.compute_cap) && g.driver >= 551.0 => ("cuda12", gpu_layers(g)),
        Some(g) => ("vulkan", gpu_layers(g)),
        None => ("vulkan", 99),
    }
}

/// Gemma 4 E2B needs roughly 4-5 GB of VRAM with the KV cache; below that keep the layers on the CPU.
fn gpu_layers(g: &Gpu) -> u32 {
    if g.vram_mb >= 4500 { 99 } else { 0 }
}

/// Where to look for llama-server: env override, ~/.openspark/bin/<backend>, next to the app, then PATH.
fn find_server(backend: &str) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(p) = std::env::var_os("OPENSPARK_LLAMA_SERVER") {
        candidates.push(PathBuf::from(p));
    }
    let bin = home_dir().join(".openspark").join("bin");
    candidates.push(bin.join(backend).join(exe_name()));
    candidates.push(bin.join("vulkan").join(exe_name()));
    candidates.push(bin.join(exe_name()));
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(exe_name()));
        }
    }
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            candidates.push(dir.join(exe_name()));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// A local Gemma 4 E2B GGUF inside the model folder (skips the first-run download).
fn find_local_model(dir: &Path) -> Option<PathBuf> {
    fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).find(|p| {
        let n = p.file_name().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
        n.ends_with(".gguf") && n.contains("gemma-4") && n.contains("e2b") && !n.contains("mmproj")
    })
}

#[tauri::command]
fn default_model_dir() -> String {
    default_dir().to_string_lossy().into_owned()
}

#[tauri::command]
fn llama_port() -> u16 {
    PORT
}

#[tauri::command]
fn llama_start(state: tauri::State<Llama>, model_dir: String, ctx: u32) -> Result<String, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(child) = guard.as_mut() {
        if matches!(child.try_wait(), Ok(None)) {
            return Ok("already-running".into());
        }
        *guard = None;
    }

    let gpu = detect_nvidia();
    let (backend, ngl) = pick_backend(&gpu);

    let mut dir = PathBuf::from(model_dir.trim());
    if model_dir.trim().is_empty() || fs::create_dir_all(&dir).is_err() {
        dir = default_dir();
        fs::create_dir_all(&dir).map_err(|e| format!("모델 폴더를 만들 수 없습니다: {e}"))?;
    }

    // Try the best backend first; if it dies right away (missing DLL, driver mismatch) fall back to Vulkan.
    let mut order = vec![backend];
    if backend != "vulkan" {
        order.push("vulkan");
    }
    let mut last_err = String::new();
    for be in order {
        let Some(server) = find_server(be) else { continue };
        let log = File::create(dir.join("llama-server.log")).map_err(|e| e.to_string())?;
        let log_err = log.try_clone().map_err(|e| e.to_string())?;

        let mut cmd = Command::new(&server);
        cmd.args(["--host", "127.0.0.1", "--port", &PORT.to_string(), "--jinja", "-c", &ctx.to_string()]);
        cmd.args(["-ngl", &(if be == "vulkan" && gpu.is_none() { 0 } else { ngl }).to_string()]);
        match find_local_model(&dir) {
            Some(model) => {
                cmd.arg("-m").arg(model);
            }
            None => {
                cmd.args(["-hf", DEFAULT_HF_REPO]);
                cmd.env("LLAMA_CACHE", &dir);
            }
        }
        if let Some(dll_dir) = server.parent() {
            cmd.current_dir(dll_dir);
        }
        cmd.stdin(Stdio::null()).stdout(Stdio::from(log)).stderr(Stdio::from(log_err));
        #[cfg(windows)]
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW

        match cmd.spawn() {
            Ok(mut child) => {
                std::thread::sleep(std::time::Duration::from_millis(1500));
                if let Ok(Some(status)) = child.try_wait() {
                    last_err = format!("{be} 빌드가 바로 종료되었습니다 ({status}). llama-server.log를 확인하세요.");
                    continue;
                }
                *guard = Some(child);
                let label = gpu.as_ref().map(|g| format!("{} {}MB", g.name, g.vram_mb)).unwrap_or_else(|| "GPU 없음".into());
                return Ok(format!("started:{be}:{label}"));
            }
            Err(e) => last_err = format!("{be} 실행 실패: {e}"),
        }
    }
    Err(if last_err.is_empty() {
        format!(
            "llama-server를 찾을 수 없습니다. llama.cpp 릴리스를 {} 아래 cuda12 / cuda13 / vulkan 폴더에 두세요 (OPENSPARK_LLAMA_SERVER 환경 변수도 가능).",
            home_dir().join(".openspark").join("bin").display()
        )
    } else {
        last_err
    })
}

/// Install (if needed), configure and verify a coding-agent CLI against the local llama-server.
#[tauri::command]
async fn cli_connect(id: String, ctx: u32) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || cli::connect(&id, ctx))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn llama_stop(state: tauri::State<Llama>) {
    if let Ok(mut guard) = state.0.lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Llama::default())
        .invoke_handler(tauri::generate_handler![default_model_dir, llama_port, llama_start, llama_stop, cli_connect])
        .build(tauri::generate_context!())
        .expect("error while building OpenSpark")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                use tauri::Manager;
                if let Some(state) = app.try_state::<Llama>() {
                    if let Ok(mut guard) = state.0.lock() {
                        if let Some(mut child) = guard.take() {
                            let _ = child.kill();
                        }
                    }
                }
            }
        });
}
