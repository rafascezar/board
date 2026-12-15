//! Rich link previews for the desktop app.
//! Browsers can't read other sites' HTML (CORS), so the desktop shell fetches the page
//! and reads its Open Graph / Twitter / <title> metadata. No API keys, nothing stored.

use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::time::Duration;

const MAX_HTML_BYTES: u64 = 768 * 1024;

#[derive(Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LinkMeta {
    pub title: Option<String>,
    pub description: Option<String>,
    pub image: Option<String>,
    pub site_name: Option<String>,
    pub icon: Option<String>,
}

#[tauri::command]
pub async fn fetch_link_metadata(url: String) -> Result<LinkMeta, String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Only http and https links are supported".into());
    }
    tauri::async_runtime::spawn_blocking(move || fetch_blocking(&url))
        .await
        .map_err(|e| e.to_string())?
}

fn fetch_blocking(url: &str) -> Result<LinkMeta, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(8)))
        .build()
        .into();
    let mut response = agent
        .get(url)
        .header("User-Agent", "Mozilla/5.0 (compatible; BoardLinkPreview/1.0)")
        .header("Accept", "text/html,application/xhtml+xml")
        .call()
        .map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    response
        .body_mut()
        .as_reader()
        .take(MAX_HTML_BYTES)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    let html = String::from_utf8_lossy(&bytes);
    Ok(parse_html(&html, url))
}

pub fn parse_html(html: &str, base_url: &str) -> LinkMeta {
    let lower = html.to_ascii_lowercase();
    // Metadata lives in <head>; stop scanning at <body> when present.
    let end = lower.find("<body").unwrap_or(lower.len());
    let head = &html[..end];
    let head_lower = &lower[..end];

    let mut meta: HashMap<String, String> = HashMap::new();
    let mut icon: Option<String> = None;
    let mut pos = 0;
    while let Some(start) = head_lower[pos..].find('<') {
        let tag_start = pos + start;
        let Some(close) = head_lower[tag_start..].find('>') else { break };
        let tag_end = tag_start + close;
        let tag = &head[tag_start + 1..tag_end];
        let tag_l = &head_lower[tag_start + 1..tag_end];
        if tag_l.starts_with("meta") {
            let attrs = parse_attrs(tag);
            let key = attrs.get("property").or_else(|| attrs.get("name")).map(|k| k.to_ascii_lowercase());
            if let (Some(key), Some(content)) = (key, attrs.get("content")) {
                meta.entry(key).or_insert_with(|| content.clone());
            }
        } else if tag_l.starts_with("link") && icon.is_none() {
            let attrs = parse_attrs(tag);
            let rel = attrs.get("rel").map(|r| r.to_ascii_lowercase()).unwrap_or_default();
            if rel.split_whitespace().any(|r| r == "icon" || r == "apple-touch-icon") {
                icon = attrs.get("href").map(|h| resolve(base_url, h));
            }
        }
        pos = tag_end + 1;
    }

    let title_tag = head_lower.find("<title").and_then(|s| {
        let open_end = s + head_lower[s..].find('>')? + 1;
        let close = open_end + head_lower[open_end..].find("</title")?;
        Some(decode_entities(head[open_end..close].trim()))
    });

    let pick = |keys: &[&str]| keys.iter().find_map(|k| meta.get(*k)).map(|v| decode_entities(v.trim())).filter(|v| !v.is_empty());
    LinkMeta {
        title: pick(&["og:title", "twitter:title"]).or(title_tag.filter(|t| !t.is_empty())),
        description: pick(&["og:description", "twitter:description", "description"]),
        image: pick(&["og:image", "og:image:url", "twitter:image", "twitter:image:src"]).map(|i| resolve(base_url, &i)),
        site_name: pick(&["og:site_name", "application-name"]),
        icon,
    }
}

fn parse_attrs(tag: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let chars: Vec<char> = tag.chars().collect();
    let mut i = chars.iter().position(|c| c.is_whitespace()).unwrap_or(chars.len());
    while i < chars.len() {
        while i < chars.len() && (chars[i].is_whitespace() || chars[i] == '/') { i += 1 }
        let name_start = i;
        while i < chars.len() && !chars[i].is_whitespace() && chars[i] != '=' && chars[i] != '/' { i += 1 }
        let name: String = chars[name_start..i].iter().collect::<String>().to_ascii_lowercase();
        while i < chars.len() && chars[i].is_whitespace() { i += 1 }
        let mut value = String::new();
        if i < chars.len() && chars[i] == '=' {
            i += 1;
            while i < chars.len() && chars[i].is_whitespace() { i += 1 }
            if i < chars.len() && (chars[i] == '"' || chars[i] == '\'') {
                let q = chars[i];
                i += 1;
                let vs = i;
                while i < chars.len() && chars[i] != q { i += 1 }
                value = chars[vs..i].iter().collect();
                i += 1;
            } else {
                let vs = i;
                while i < chars.len() && !chars[i].is_whitespace() { i += 1 }
                value = chars[vs..i].iter().collect();
            }
        }
        if !name.is_empty() { out.entry(name).or_insert(value); }
    }
    out
}

fn resolve(base: &str, href: &str) -> String {
    let href = decode_entities(href.trim());
    if href.starts_with("http://") || href.starts_with("https://") || href.starts_with("data:") {
        return href;
    }
    let scheme_end = base.find("://").map(|i| i + 3).unwrap_or(0);
    let scheme = &base[..scheme_end.saturating_sub(3)];
    if let Some(rest) = href.strip_prefix("//") {
        return format!("{scheme}://{rest}");
    }
    let origin_end = base[scheme_end..].find('/').map(|i| scheme_end + i).unwrap_or(base.len());
    let origin = &base[..origin_end];
    if href.starts_with('/') {
        return format!("{origin}{href}");
    }
    let path = &base[origin_end..];
    let path = path.split(['?', '#']).next().unwrap_or("");
    let dir = path.rfind('/').map(|i| &path[..=i]).unwrap_or("/");
    format!("{origin}{dir}{href}")
}

fn decode_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_open_graph_and_falls_back_to_title() {
        let html = r#"<html><head><title>Plain &amp; Simple</title>
            <meta property="og:description" content="A page about things">
            <meta property='og:image' content="/img/card.png"/>
            <meta name="og:site_name" content="Example">
            <link rel="shortcut icon" href="favicon.ico"></head><body><meta property="og:title" content="ignored"></body></html>"#;
        let m = parse_html(html, "https://example.com/docs/page?x=1");
        assert_eq!(m.title.as_deref(), Some("Plain & Simple"));
        assert_eq!(m.description.as_deref(), Some("A page about things"));
        assert_eq!(m.image.as_deref(), Some("https://example.com/img/card.png"));
        assert_eq!(m.site_name.as_deref(), Some("Example"));
        assert_eq!(m.icon.as_deref(), Some("https://example.com/docs/favicon.ico"));
    }

    #[test]
    fn prefers_og_title() {
        let m = parse_html(r#"<head><title>T</title><meta property="og:title" content="OG"></head>"#, "https://a.b/");
        assert_eq!(m.title.as_deref(), Some("OG"));
    }
}

#[cfg(test)]
mod live_tests {
    /// Network check, run on demand: `cargo test --release link_meta -- --ignored`
    #[test]
    #[ignore]
    fn fetches_a_real_page() {
        let m = super::fetch_blocking("https://developer.mozilla.org/en-US/").expect("fetch");
        println!("{m:?}");
        assert!(m.title.is_some() && m.image.is_some());
    }
}
