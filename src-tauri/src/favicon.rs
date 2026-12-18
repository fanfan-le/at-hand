//! Resolve a site's own icon without sharing bookmarks with a favicon service.
use crate::commands::AppState;
use html5ever::tokenizer::{
    states::RawKind, BufferQueue, CharacterTokens, StartTag, TagToken, Token, TokenSink,
    TokenSinkResult, Tokenizer,
};
use reqwest::{Client, Url};
use std::{
    cell::{Cell, RefCell},
    time::Duration,
};
use tauri::{
    ipc::{Channel, Response},
    State, Window,
};

const LIMIT: usize = 256 * 1024;

// A browser tab belongs to a page, not just its host. Never send user parameters or fragments.
fn page_url(value: &str) -> Option<Url> {
    let mut url = Url::parse(value.trim()).ok()?;
    if !matches!(url.scheme(), "https" | "http")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    url.set_query(None);
    url.set_fragment(None);
    Some(url)
}

// Parse link attributes without rendering the page or loading scripts, styles, or external hosts.
struct SiteHead<'a> {
    base: &'a Url,
    document_base: RefCell<Option<Url>>,
    links: RefCell<Vec<(u8, Url)>>,
    in_title: Cell<bool>,
    title: RefCell<String>,
    alternate: RefCell<String>,
}

impl TokenSink for SiteHead<'_> {
    type Handle = ();

    // Ignore markup inside scripts/styles. RCDATA decodes entities in the real title.
    fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
        let tag = match token {
            CharacterTokens(text) if self.in_title.get() => {
                if self.title.borrow().len() < 2048 {
                    self.title.borrow_mut().extend(text.chars().take(2048));
                }
                return TokenSinkResult::Continue;
            }
            TagToken(tag) => tag,
            _ => return TokenSinkResult::Continue,
        };
        if &*tag.name == "title" {
            self.in_title
                .set(tag.kind == StartTag && self.title.borrow().is_empty());
            if tag.kind == StartTag {
                return TokenSinkResult::RawData(RawKind::Rcdata);
            }
        }
        if tag.kind != StartTag {
            return TokenSinkResult::Continue;
        }
        let attr = |key: &str| {
            tag.attrs
                .iter()
                .find(|a| &*a.name.local == key)
                .map(|a| a.value.as_ref())
                .unwrap_or("")
        };
        match &*tag.name {
            "script" => return TokenSinkResult::RawData(RawKind::ScriptData),
            "style" => return TokenSinkResult::RawData(RawKind::Rawtext),
            "meta" if attr("property").eq_ignore_ascii_case("og:title") => {
                self.alternate.replace(attr("content").to_string());
            }
            "base" if self.document_base.borrow().is_none() && !attr("href").is_empty() => {
                if let Ok(url) = self.base.join(attr("href")) {
                    self.document_base.replace(Some(url));
                }
            }
            "link" if self.links.borrow().len() < 64 && !attr("href").trim().is_empty() => {
                // Tab icons outrank touch icons regardless of source order. Prefer small square sizes.
                let has = |name: &str| {
                    attr("rel")
                        .split_ascii_whitespace()
                        .any(|v| v.eq_ignore_ascii_case(name))
                };
                let rank = if has("icon") {
                    match attr("sizes").to_ascii_lowercase().as_str() {
                        "32x32" | "any" => 0,
                        "16x16" | "48x48" | "" => 1,
                        _ => 2,
                    }
                } else if has("apple-touch-icon") {
                    3
                } else {
                    return TokenSinkResult::Continue;
                };
                let base = self.document_base.borrow();
                if let Ok(mut url) = base.as_ref().unwrap_or(self.base).join(attr("href").trim()) {
                    url.set_fragment(None);
                    if url.origin() == self.base.origin()
                        && url.username().is_empty()
                        && url.password().is_none()
                        && url != *self.base
                    {
                        self.links.borrow_mut().push((rank, url));
                    }
                }
            }
            _ => {}
        }
        TokenSinkResult::Continue
    }
}

// Bound the display name and strip control characters before sending plain text to the editor.
fn metadata(base: &Url, html: &[u8]) -> (String, Vec<Url>) {
    let input = BufferQueue::default();
    input.push_back(String::from_utf8_lossy(html).as_ref().into());
    let parser = Tokenizer::new(
        SiteHead {
            base,
            document_base: RefCell::default(),
            links: RefCell::default(),
            in_title: Cell::new(false),
            title: RefCell::default(),
            alternate: RefCell::default(),
        },
        Default::default(),
    );
    let _ = parser.feed(&input);
    parser.end();
    let head = parser.sink;
    let title = [head.title.into_inner(), head.alternate.into_inner()]
        .into_iter()
        .find(|v| !v.trim().is_empty())
        .unwrap_or_default();
    let title = title
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .filter(|c| {
            !c.is_control() && !matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
        .take(120)
        .collect();
    let mut links = head.links.into_inner();
    links.reverse();
    links.sort_by_key(|(rank, _)| *rank);
    let mut icons = Vec::new();
    for (_, url) in links {
        if !icons.contains(&url) {
            icons.push(url);
            if icons.len() == 3 {
                break;
            }
        }
    }
    (title, icons)
}

// Bound chunked responses too. A login page returned for favicon.ico is not an image.
async fn read(client: &Client, url: Url, page: bool) -> Option<(Url, Vec<u8>)> {
    let mut response = client.get(url).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        let n = (LIMIT - bytes.len()).min(chunk.len());
        bytes.extend_from_slice(&chunk[..n]);
        if page && bytes.len() == LIMIT {
            break;
        }
        if n < chunk.len() {
            return None;
        }
    }
    if page {
        return Some((response.url().clone(), bytes));
    }
    let image = bytes.starts_with(b"\0\0\x01\0")
        || bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        || bytes.starts_with(b"\xff\xd8\xff")
        || bytes.starts_with(b"GIF8")
        || bytes.get(8..12) == Some(b"WEBP")
        || response
            .headers()
            .get("content-type")?
            .to_str()
            .ok()?
            .starts_with("image/svg+xml");
    image.then(|| (response.url().clone(), bytes))
}

// The editor and saved records share the updater's TLS provider and certificate checks.
fn site_client() -> Option<Client> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    Client::builder()
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            let url = attempt.url();
            if attempt.previous().len() <= 2
                && url.username().is_empty()
                && url.password().is_none()
                && attempt
                    .previous()
                    .first()
                    .is_some_and(|from| from.origin() == url.origin())
            {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .timeout(Duration::from_secs(3))
        .build()
        .ok()
}

// Resolve relative icons against the final same-origin URL, including trailing-slash redirects.
async fn fetch(page: Url, title: Option<Channel<String>>) -> Option<Vec<u8>> {
    let client = site_client()?;
    let conventional = page.join("/favicon.ico").ok()?;
    let (name, mut icons) = read(&client, page, true)
        .await
        .map(|(base, html)| metadata(&base, &html))
        .unwrap_or_default();
    if let Some(channel) = title {
        let _ = channel.send(name);
    }
    if !icons.contains(&conventional) {
        icons.push(conventional);
    }
    for icon in icons {
        if let Some((_, bytes)) = read(&client, icon, false).await {
            return Some(bytes);
        }
    }
    None
}

// Only an open editor may preview an unsaved page. Background lookups verify the saved path.
#[tauri::command]
pub async fn preview_website(
    window: Window,
    state: State<'_, AppState>,
    page: String,
    saved_id: Option<String>,
    title: Channel<String>,
) -> Result<Response, ()> {
    if window.label() != "main" {
        return Err(());
    }
    let url = page_url(&page).ok_or(())?;
    if let Some(id) = saved_id {
        let saved = state
            .db
            .lock()
            .map_err(|_| ())?
            .saved_url(&id)
            .map_err(|_| ())?;
        if page_url(&saved).as_ref() != Some(&url) {
            return Err(());
        }
    } else if !window.is_visible().unwrap_or(false) {
        return Err(());
    }
    Ok(Response::new(
        fetch(url, Some(title)).await.unwrap_or_default(),
    ))
}

// Scan only URL records, including bookmarks beyond the 40 visible search results.
#[tauri::command]
pub fn saved_sites(
    window: Window,
    state: State<'_, AppState>,
) -> Result<Vec<(String, String, String)>, ()> {
    if window.label() != "main" {
        return Err(());
    }
    state
        .db
        .lock()
        .map_err(|_| ())?
        .saved_sites()
        .map_err(|_| ())
}

// Compare the original name and URL before accepting an asynchronous title.
#[tauri::command]
pub fn fill_site_title(
    window: Window,
    state: State<'_, AppState>,
    id: String,
    value: String,
    previous: String,
    title: String,
) -> Result<bool, ()> {
    if window.label() != "main" || title.trim().is_empty() || title.chars().count() > 120 {
        return Err(());
    }
    let url = page_url(&value).ok_or(())?;
    let origin = url.origin().ascii_serialization();
    let host = origin.split_once("://").ok_or(())?.1;
    if !previous.trim().is_empty()
        && previous.trim() != value.trim()
        && !previous.trim().eq_ignore_ascii_case(host)
        && !previous
            .trim()
            .eq_ignore_ascii_case(url.host_str().unwrap_or_default())
    {
        return Ok(false);
    }
    state
        .db
        .lock()
        .map_err(|_| ())?
        .fill_site_title(&id, &value, &previous, &title)
        .map_err(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saved_queries_fragments_and_credentials_never_enter_requests() {
        assert_eq!(
            page_url("https://example.test:8443/chat/secret?key=abc#page")
                .unwrap()
                .as_str(),
            "https://example.test:8443/chat/secret"
        );
        for value in [
            "file:///private",
            "https://user:pass@example.test",
            "data:image/png,x",
            "bad",
        ] {
            assert!(page_url(value).is_none());
        }
    }

    // Exercise the real HTTP client against an isolated fixture, without visiting user bookmarks.
    #[test]
    fn private_site_without_default_icon_uses_its_link() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = page_url(&format!(
            "http://{}/private?q=123",
            listener.local_addr().unwrap()
        ))
        .unwrap();
        let server = std::thread::spawn(move || {
            for (path, body) in [
                ("/private", &b"<link rel='icon' href='/logo.png'>"[..]),
                ("/logo.png", &b"\x89PNG\r\n\x1a\nfixture"[..]),
            ] {
                let (mut stream, _) = listener.accept().unwrap();
                let mut buf = [0; 2048];
                let count = stream.read(&mut buf).unwrap();
                let request = String::from_utf8_lossy(&buf[..count]);
                assert!(request.starts_with(&format!("GET {path} HTTP/")));
                assert!(!request.contains("q=123"));
                write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: {}\r\n\r\n",
                    body.len()
                )
                .unwrap();
                stream.write_all(body).unwrap();
            }
        });
        let result = tauri::async_runtime::block_on(fetch(base, None)).unwrap();
        assert!(result.ends_with(b"fixture"));
        server.join().unwrap();
    }

    // A preview must deliver the title before waiting for the favicon response.
    #[test]
    fn preview_streams_title_before_icon() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = page_url(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let (send, receive) = std::sync::mpsc::channel();
        let channel = Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(value) = body {
                send.send(serde_json::from_str::<String>(&value).unwrap())
                    .unwrap();
            }
            Ok(())
        });
        let server = std::thread::spawn(move || {
            for (path, body) in [
                ("/", &b"<title>Example</title>"[..]),
                ("/favicon.ico", &b"\0\0\x01\0test"[..]),
            ] {
                let (mut stream, _) = listener.accept().unwrap();
                let mut buf = [0; 2048];
                let n = stream.read(&mut buf).unwrap();
                assert!(
                    String::from_utf8_lossy(&buf[..n]).starts_with(&format!("GET {path} HTTP/"))
                );
                if path == "/favicon.ico" {
                    assert_eq!(
                        receive.recv_timeout(Duration::from_secs(1)).unwrap(),
                        "Example"
                    );
                }
                write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: {}\r\n\r\n",
                    body.len()
                )
                .unwrap();
                stream.write_all(body).unwrap();
            }
        });
        let icon = tauri::async_runtime::block_on(fetch(base, Some(channel))).unwrap();
        assert!(icon.ends_with(b"test"));
        server.join().unwrap();
    }

    #[test]
    fn site_title_is_plain_text_and_ignores_script_markup() {
        let base = page_url("https://example.test").unwrap();
        let html = r#"<script>const t = '<title>错误标题</title>'</script>
            <meta property="og:title" content="备用">
            <TITLE>  研发  &amp;
             测试控制台 </TITLE><title>第二个</title>"#;
        assert_eq!(metadata(&base, html.as_bytes()).0, "研发 & 测试控制台");
        assert_eq!(
            metadata(
                &base,
                br#"<meta content='Fast &amp; Easy' property='og:title'>"#
            )
            .0,
            "Fast & Easy"
        );
        assert!(metadata(&base, b"<html></html>").0.is_empty());
    }

    #[test]
    fn tab_icon_uses_page_base_and_precedes_touch_and_fallback_icons() {
        let page = page_url("https://example.test/system/dashboard").unwrap();
        let html = br#"<base href="../app/"><link rel="apple-touch-icon" href="touch.png">
            <link rel="icon" sizes="192x192" href="big.png">
            <link rel="shortcut icon" sizes="32x32" href="tab.png">"#;
        let (_, urls) = metadata(&page, html);
        assert_eq!(
            urls.iter().map(Url::path).collect::<Vec<_>>(),
            ["/app/tab.png", "/app/big.png", "/app/touch.png"]
        );
    }

    #[test]
    fn only_site_owned_icons_are_candidates() {
        let base = page_url("https://example.test/").unwrap();
        let html = br#"<link rel=icon href="//cdn.test/abc.png">
            <link rel=icon href="http://example.test/x">
            <link href="https://example.test:8888/x" rel="icon">
            <LINK HREF='img/Brand.png' REL="shortcut ICON">
            <link rel=icon href="/img/Brand.png">
            <link rel=apple-touch-icon href="/touch.png">"#;
        let (_, urls) = metadata(&base, html);
        assert_eq!(
            urls.iter().map(Url::path).collect::<Vec<_>>(),
            ["/img/Brand.png", "/touch.png"]
        );
    }
}
