use serde::{Deserialize, Serialize};

fn legacy_role() -> String {
    "all".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickItem {
    pub id: String,
    pub title: String,
    /// "ip" | "url" | "invoice" | "command" | "snippet"
    pub kind: String,
    pub value: String,
    pub note: String,
    pub tags: Vec<String>,
    /// Legacy import/export field. Never used to filter search results.
    #[serde(default = "legacy_role")]
    pub role: String,
    pub pinned: bool,
    pub use_count: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchedLine {
    pub line: usize,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexedFile {
    pub id: String,
    pub path: String,
    pub name: String,
    pub ext: String,
    pub size: u64,
    pub modified_at: i64,
    pub snippet: String,
    pub content_preview: String,
    #[serde(default)]
    pub matched_lines: Vec<MatchedLine>,
    pub ocr_used: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredDir {
    pub app: String,
    pub label: String,
    pub path: String,
    pub watched: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardEntry {
    pub id: String,
    pub content: String,
    /// "text" | "url" | "ip" | "code"
    pub kind: String,
    pub pinned: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub watched_dirs: Vec<String>,
    pub enable_ocr: bool,
    pub enable_clipboard: bool,
    pub vdi_drop_dir: String,
    // Legacy installs have only the active destination.
    #[serde(default)]
    pub vdi_recent_dirs: Vec<String>,
    pub shortcut: String,
    pub hide_after_copy: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub quick_items: Vec<QuickItem>,
    pub files: Vec<IndexedFile>,
    pub clipboard: Vec<ClipboardEntry>,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStats {
    pub file_extensions: Vec<String>,
    pub total_files: usize,
    pub total_quick_items: usize,
    pub total_clipboard: usize,
    pub indexing: bool,
    pub last_indexed_at: Option<i64>,
    pub db_path: String,
}
