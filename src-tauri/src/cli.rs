// "Connect" for the Link screen: make sure a coding-agent CLI is installed, point it at the local
// llama-server through an isolated config folder (the user's own CLI settings are never touched),
// write a launcher script and verify the setup with a one-shot headless prompt.
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use crate::home_dir;

const MODEL: &str = "ggml-org/gemma-4-E2B-it-GGUF";
const BASE: &str = "http://127.0.0.1:11435";
const KEY: &str = "openspark-local"; // llama-server runs without an API key; CLIs just need some value
const PING: &str = "Reply with exactly: pong";

struct Cli {
    exe: &'static str,
    install: &'static str, // PowerShell one-liner from the vendor's docs
    extra_dirs: &'static [&'static str], // places the installer puts the binary, relative to the user profile
}

fn spec(id: &str) -> Option<Cli> {
    Some(match id {
        "claude-code" => Cli {
            exe: "claude.exe",
            install: "irm https://claude.ai/install.ps1 | iex",
            extra_dirs: &[".local\\bin"],
        },
        "codex" => Cli {
            exe: "codex.exe",
            install: "irm https://chatgpt.com/codex/install.ps1 | iex",
            extra_dirs: &["AppData\\Local\\Programs\\OpenAI\\Codex\\bin", ".codex\\bin"],
        },
        "antigravity" => Cli {
            exe: "agy.exe",
            install: "irm https://antigravity.google/cli/install.ps1 | iex",
            extra_dirs: &["AppData\\Local\\agy\\bin"],
        },
        "grok" => Cli {
            exe: "grok.exe",
            install: "irm https://x.ai/cli/unified/install.ps1 | iex",
            extra_dirs: &[".grok\\bin"],
        },
        _ => return None,
    })
}

fn root() -> PathBuf {
    home_dir().join(".openspark")
}

fn find_exe(cli: &Cli) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = cli.extra_dirs.iter().map(|d| home_dir().join(d)).collect();
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    dirs.into_iter().map(|d| d.join(cli.exe)).find(|p| p.is_file())
}

/// Run a command without a console window, kill it after `secs`; returns (success, combined output).
fn run(cmd: &mut Command, secs: u64) -> Result<(bool, String), String> {
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let mut child = cmd.spawn().map_err(|e| format!("실행 실패: {e}"))?;
    let mut out = child.stdout.take().unwrap();
    let mut err = child.stderr.take().unwrap();
    let t_out = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = out.read_to_string(&mut s);
        s
    });
    let t_err = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = err.read_to_string(&mut s);
        s
    });
    let deadline = Instant::now() + Duration::from_secs(secs);
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break Some(st),
            Ok(None) if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(e.to_string()),
        }
    };
    let text = format!("{}{}", t_out.join().unwrap_or_default(), t_err.join().unwrap_or_default());
    match status {
        Some(st) => Ok((st.success(), text)),
        None => Err(format!("{secs}초 안에 응답하지 않았습니다.")),
    }
}

fn tail(s: &str) -> String {
    let t = s.trim();
    let n = t.chars().count();
    if n > 400 { t.chars().skip(n - 400).collect() } else { t.to_string() }
}

/// Environment that points one CLI at the local server (also baked into the launcher script).
fn env_for(id: &str, ctx: u32) -> Vec<(String, String)> {
    let r = root();
    let e = |k: &str, v: &str| (k.to_string(), v.to_string());
    match id {
        "claude-code" => vec![
            e("CLAUDE_CONFIG_DIR", &r.join("claude-home").to_string_lossy()),
            e("ANTHROPIC_BASE_URL", BASE),
            e("ANTHROPIC_AUTH_TOKEN", KEY),
            e("ANTHROPIC_MODEL", MODEL),
            e("ANTHROPIC_DEFAULT_HAIKU_MODEL", MODEL),
            e("ANTHROPIC_DEFAULT_SONNET_MODEL", MODEL),
            e("ANTHROPIC_DEFAULT_OPUS_MODEL", MODEL),
            e("CLAUDE_CODE_SUBAGENT_MODEL", MODEL),
            e("CLAUDE_CODE_MAX_CONTEXT_TOKENS", &ctx.to_string()),
            e("DISABLE_TELEMETRY", "1"),
            e("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1"),
            e("DISABLE_AUTOUPDATER", "1"),
        ],
        "codex" => vec![e("CODEX_HOME", &r.join("codex-home").to_string_lossy()), e("OPENSPARK_API_KEY", KEY)],
        "grok" => vec![e("GROK_HOME", &r.join("grok-home").to_string_lossy()), e("OPENSPARK_API_KEY", KEY)],
        _ => vec![],
    }
}

fn write_config(id: &str, ctx: u32) -> Result<(), String> {
    let r = root();
    let w = |dir: &Path, name: &str, body: String| -> Result<(), String> {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        fs::write(dir.join(name), body).map_err(|e| format!("설정 파일 쓰기 실패: {e}"))
    };
    match id {
        "claude-code" => {
            let dir = r.join("claude-home");
            if !dir.join(".claude.json").exists() {
                w(&dir, ".claude.json", "{\"hasCompletedOnboarding\":true}\n".into())?;
            }
        }
        "codex" => w(
            &r.join("codex-home"),
            "config.toml",
            format!(
                "model = \"{MODEL}\"\nmodel_provider = \"openspark\"\n\n[model_providers.openspark]\nname = \"OpenSpark (llama.cpp)\"\nbase_url = \"{BASE}/v1\"\nwire_api = \"responses\"\nenv_key = \"OPENSPARK_API_KEY\"\n"
            ),
        )?,
        "grok" => w(
            &r.join("grok-home"),
            "config.toml",
            format!(
                "[models]\ndefault = \"openspark\"\n\n[model.openspark]\nname = \"OpenSpark (gemma-4-E2B-it)\"\nmodel = \"{MODEL}\"\nbase_url = \"{BASE}/v1\"\napi_backend = \"chat_completions\"\nenv_key = \"OPENSPARK_API_KEY\"\ncontext_window = {ctx}\n"
            ),
        )?,
        _ => {}
    }
    Ok(())
}

fn write_launcher(id: &str, exe: &Path, ctx: u32) -> Result<PathBuf, String> {
    let short = match id {
        "claude-code" => "claude",
        other => other,
    };
    let path = root().join("bin").join(format!("openspark-{short}.cmd"));
    fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    let mut body = String::from("@echo off\r\n");
    for (k, v) in env_for(id, ctx) {
        body.push_str(&format!("set \"{k}={v}\"\r\n"));
    }
    body.push_str(&format!("\"{}\" %*\r\n", exe.display()));
    fs::write(&path, body).map_err(|e| format!("실행 스크립트 쓰기 실패: {e}"))?;
    Ok(path)
}

pub fn connect(id: &str, ctx: u32) -> Result<String, String> {
    let cli = spec(id).ok_or_else(|| format!("알 수 없는 앱: {id}"))?;

    // 1) install when missing
    let mut installed_now = false;
    let exe = match find_exe(&cli) {
        Some(p) => p,
        None => {
            let mut ps = Command::new("powershell");
            ps.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", cli.install]);
            let (ok, out) = run(&mut ps, 600)?;
            if !ok {
                return Err(format!("CLI 설치 실패: {}", tail(&out)));
            }
            installed_now = true;
            find_exe(&cli).ok_or("설치는 끝났지만 실행 파일을 찾지 못했습니다. 새 터미널에서 다시 시도하세요.")?
        }
    };

    // Antigravity only talks to Google's own models (no OpenAI/Anthropic-compatible endpoint option).
    if id == "antigravity" {
        let (ok, out) = run(Command::new(&exe).arg("--version"), 30)?;
        if !ok {
            return Err(format!("agy 실행 실패: {}", tail(&out)));
        }
        let note = format!("Antigravity {} 준비됨 · Google 계정 모델을 사용합니다 (로컬 모델 미지원). 터미널에서 agy", out.trim());
        return Ok(if installed_now { format!("설치 완료 · {note}") } else { note });
    }

    // 2) isolated config + launcher
    write_config(id, ctx)?;
    let launcher = write_launcher(id, &exe, ctx)?;

    // 3) verify with a one-shot prompt against the local server
    let work = root().join("work");
    fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    let mut cmd = Command::new(&exe);
    match id {
        "claude-code" => cmd.args(["-p", PING]),
        "codex" => cmd.args(["exec", "--skip-git-repo-check", PING]),
        _ => cmd.args(["-p", PING, "--no-auto-update", "--always-approve"]),
    };
    cmd.current_dir(&work).envs(env_for(id, ctx));
    let (ok, out) = run(&mut cmd, 240)?;
    if !ok || !out.to_lowercase().contains("pong") {
        return Err(format!("테스트 응답 실패: {}", tail(&out)));
    }
    Ok(format!("연결됨 · 실행: {}", launcher.display()))
}

#[cfg(test)]
mod tests {
    /// Needs a running llama-server on 11435 and the CLIs installed: `cargo test -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn connect_all() {
        for id in ["claude-code", "codex", "grok", "antigravity"] {
            println!("{id}: {:?}", super::connect(id, 32768));
        }
    }
}
