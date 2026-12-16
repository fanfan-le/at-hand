use crate::db::Database;
use regex::Regex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

pub fn spawn_clipboard_watcher(db: Arc<Mutex<Database>>, enabled: Arc<AtomicBool>) {
    std::thread::spawn(move || {
        let secret_re = Regex::new(
            r"(?i)(BEGIN\s+[A-Z ]*PRIVATE KEY|sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16}|Bearer\s+[a-zA-Z0-9\._\-]{30,})",
        )
        .ok();
        let ip_re = Regex::new(r"^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$").ok();

        let mut last_seen = String::new();
        loop {
            std::thread::sleep(Duration::from_millis(900));
            if !enabled.load(Ordering::Relaxed) {
                continue;
            }
            if let Ok(mut cb) = arboard::Clipboard::new() {
                if let Ok(text) = cb.get_text() {
                    let trimmed = text.trim();
                    if trimmed.is_empty() || trimmed == last_seen || trimmed.len() > 16_000 {
                        continue;
                    }
                    last_seen = trimmed.to_string();

                    // Privacy guard: never persist private keys / API tokens
                    if let Some(re) = &secret_re {
                        if re.is_match(trimmed) {
                            continue;
                        }
                    }

                    let kind = classify_text(trimmed, &ip_re);
                    if let Ok(guard) = db.lock() {
                        let _ = guard.insert_clipboard(trimmed, kind);
                    }
                }
            }
        }
    });
}

fn classify_text(s: &str, ip_re: &Option<Regex>) -> &'static str {
    if s.starts_with("http://") || s.starts_with("https://") {
        "url"
    } else if ip_re.as_ref().map(|r| r.is_match(s)).unwrap_or(false) {
        "ip"
    } else if s.contains('\n')
        || s.contains("SELECT ")
        || s.contains("curl ")
        || s.contains("docker ")
        || s.contains("git ")
        || s.contains("ssh ")
    {
        "code"
    } else {
        "text"
    }
}
