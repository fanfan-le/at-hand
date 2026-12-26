//! Cross-platform launch-at-login support using native OS mechanisms (zero external crates).
//! - macOS: ~/Library/LaunchAgents/io.github.fanfanle.flashfind.plist
//! - Windows: HKCU\Software\Microsoft\Windows\CurrentVersion\Run\AtHand

use tauri::WebviewWindow;

#[cfg(target_os = "macos")]
const LAUNCH_AGENT_LABEL: &str = "io.github.fanfanle.flashfind";

#[cfg(windows)]
const WIN_RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(windows)]
const WIN_VALUE_NAME: &str = "AtHand";
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn xml_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn build_launch_agent_plist(label: &str, exe_path: &str) -> String {
    let escaped_label = xml_escape(label);
    let escaped_exe = xml_escape(exe_path);
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{escaped_label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>{escaped_exe}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <false/>
</dict>
</plist>
"#
    )
}

#[cfg(target_os = "macos")]
fn plist_path() -> Result<std::path::PathBuf, String> {
    let home = dirs::home_dir().ok_or("无法获取用户主目录")?;
    Ok(home
        .join("Library")
        .join("LaunchAgents")
        .join(format!("{LAUNCH_AGENT_LABEL}.plist")))
}

#[cfg(target_os = "macos")]
fn is_enabled_native() -> Result<bool, String> {
    Ok(plist_path()?.exists())
}

#[cfg(target_os = "macos")]
fn set_enabled_native(enabled: bool) -> Result<bool, String> {
    let path = plist_path()?;
    if !enabled {
        if path.exists() {
            std::fs::remove_file(&path).map_err(|e| format!("无法取消开机自启：{e}"))?;
        }
        return Ok(false);
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("无法创建 LaunchAgents 目录：{e}"))?;
    }
    let exe = std::env::current_exe()
        .map_err(|e| format!("无法定位当前程序路径：{e}"))?
        .to_string_lossy()
        .into_owned();
    let content = build_launch_agent_plist(LAUNCH_AGENT_LABEL, &exe);
    std::fs::write(&path, content).map_err(|e| format!("无法写入开机自启配置：{e}"))?;
    Ok(true)
}

#[cfg(windows)]
fn is_enabled_native() -> Result<bool, String> {
    use std::os::windows::process::CommandExt;
    let output = std::process::Command::new("reg")
        .args(["query", WIN_RUN_KEY, "/v", WIN_VALUE_NAME])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("无法读取开机自启状态：{e}"))?;
    Ok(output.status.success())
}

#[cfg(windows)]
fn set_enabled_native(enabled: bool) -> Result<bool, String> {
    use std::os::windows::process::CommandExt;
    if !enabled {
        let output = std::process::Command::new("reg")
            .args(["delete", WIN_RUN_KEY, "/v", WIN_VALUE_NAME, "/f"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("无法取消开机自启：{e}"))?;
        if output.status.success() || !is_enabled_native().unwrap_or(false) {
            return Ok(false);
        }
        return Err("无法移除注册表启动项".into());
    }
    let exe = std::env::current_exe()
        .map_err(|e| format!("无法定位当前程序路径：{e}"))?
        .to_string_lossy()
        .into_owned();
    let quoted = format!("\"{exe}\"");
    let output = std::process::Command::new("reg")
        .args([
            "add",
            WIN_RUN_KEY,
            "/v",
            WIN_VALUE_NAME,
            "/t",
            "REG_SZ",
            "/d",
            &quoted,
            "/f",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("无法设置开机自启：{e}"))?;
    if !output.status.success() {
        return Err("写入开机自启注册表失败".into());
    }
    Ok(true)
}

#[cfg(not(any(target_os = "macos", windows)))]
fn is_enabled_native() -> Result<bool, String> {
    Ok(false)
}

#[cfg(not(any(target_os = "macos", windows)))]
fn set_enabled_native(_enabled: bool) -> Result<bool, String> {
    Err("当前系统暂不支持开机自启".into())
}

#[tauri::command]
pub fn get_autostart() -> Result<bool, String> {
    is_enabled_native()
}

#[tauri::command]
pub fn set_autostart(window: WebviewWindow, enabled: bool) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("请在偏好设置中修改开机自启".into());
    }
    set_enabled_native(enabled)
}

#[test]
fn launch_agent_plist_escapes_xml_characters() {
    let plist = build_launch_agent_plist("io.test.app", "/Applications/A & B <1>/手边");
    assert!(plist.contains("<string>io.test.app</string>"));
    assert!(plist.contains("/Applications/A &amp; B &lt;1&gt;/手边"));
    assert!(plist.contains("<key>RunAtLoad</key>"));
    assert!(plist.contains("<true/>"));
}
