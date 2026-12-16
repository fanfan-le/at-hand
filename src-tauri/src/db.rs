use crate::models::{AppSettings, ClipboardEntry, IndexedFile, QuickItem};
use chrono::Utc;
use pinyin::ToPinyin;
use rusqlite::{params, Connection, Result};
use std::path::PathBuf;
use uuid::Uuid;

pub struct Database {
    pub path: PathBuf,
    conn: Connection,
}

impl Database {
    pub fn open() -> Result<Self> {
        let base_dir = dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("flashfind");
        let _ = std::fs::create_dir_all(&base_dir);
        let db_path = base_dir.join("flashfind.db");
        let conn = Connection::open(&db_path)?;

        // Performance & low-memory pragmas
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA cache_size = -4000;
            PRAGMA temp_store = MEMORY;
            ",
        )?;

        let db = Self {
            path: db_path,
            conn,
        };
        db.init_schema()?;
        db.seed_defaults_if_empty()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<()> {
        self.conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS quick_items (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                kind TEXT NOT NULL,
                value TEXT NOT NULL,
                note TEXT NOT NULL DEFAULT '',
                tags_json TEXT NOT NULL DEFAULT '[]',
                role TEXT NOT NULL DEFAULT 'all',
                pinned INTEGER NOT NULL DEFAULT 0,
                use_count INTEGER NOT NULL DEFAULT 0,
                pinyin_key TEXT NOT NULL DEFAULT '',
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS files (
                id TEXT PRIMARY KEY,
                path TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                ext TEXT NOT NULL,
                size INTEGER NOT NULL,
                modified_at INTEGER NOT NULL,
                content TEXT NOT NULL DEFAULT '',
                pinyin_key TEXT NOT NULL DEFAULT '',
                ocr_used INTEGER NOT NULL DEFAULT 0
            );

            CREATE INDEX IF NOT EXISTS files_by_ext ON files(ext);
            CREATE VIRTUAL TABLE IF NOT EXISTS files_fts USING fts5(
                file_id UNINDEXED,
                name_tok,
                path_tok,
                pinyin_tok,
                content_tok
            );

            CREATE TABLE IF NOT EXISTS clipboard_history (
                id TEXT PRIMARY KEY,
                content TEXT NOT NULL,
                kind TEXT NOT NULL DEFAULT 'text',
                pinned INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );
            ",
        )?;
        Ok(())
    }

    fn seed_defaults_if_empty(&self) -> Result<()> {
        let count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM quick_items", [], |r| r.get(0))?;
        if count > 0 {
            return Ok(());
        }

        let now = Utc::now().timestamp();
        let starter_items = vec![
            QuickItem {
                id: Uuid::new_v4().to_string(),
                title: "内网测试 DNS 服务器".into(),
                kind: "ip".into(),
                value: "10.20.12.13".into(),
                note: "研发联调与内网域名解析常用 IP（回车秒复制）".into(),
                tags: vec!["DNS".into(), "内网".into(), "研发".into()],
                role: "all".into(),
                pinned: true,
                use_count: 5,
                updated_at: now,
            },
            QuickItem {
                id: Uuid::new_v4().to_string(),
                title: "AI Space 创新成果展".into(),
                kind: "url".into(),
                value: "https://aispace.oyknowledge.site/activity".into(),
                note: "公司内部 AI 作品协作与参赛投稿入口（回车直接打开）".into(),
                tags: vec!["AI".into(), "内网系统".into(), "比赛".into()],
                role: "all".into(),
                pinned: true,
                use_count: 4,
                updated_at: now,
            },
            QuickItem {
                id: Uuid::new_v4().to_string(),
                title: "公司标准开票信息模板".into(),
                kind: "invoice".into(),
                value: "名称：请替换为公司全称\n税号：91XXXXXXXXXXXXXXXX\n开户行：招商银行XX支行\n账号：6225XXXXXXXXXXXX".into(),
                note: "财务/市场对外发开票信息，点右上角可一键改成自己公司抬头".into(),
                tags: vec!["开票".into(), "税号".into(), "财务".into()],
                role: "all".into(),
                pinned: true,
                use_count: 3,
                updated_at: now,
            },
            QuickItem {
                id: Uuid::new_v4().to_string(),
                title: "排查 TLS 证书有效期命令".into(),
                kind: "command".into(),
                value: "openssl s_client -connect 10.20.8.41:8443 -showcerts </dev/null 2>/dev/null | openssl x509 -noout -dates -subject".into(),
                note: "研发快速检查网关/下游服务证书过期时间与域名".into(),
                tags: vec!["openssl".into(), "证书".into(), "排查".into()],
                role: "all".into(),
                pinned: false,
                use_count: 2,
                updated_at: now,
            },
            QuickItem {
                id: Uuid::new_v4().to_string(),
                title: "客户方案标准回复话术".into(),
                kind: "snippet".into(),
                value: "您好！已收到您的需求，我们支持纯本地离线化与信创全栈适配部署，详细配置报价单将在今日下班前发您确认。".into(),
                note: "市场/售前高频客户响应模板，回车复制即用".into(),
                tags: vec!["话术".into(), "售前".into(), "市场".into()],
                role: "all".into(),
                pinned: false,
                use_count: 2,
                updated_at: now,
            },
        ];

        for item in starter_items {
            self.upsert_quick_item(&item)?;
        }
        Ok(())
    }

    pub fn layout(&self) -> Option<crate::layout::Layout> {
        let json: String = self
            .conn
            .query_row(
                "SELECT value_json FROM settings WHERE key = 'launcher_layout'",
                [],
                |row| row.get(0),
            )
            .ok()?;
        serde_json::from_str(&json).ok()
    }

    pub fn save_layout(&self, layout: crate::layout::Layout) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO settings (key, value_json) VALUES ('launcher_layout', ?1)",
            [serde_json::json!(layout).to_string()],
        )?;
        Ok(())
    }

    pub fn get_settings(&self) -> AppSettings {
        let res: Result<String> = self.conn.query_row(
            "SELECT value_json FROM settings WHERE key = 'app_settings'",
            [],
            |r| r.get(0),
        );
        if let Ok(json) = res {
            if let Ok(parsed) = serde_json::from_str::<AppSettings>(&json) {
                return parsed;
            }
        }
        AppSettings {
            watched_dirs: default_watch_dirs(),
            enable_ocr: true,
            enable_clipboard: true,
            vdi_drop_dir: String::new(),
            shortcut: "Alt+Space".into(),
            hide_after_copy: true,
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<()> {
        let json = serde_json::to_string(settings).unwrap_or_default();
        self.conn.execute(
            "INSERT INTO settings(key, value_json) VALUES('app_settings', ?1)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            params![json],
        )?;
        Ok(())
    }

    pub fn upsert_quick_item(&self, item: &QuickItem) -> Result<QuickItem> {
        let id = if item.id.trim().is_empty() {
            Uuid::new_v4().to_string()
        } else {
            item.id.clone()
        };
        let now = Utc::now().timestamp();
        let tags_json = serde_json::to_string(&item.tags).unwrap_or_else(|_| "[]".into());
        let pinyin_key = build_pinyin_key(&format!(
            "{} {} {} {}",
            item.title,
            item.note,
            item.tags.join(" "),
            item.value
        ));

        self.conn.execute(
            "INSERT INTO quick_items (id, title, kind, value, note, tags_json, role, pinned, use_count, pinyin_key, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(id) DO UPDATE SET
               title = excluded.title,
               kind = excluded.kind,
               value = excluded.value,
               note = excluded.note,
               tags_json = excluded.tags_json,
               role = excluded.role,
               pinned = excluded.pinned,
               pinyin_key = excluded.pinyin_key,
               updated_at = excluded.updated_at",
            params![
                id,
                item.title,
                item.kind,
                item.value,
                item.note,
                tags_json,
                item.role,
                if item.pinned { 1 } else { 0 },
                item.use_count,
                pinyin_key,
                now
            ],
        )?;

        Ok(QuickItem {
            id,
            updated_at: now,
            ..item.clone()
        })
    }

    pub fn delete_quick_item(&self, id: &str) -> Result<()> {
        self.conn
            .execute("DELETE FROM quick_items WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn record_quick_use(&self, id: &str) -> Result<()> {
        let now = Utc::now().timestamp();
        self.conn.execute(
            "UPDATE quick_items SET use_count = use_count + 1, updated_at = ?2 WHERE id = ?1",
            params![id, now],
        )?;
        Ok(())
    }

    pub fn list_all_quick_items(&self) -> Result<Vec<QuickItem>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, kind, value, note, tags_json, role, pinned, use_count, updated_at
             FROM quick_items ORDER BY pinned DESC, use_count DESC, updated_at DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            let tags_json: String = r.get(5)?;
            let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
            Ok(QuickItem {
                id: r.get(0)?,
                title: r.get(1)?,
                kind: r.get(2)?,
                value: r.get(3)?,
                note: r.get(4)?,
                tags,
                role: r.get(6)?,
                pinned: r.get::<_, i64>(7)? != 0,
                use_count: r.get(8)?,
                updated_at: r.get(9)?,
            })
        })?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn search_quick_items(
        &self,
        query: &str,
        kind_filter: Option<&str>,
    ) -> Result<Vec<QuickItem>> {
        let all = self.list_all_quick_items()?;
        let q = query.trim().to_lowercase();
        let terms: Vec<&str> = q.split_whitespace().collect();

        let mut scored: Vec<(i64, QuickItem)> = all
            .into_iter()
            .filter(|item| kind_filter.is_none_or(|kind| item.kind == kind))
            .filter_map(|item| {
                if terms.is_empty() {
                    let score = (if item.pinned { 1000 } else { 0 }) + item.use_count;
                    return Some((score, item));
                }
                let hay = format!(
                    "{} {} {} {} {} {}",
                    item.title,
                    item.value,
                    item.note,
                    item.tags.join(" "),
                    item.kind,
                    build_pinyin_key(&format!(
                        "{} {} {}",
                        item.title,
                        item.note,
                        item.tags.join(" ")
                    ))
                )
                .to_lowercase();

                if !terms.iter().all(|t| hay.contains(t)) {
                    return None;
                }
                let mut score: i64 = (if item.pinned { 200 } else { 0 }) + item.use_count * 5;
                let title_l = item.title.to_lowercase();
                if title_l.contains(&q) {
                    score += 500;
                }
                if item.value.to_lowercase().contains(&q) {
                    score += 350;
                }
                Some((score, item))
            })
            .collect();

        scored.sort_by_key(|(score, _)| std::cmp::Reverse(*score));
        Ok(scored.into_iter().take(40).map(|(_, it)| it).collect())
    }

    pub fn get_file_mtime(&self, path: &str) -> Option<i64> {
        self.conn
            .query_row(
                "SELECT modified_at FROM files WHERE path = ?1",
                params![path],
                |r| r.get(0),
            )
            .ok()
    }

    pub fn upsert_indexed_file(
        &self,
        path: &str,
        name: &str,
        ext: &str,
        size: u64,
        modified_at: i64,
        content: &str,
        ocr_used: bool,
    ) -> Result<()> {
        let existing_id: Option<String> = self
            .conn
            .query_row("SELECT id FROM files WHERE path = ?1", params![path], |r| {
                r.get(0)
            })
            .ok();

        let id = existing_id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let pinyin_key = build_pinyin_key(name);

        self.conn.execute(
            "INSERT INTO files (id, path, name, ext, size, modified_at, content, pinyin_key, ocr_used)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(path) DO UPDATE SET
               name = excluded.name,
               ext = excluded.ext,
               size = excluded.size,
               modified_at = excluded.modified_at,
               content = excluded.content,
               pinyin_key = excluded.pinyin_key,
               ocr_used = excluded.ocr_used",
            params![
                id,
                path,
                name,
                ext,
                size as i64,
                modified_at,
                content,
                pinyin_key,
                if ocr_used { 1 } else { 0 }
            ],
        )?;

        self.conn
            .execute("DELETE FROM files_fts WHERE file_id = ?1", params![id])?;
        self.conn.execute(
            "INSERT INTO files_fts (file_id, name_tok, path_tok, pinyin_tok, content_tok)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                id,
                tokenize_cjk(name),
                tokenize_cjk(path),
                pinyin_key,
                tokenize_cjk(content)
            ],
        )?;
        Ok(())
    }

    pub fn prune_missing_files(&self) -> Result<usize> {
        let mut stmt = self.conn.prepare("SELECT id, path FROM files")?;
        let pairs: Vec<(String, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .filter_map(|r| r.ok())
            .collect();
        let mut removed = 0usize;
        for (id, path) in pairs {
            if !std::path::Path::new(&path).exists() {
                let _ = self
                    .conn
                    .execute("DELETE FROM files WHERE id = ?1", params![id]);
                let _ = self
                    .conn
                    .execute("DELETE FROM files_fts WHERE file_id = ?1", params![id]);
                removed += 1;
            }
        }
        Ok(removed)
    }

    pub fn file_extensions(&self) -> Result<Vec<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT DISTINCT ext FROM files ORDER BY ext")?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        rows.collect()
    }

    pub fn search_files(
        &self,
        query: &str,
        extensions: &[String],
        limit: usize,
    ) -> Result<Vec<IndexedFile>> {
        let q = query.trim();
        let formats = (!extensions.is_empty()).then(|| serde_json::json!(extensions).to_string());
        // Apply the same predicate before LIMIT on recent files, FTS and literal fallback.
        let run = |selector: &str, term: &str| -> Result<Vec<IndexedFile>> {
            let sql = format!(
                "SELECT f.id, f.path, f.name, f.ext, f.size, f.modified_at, f.content, f.ocr_used
                FROM files f {selector} LIMIT ?3"
            );
            let mut stmt = self.conn.prepare(&sql)?;
            let rows = stmt.query_map(params![term, formats, limit as i64], |r| {
                let content: String = r.get(6)?;
                Ok(IndexedFile {
                    id: r.get(0)?,
                    path: r.get(1)?,
                    name: r.get(2)?,
                    ext: r.get(3)?,
                    size: r.get::<_, i64>(4)? as u64,
                    modified_at: r.get(5)?,
                    snippet: make_snippet(&content, q),
                    content_preview: take_chars(&content, 2000),
                    ocr_used: r.get::<_, i64>(7)? != 0,
                })
            })?;
            rows.collect()
        };
        let filter = "(?2 IS NULL OR f.ext IN (SELECT value FROM json_each(?2)))";
        if q.is_empty() {
            return run(&format!("WHERE {filter} ORDER BY f.modified_at DESC"), "");
        }
        let fts = build_fts_query(q);
        let mut results = if fts.is_empty() {
            Vec::new()
        } else {
            run(
                &format!(
                    "JOIN files_fts ON f.id = files_fts.file_id
              WHERE files_fts MATCH ?1 AND {filter}
              ORDER BY bm25(files_fts, 10.0, 2.0, 6.0, 1.5), f.modified_at DESC"
                ),
                &fts,
            )
            .unwrap_or_default()
        };
        if results.len() < limit {
            let fallback = run(&format!("WHERE {filter} AND (f.name LIKE ?1 OR f.content LIKE ?1 OR f.pinyin_key LIKE ?1)
                 ORDER BY f.modified_at DESC"), &format!("%{q}%"))?;
            for item in fallback {
                if !results.iter().any(|other| other.id == item.id) {
                    results.push(item);
                    if results.len() == limit {
                        break;
                    }
                }
            }
        }
        Ok(results)
    }

    pub fn insert_clipboard(&self, content: &str, kind: &str) -> Result<()> {
        let trimmed = content.trim();
        if trimmed.is_empty() {
            return Ok(());
        }
        let now = Utc::now().timestamp();
        let existing_id: Option<String> = self
            .conn
            .query_row(
                "SELECT id FROM clipboard_history WHERE content = ?1",
                params![trimmed],
                |r| r.get(0),
            )
            .ok();

        if let Some(id) = existing_id {
            self.conn.execute(
                "UPDATE clipboard_history SET created_at = ?2 WHERE id = ?1",
                params![id, now],
            )?;
        } else {
            let id = Uuid::new_v4().to_string();
            self.conn.execute(
                "INSERT INTO clipboard_history (id, content, kind, pinned, created_at)
                 VALUES (?1, ?2, ?3, 0, ?4)",
                params![id, take_chars(trimmed, 8000), kind, now],
            )?;
            // Keep max 250 unpinned entries
            self.conn.execute(
                "DELETE FROM clipboard_history WHERE pinned = 0 AND id NOT IN (
                    SELECT id FROM clipboard_history WHERE pinned = 0 ORDER BY created_at DESC LIMIT 250
                )",
                [],
            )?;
        }
        Ok(())
    }

    pub fn search_clipboard(&self, query: &str, limit: usize) -> Result<Vec<ClipboardEntry>> {
        let q = query.trim();
        if q.is_empty() {
            let mut stmt = self.conn.prepare(
                "SELECT id, content, kind, pinned, created_at
                 FROM clipboard_history ORDER BY pinned DESC, created_at DESC LIMIT ?1",
            )?;
            let rows = stmt.query_map(params![limit as i64], |r| {
                Ok(ClipboardEntry {
                    id: r.get(0)?,
                    content: r.get(1)?,
                    kind: r.get(2)?,
                    pinned: r.get::<_, i64>(3)? != 0,
                    created_at: r.get(4)?,
                })
            })?;
            return Ok(rows.filter_map(|r| r.ok()).collect());
        }

        let like = format!("%{}%", q);
        let mut stmt = self.conn.prepare(
            "SELECT id, content, kind, pinned, created_at
             FROM clipboard_history
             WHERE content LIKE ?1
             ORDER BY pinned DESC, created_at DESC
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![like, limit as i64], |r| {
            Ok(ClipboardEntry {
                id: r.get(0)?,
                content: r.get(1)?,
                kind: r.get(2)?,
                pinned: r.get::<_, i64>(3)? != 0,
                created_at: r.get(4)?,
            })
        })?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn delete_clipboard(&self, id: &str) -> Result<()> {
        self.conn
            .execute("DELETE FROM clipboard_history WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn toggle_pin_clipboard(&self, id: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE clipboard_history SET pinned = CASE WHEN pinned = 1 THEN 0 ELSE 1 END WHERE id = ?1",
            params![id],
        )?;
        Ok(())
    }

    pub fn clear_unpinned_clipboard(&self) -> Result<()> {
        self.conn
            .execute("DELETE FROM clipboard_history WHERE pinned = 0", [])?;
        Ok(())
    }

    pub fn counts(&self) -> (usize, usize, usize) {
        let f: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM files", [], |r| r.get(0))
            .unwrap_or(0);
        let q: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM quick_items", [], |r| r.get(0))
            .unwrap_or(0);
        let c: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM clipboard_history", [], |r| r.get(0))
            .unwrap_or(0);
        (f as usize, q as usize, c as usize)
    }
}

pub fn default_watch_dirs() -> Vec<String> {
    let mut out = Vec::new();
    for dir in [
        dirs::desktop_dir(),
        dirs::download_dir(),
        dirs::document_dir(),
    ]
    .into_iter()
    .flatten()
    {
        if dir.exists() {
            if let Some(s) = dir.to_str() {
                out.push(s.to_string());
            }
        }
    }
    out
}

pub fn build_pinyin_key(text: &str) -> String {
    let mut full = String::new();
    let mut initials = String::new();
    for ch in text.chars().take(300) {
        if let Some(py) = ch.to_pinyin() {
            let plain = py.plain();
            full.push_str(plain);
            if let Some(first) = plain.chars().next() {
                initials.push(first);
            }
        } else if ch.is_ascii_alphanumeric() {
            let lc = ch.to_ascii_lowercase();
            full.push(lc);
            initials.push(lc);
        }
    }
    format!("{} {}", full, initials)
}

/// Inserts spaces around CJK characters so SQLite FTS5 matches Chinese substrings cleanly.
pub fn tokenize_cjk(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 64);
    for ch in text.chars() {
        if is_cjk(ch) {
            out.push(' ');
            out.push(ch);
            out.push(' ');
        } else if ch.is_alphanumeric() || ch == '_' || ch == '.' || ch == '-' {
            out.push(ch);
        } else {
            out.push(' ');
        }
    }
    out
}

fn is_cjk(ch: char) -> bool {
    matches!(ch as u32, 0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0xF900..=0xFAFF)
}

fn build_fts_query(raw: &str) -> String {
    let tokenized = tokenize_cjk(raw);
    let parts: Vec<String> = tokenized
        .split_whitespace()
        .filter(|s| !s.is_empty())
        .take(12)
        .map(|tok| {
            let escaped = tok.replace('"', "");
            if escaped.chars().count() == 1 && escaped.chars().all(is_cjk) {
                format!("\"{}\"", escaped)
            } else {
                format!("\"{}\"*", escaped)
            }
        })
        .collect();
    parts.join(" AND ")
}

fn make_snippet(content: &str, query: &str) -> String {
    if content.is_empty() {
        return "（仅文件名匹配，或图片无识别文字）".into();
    }
    let q_terms: Vec<String> = query
        .split_whitespace()
        .map(|s| s.to_lowercase())
        .filter(|s| !s.is_empty())
        .collect();

    if !q_terms.is_empty() {
        let lower = content.to_lowercase();
        for term in &q_terms {
            if let Some(byte_pos) = lower.find(term) {
                // Convert byte position safely to char index
                let char_pos = content[..byte_pos.min(content.len())].chars().count();
                let start = char_pos.saturating_sub(36);
                let excerpt: String = content.chars().skip(start).take(140).collect();
                let prefix = if start > 0 { "..." } else { "" };
                return format!("{}{}", prefix, excerpt.replace('\n', " "));
            }
        }
    }
    take_chars(&content.replace('\n', " "), 120)
}

fn take_chars(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_apply_to_all_search_paths_before_limit() {
        let db = Database {
            path: PathBuf::new(),
            conn: Connection::open_in_memory().unwrap(),
        };
        db.init_schema().unwrap();
        for n in 0..45 {
            let ext = match n {
                0 => "pdf",
                1 => "xlsx",
                _ => "log",
            };
            let name = format!("report-{n}.{ext}");
            db.upsert_indexed_file(&name, &name, ext, 12, n, "status A++ check", false)
                .unwrap();
        }
        assert_eq!(db.file_extensions().unwrap(), ["log", "pdf", "xlsx"]);
        for q in ["", "report", "A++", "status check"] {
            let one = db.search_files(q, &["pdf".into()], 30).unwrap();
            assert_eq!(one.len(), 1, "query {q}");
            assert_eq!(one[0].ext, "pdf");
            assert_eq!(
                db.search_files(q, &["pdf".into(), "xlsx".into()], 30)
                    .unwrap()
                    .len(),
                2
            );
            assert_eq!(db.search_files(q, &[], 30).unwrap().len(), 30);
            assert!(db.search_files(q, &["png".into()], 30).unwrap().is_empty());
        }
    }

    #[test]
    fn window_preferences_do_not_overwrite_index_settings() {
        let db = Database {
            path: PathBuf::new(),
            conn: Connection::open_in_memory().unwrap(),
        };
        db.init_schema().unwrap();
        let mut settings = db.get_settings();
        settings.enable_clipboard = false;
        db.save_settings(&settings).unwrap();
        assert!(db.layout().is_none());
        db.save_layout(crate::layout::Layout::default()).unwrap();
        assert!(db.layout().is_some());
        assert!(!db.get_settings().enable_clipboard);
    }

    #[test]
    fn unified_search_includes_legacy_items_and_filters_before_limit() {
        let db = Database {
            path: PathBuf::new(),
            conn: Connection::open_in_memory().unwrap(),
        };
        db.init_schema().unwrap();
        db.seed_defaults_if_empty().unwrap();
        db.conn
            .execute(
                "UPDATE quick_items SET role='finance' WHERE kind='invoice'",
                [],
            )
            .unwrap();
        db.conn
            .execute("UPDATE quick_items SET role='rd' WHERE kind='ip'", [])
            .unwrap();
        let all = db.search_quick_items("", None).unwrap();
        assert!(all.iter().any(|item| item.role == "finance"));
        assert!(all.iter().any(|item| item.role == "rd"));
        let mut common = db.search_quick_items("", Some("url")).unwrap().remove(0);
        common.id.clear();
        common.use_count = 100;
        for _ in 0..45 {
            db.upsert_quick_item(&common).unwrap();
        }
        let invoices = db.search_quick_items("", Some("invoice")).unwrap();
        assert_eq!(invoices.len(), 1);
        assert_eq!(db.search_quick_items("", None).unwrap().len(), 40);
    }
}
