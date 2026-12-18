use crate::models::{AppSettings, ClipboardEntry, IndexedFile, QuickItem};
use chrono::Utc;
use pinyin::ToPinyin;
use rusqlite::{params, Connection, Result};
use std::path::PathBuf;
use uuid::Uuid;

// The delete command accepts a record collection, never a path or arbitrary table name.
#[derive(serde::Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum RecordScope {
    Quick,
    Clipboard,
}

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

            CREATE INDEX IF NOT EXISTS quick_home ON quick_items(pinned DESC, use_count DESC, updated_at DESC);
            CREATE INDEX IF NOT EXISTS recent_files ON files(modified_at DESC);
            CREATE INDEX IF NOT EXISTS recent_clipboard ON clipboard_history(pinned DESC, created_at DESC);

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );
            ",
        )?;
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
            vdi_recent_dirs: vec![],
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

    // A list refresh accepts saved URL records only. Editor previews are handled separately.
    pub fn saved_url(&self, id: &str) -> Result<String> {
        self.conn.query_row(
            "SELECT value FROM quick_items WHERE id = ?1 AND kind = 'url'",
            params![id],
            |row| row.get(0),
        )
    }

    // Do not send unrelated quick items or their notes to the metadata worker.
    pub fn saved_sites(&self) -> Result<Vec<(String, String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, value, title FROM quick_items WHERE kind='url' ORDER BY pinned DESC,use_count DESC,updated_at DESC",
        )?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
        rows.collect()
    }

    // Keep usage order and user edits intact. A late result cannot recreate a deleted bookmark.
    pub fn fill_site_title(&self, id: &str, value: &str, previous: &str, title: &str) -> Result<bool> {
        use rusqlite::OptionalExtension;
        let Some((note, tags)) = self.conn.query_row(
            "SELECT note,tags_json FROM quick_items WHERE id=?1 AND kind='url' AND value=?2 AND title=?3",
            params![id, value, previous],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        ).optional()? else { return Ok(false) };
        let tags = serde_json::from_str::<Vec<String>>(&tags).unwrap_or_default().join(" ");
        let key = build_pinyin_key(&format!("{title} {note} {tags} {value}"));
        let changed = self.conn.execute(
            "UPDATE quick_items SET title=?4, pinyin_key=?5
             WHERE id=?1 AND kind='url' AND value=?2 AND title=?3",
            params![id, value, previous, title, key],
        )?;
        Ok(changed > 0)
    }

    pub fn delete_quick_item(&self, id: &str) -> Result<()> {
        self.conn
            .execute("DELETE FROM quick_items WHERE id = ?1", params![id])?;
        Ok(())
    }

    // A failure rolls back the whole selection. Expired clipboard entries and duplicate
    // IDs affect zero rows, so only report records that were actually deleted.
    pub fn delete_records(&mut self, scope: RecordScope, ids: &[String]) -> Result<usize> {
        if ids.is_empty() {
            return Ok(0);
        }
        let sql = match scope {
            RecordScope::Quick => "DELETE FROM quick_items WHERE id = ?1",
            RecordScope::Clipboard => "DELETE FROM clipboard_history WHERE id = ?1",
        };
        let tx = self.conn.transaction()?;
        let mut deleted = 0;
        {
            let mut statement = tx.prepare(sql)?;
            for id in ids {
                deleted += statement.execute([id])?;
            }
        }
        tx.commit()?;
        Ok(deleted)
    }

    pub fn record_quick_use(&self, id: &str) -> Result<()> {
        let now = Utc::now().timestamp();
        self.conn.execute(
            "UPDATE quick_items SET use_count = use_count + 1, updated_at = ?2 WHERE id = ?1",
            params![id, now],
        )?;
        Ok(())
    }

    fn read_quick(r: &rusqlite::Row<'_>) -> Result<QuickItem> {
        let tags_json: String = r.get(5)?;
        Ok(QuickItem {
            id: r.get(0)?,
            title: r.get(1)?,
            kind: r.get(2)?,
            value: r.get(3)?,
            note: r.get(4)?,
            tags: serde_json::from_str(&tags_json).unwrap_or_default(),
            role: r.get(6)?,
            pinned: r.get::<_, i64>(7)? != 0,
            use_count: r.get(8)?,
            updated_at: r.get(9)?,
        })
    }

    pub fn list_all_quick_items(&self) -> Result<Vec<QuickItem>> {
        let mut stmt = self.conn.prepare(
            "SELECT id,title,kind,value,note,tags_json,role,pinned,use_count,updated_at
             FROM quick_items ORDER BY pinned DESC,use_count DESC,updated_at DESC",
        )?;
        let rows = stmt.query_map([], Self::read_quick)?;
        rows.collect()
    }

    pub fn search_quick_items(
        &self,
        query: &str,
        kind_filter: Option<&str>,
    ) -> Result<Vec<QuickItem>> {
        let q = query.trim().to_lowercase();
        if q.is_empty() {
            let mut stmt = self.conn.prepare_cached(
                "SELECT id,title,kind,value,note,tags_json,role,pinned,use_count,updated_at
                 FROM quick_items WHERE (?1 IS NULL OR kind=?1)
                 ORDER BY pinned DESC,use_count DESC,updated_at DESC LIMIT 40",
            )?;
            let rows = stmt.query_map([kind_filter], Self::read_quick)?;
            return rows.collect();
        }
        // Use the persisted transliteration and decode only the best 40 rows.
        // Bind all user text, including punctuation and SQL wildcard characters.
        let terms: Vec<_> = q.split_whitespace().collect();
        let mut stmt=self.conn.prepare_cached(
            "SELECT id,title,kind,value,note,tags_json,role,pinned,use_count,updated_at
             FROM quick_items AS q
             WHERE (?1 IS NULL OR kind=?1)
               AND NOT EXISTS (
                 SELECT 1 FROM json_each(?2) AS t
                 WHERE instr(q.pinyin_key,t.value)=0 AND instr(lower(q.title),t.value)=0
                   AND instr(lower(q.value),t.value)=0 AND instr(lower(q.note),t.value)=0
                   AND instr(q.kind,t.value)=0 AND NOT EXISTS
                      (SELECT 1 FROM json_each(q.tags_json) tag WHERE instr(lower(tag.value),t.value)>0)
               )
             ORDER BY (lower(title)=?3) DESC,
                (500*(instr(lower(title),?3)>0)+350*(instr(lower(value),?3)>0)+
                   200*pinned+5*min(use_count,50)) DESC,updated_at DESC LIMIT 40")?;
        let rows = stmt.query_map(
            params![kind_filter, serde_json::json!(terms).to_string(), q],
            Self::read_quick,
        )?;
        rows.collect()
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

    pub fn search_clipboard(
        &self,
        query: &str,
        limit: usize,
        recent_first: bool,
    ) -> Result<Vec<ClipboardEntry>> {
        let q = query.trim();
        if q.is_empty() {
            let mut stmt = self.conn.prepare_cached(if recent_first {
                "SELECT id, content, kind, pinned, created_at
                 FROM clipboard_history ORDER BY created_at DESC, rowid DESC LIMIT ?1"
            } else {
                "SELECT id, content, kind, pinned, created_at
                 FROM clipboard_history ORDER BY pinned DESC, created_at DESC, rowid DESC LIMIT ?1"
            })?;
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
                // Lowercasing can change UTF-8 byte length. Never slice the original
                // with a byte offset computed from its lowercased representation.
                let char_pos = lower[..byte_pos].chars().count();
                let start = char_pos.saturating_sub(36);
                let excerpt: String = content.chars().skip(start).take(140).collect();
                let prefix = if start > 0 { "..." } else { "" };
                return format!("{}{}", prefix, excerpt.replace('\n', " "));
            }
        }
    }
    take_chars(content, 120).replace('\n', " ")
}

fn take_chars(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    // Backfill must not reorder favorites or overwrite edits made during a slow network request.
    #[test]
    fn website_refresh_preserves_newer_edits_and_search_order() {
        let db = Database {
            path: PathBuf::new(),
            conn: Connection::open_in_memory().unwrap(),
        };
        db.init_schema().unwrap();
        db.conn.execute_batch(
            "INSERT INTO quick_items(id,title,kind,value,updated_at,use_count) VALUES
            ('a','example.test','url','https://example.test/app',12,4),
            ('b','Keep','snippet','https://example.test/app',13,2);",
        ).unwrap();
        let sites = db.saved_sites().unwrap();
        assert_eq!(sites.len(), 1);
        let (id, value, old) = &sites[0];
        assert!(!db.fill_site_title(id, "https://other.test", old, "错误").unwrap());
        assert!(db.fill_site_title(id, value, old, "数据流动治理").unwrap());
        assert!(!db.fill_site_title(id, value, old, "过期结果").unwrap());
        let found = db.search_quick_items("sjldzl", Some("url")).unwrap();
        assert_eq!(found[0].title, "数据流动治理");
        assert_eq!((found[0].use_count, found[0].updated_at), (4, 12));
        db.delete_quick_item(id).unwrap();
        assert!(!db.fill_site_title(id, value, old, "过期结果").unwrap());
        assert!(db.saved_sites().unwrap().is_empty());
    }

    // Matching IDs across collections must never delete the other collection.
    #[test]
    fn batch_delete_is_scoped_and_atomic() {
        let mut db = Database {
            path: PathBuf::new(),
            conn: Connection::open_in_memory().unwrap(),
        };
        db.init_schema().unwrap();
        db.conn
            .execute_batch(
                "INSERT INTO quick_items(id,title,kind,value,updated_at) VALUES
              ('a','A','snippet','A',1), ('b','B','snippet','B',2), ('c','C','snippet','C',3);
             INSERT INTO clipboard_history(id,content,kind,pinned,created_at) VALUES
              ('a','A','text',1,1), ('b','B','text',0,2), ('c','C','text',1,3);
             CREATE TRIGGER fail_delete BEFORE DELETE ON quick_items WHEN OLD.id='b'
             BEGIN SELECT RAISE(ABORT, 'test failure'); END;",
            )
            .unwrap();
        let ids = ["a".into(), "b".into(), "a".into(), "expired".into()];
        assert_eq!(db.delete_records(RecordScope::Clipboard, &[]).unwrap(), 0);
        assert_eq!(db.delete_records(RecordScope::Clipboard, &ids).unwrap(), 2);
        let remaining = db.search_clipboard("", 30, false).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].id, "c");
        assert!(remaining[0].pinned);
        assert!(db.delete_records(RecordScope::Quick, &ids).is_err());
        assert_eq!(db.list_all_quick_items().unwrap().len(), 3);
        db.conn.execute_batch("DROP TRIGGER fail_delete").unwrap();
        assert_eq!(db.delete_records(RecordScope::Quick, &ids).unwrap(), 2);
        assert_eq!(db.list_all_quick_items().unwrap()[0].id, "c");
        assert!(serde_json::from_str::<RecordScope>(r#""files""#).is_err());
    }

    #[test]
    fn recent_clipboard_precedes_older_pins_on_home_only() {
        let db = Database {
            path: PathBuf::new(),
            conn: Connection::open_in_memory().unwrap(),
        };
        db.init_schema().unwrap();
        db.insert_clipboard("较早固定", "text").unwrap();
        db.conn
            .execute("UPDATE clipboard_history SET pinned=1,created_at=0", [])
            .unwrap();
        db.insert_clipboard("刚刚复制", "text").unwrap();
        assert_eq!(
            db.search_clipboard("", 1, true).unwrap()[0].content,
            "刚刚复制"
        );
        assert_eq!(
            db.search_clipboard("", 1, false).unwrap()[0].content,
            "较早固定"
        );
    }

    #[test]
    fn snippet_handles_unicode_case_expansion() {
        assert!(make_snippet("İ中文资料", "中").contains("资料"));
    }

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
    fn vdi_history_migrates_without_resetting_preferences() {
        let db = Database {
            path: PathBuf::new(),
            conn: Connection::open_in_memory().unwrap(),
        };
        db.init_schema().unwrap();
        let mut json = serde_json::to_value(db.get_settings()).unwrap();
        json.as_object_mut().unwrap().remove("vdiRecentDirs");
        json["vdiDropDir"] = "/old".into();
        json["enableClipboard"] = false.into();
        let mut settings: AppSettings = serde_json::from_value(json).unwrap();
        assert!(settings.vdi_recent_dirs.is_empty());
        settings.vdi_recent_dirs.push("/other".into());
        db.save_settings(&settings).unwrap();
        let loaded = db.get_settings();
        assert_eq!(loaded.vdi_drop_dir, "/old");
        assert_eq!(loaded.vdi_recent_dirs, ["/other"]);
        assert!(!loaded.enable_clipboard);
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
        assert!(db.search_quick_items("", None).unwrap().is_empty());
        for (kind, title) in [("ip", "测试环境"), ("invoice", "开票资料"), ("url", "网站")]
        {
            db.upsert_quick_item(&QuickItem {
                id: kind.into(),
                kind: kind.into(),
                title: title.into(),
                note: "备注".into(),
                value: "value_1".into(),
                role: "all".into(),
                tags: vec!["团队".into()],
                pinned: false,
                use_count: 1,
                updated_at: 0,
            })
            .unwrap();
        }
        assert_eq!(
            db.search_quick_items("kpzl 团队", None).unwrap()[0].kind,
            "invoice"
        );
        assert_eq!(db.search_quick_items("CESHI", None).unwrap()[0].kind, "ip");
        assert!(db.search_quick_items("%", None).unwrap().is_empty());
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

    #[test]
    #[ignore = "manual timing fixture, run with --ignored --nocapture"]
    fn quick_search_benchmark() {
        let db = Database {
            path: PathBuf::new(),
            conn: Connection::open_in_memory().unwrap(),
        };
        db.init_schema().unwrap();
        for n in 0..5000 {
            db.upsert_quick_item(&QuickItem {
                id: n.to_string(),
                title: format!("项目交付资料 {n}"),
                kind: "snippet".into(),
                value: format!("本周计划和进度说明 {n}"),
                note: "客户资料".into(),
                tags: vec!["交付".into()],
                role: "all".into(),
                pinned: n % 25 == 0,
                use_count: n % 10,
                updated_at: 0,
            })
            .unwrap();
        }
        for query in ["", "xmjf", "资料 4917"] {
            let mut samples = Vec::new();
            for _ in 0..25 {
                let start = std::time::Instant::now();
                let result = db.search_quick_items(query, None).unwrap();
                assert!(!result.is_empty());
                samples.push(start.elapsed().as_micros());
            }
            samples.sort();
            eprintln!(
                "5000 items query={query:?} median={}us p95={}us",
                samples[12], samples[23]
            );
        }
    }
}
