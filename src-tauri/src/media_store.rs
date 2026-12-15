use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use image::imageops::FilterType;
use image::GenericImageView;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredMediaResult {
    pub hash: String,
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
    pub byte_size: usize,
    pub original_path: String,
    pub has_previews: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaPreviewResult {
    pub hash: String,
    pub tier: String,
    pub mime_type: String,
    pub data_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaStorageStats {
    pub original_count: usize,
    pub preview_count: usize,
    pub total_bytes: u64,
    pub root_dir: String,
}

const TIER_SM: u32 = 96;
const TIER_MD: u32 = 384;
const TIER_LG: u32 = 1280;

fn media_root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?
        .join("media");
    fs::create_dir_all(dir.join("originals")).map_err(|e| e.to_string())?;
    fs::create_dir_all(dir.join("previews").join("sm")).map_err(|e| e.to_string())?;
    fs::create_dir_all(dir.join("previews").join("md")).map_err(|e| e.to_string())?;
    fs::create_dir_all(dir.join("previews").join("lg")).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn extension_for_mime(mime: &str) -> &'static str {
    match mime.to_lowercase().as_str() {
        "image/jpeg" | "image/jpg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/avif" => "avif",
        "image/svg+xml" => "svg",
        "video/mp4" => "mp4",
        "video/webm" => "webm",
        "video/quicktime" => "mov",
        _ => "bin",
    }
}

fn mime_for_extension(ext: &str) -> &'static str {
    match ext.to_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        _ => "application/octet-stream",
    }
}

fn find_original_path(root: &Path, hash: &str) -> Option<PathBuf> {
    let originals = root.join("originals");
    let entries = fs::read_dir(originals).ok()?;
    let prefix = format!("{hash}.");
    for entry in entries.flatten() {
        if let Some(name) = entry.file_name().to_str() {
            if name.starts_with(&prefix) {
                return Some(entry.path());
            }
        }
    }
    None
}

fn write_preview_tiers(root: &Path, hash: &str, bytes: &[u8]) -> Result<(u32, u32, bool), String> {
    let decoded = match image::load_from_memory(bytes) {
        Ok(img) => img,
        Err(_) => return Ok((0, 0, false)),
    };
    let (w, h) = decoded.dimensions();
    for (tier_name, max_dim, quality) in [
        ("sm", TIER_SM, 72u8),
        ("md", TIER_MD, 80u8),
        ("lg", TIER_LG, 85u8),
    ] {
        let out_path = root.join("previews").join(tier_name).join(format!("{hash}.jpg"));
        if out_path.exists() {
            continue;
        }
        let resized = if w > max_dim || h > max_dim {
            decoded.resize(max_dim, max_dim, FilterType::Triangle)
        } else {
            decoded.clone()
        };
        let rgb = resized.to_rgb8();
        let mut buf = Cursor::new(Vec::new());
        let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, quality);
        encoder
            .encode_image(&rgb)
            .map_err(|e| format!("JPEG encode failed for {tier_name}: {e}"))?;
        fs::write(&out_path, buf.into_inner()).map_err(|e| e.to_string())?;
    }
    Ok((w, h, true))
}

#[tauri::command]
pub async fn store_media_bytes(
    app: AppHandle,
    mime_type: String,
    bytes: Vec<u8>,
) -> Result<StoredMediaResult, String> {
    let root = media_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let hash = hex::encode(hasher.finalize());
        let ext = extension_for_mime(&mime_type);
        let original_path = root.join("originals").join(format!("{hash}.{ext}"));
        if !original_path.exists() {
            fs::write(&original_path, &bytes).map_err(|e| e.to_string())?;
        }
        let is_raster_image = mime_type.starts_with("image/") && mime_type != "image/svg+xml";
        let (width, height, has_previews) = if is_raster_image {
            write_preview_tiers(&root, &hash, &bytes)?
        } else {
            (0, 0, false)
        };
        Ok(StoredMediaResult {
            hash,
            mime_type,
            width,
            height,
            byte_size: bytes.len(),
            original_path: original_path.to_string_lossy().to_string(),
            has_previews,
        })
    })
    .await
    .map_err(|e| format!("Media store task failed: {e}"))?
}

#[tauri::command]
pub async fn get_media_preview(
    app: AppHandle,
    hash: String,
    tier: String,
) -> Result<MediaPreviewResult, String> {
    let root = media_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        if !hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err("Invalid media hash".to_string());
        }
        if tier == "original" {
            let path = find_original_path(&root, &hash)
                .ok_or_else(|| format!("Original media not found for {hash}"))?;
            let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("bin");
            let mime = mime_for_extension(ext).to_string();
            let data = fs::read(&path).map_err(|e| e.to_string())?;
            return Ok(MediaPreviewResult {
                hash,
                tier,
                data_url: format!("data:{mime};base64,{}", BASE64.encode(data)),
                mime_type: mime,
            });
        }
        let normalized_tier = match tier.as_str() {
            "sm" | "md" | "lg" => tier.as_str(),
            _ => "md",
        };
        let preview_path = root
            .join("previews")
            .join(normalized_tier)
            .join(format!("{hash}.jpg"));
        if !preview_path.exists() {
            if let Some(orig) = find_original_path(&root, &hash) {
                let bytes = fs::read(&orig).map_err(|e| e.to_string())?;
                let _ = write_preview_tiers(&root, &hash, &bytes);
            }
        }
        if !preview_path.exists() {
            return Err(format!("Preview {normalized_tier} unavailable for {hash}"));
        }
        let data = fs::read(&preview_path).map_err(|e| e.to_string())?;
        Ok(MediaPreviewResult {
            hash,
            tier: normalized_tier.to_string(),
            mime_type: "image/jpeg".to_string(),
            data_url: format!("data:image/jpeg;base64,{}", BASE64.encode(data)),
        })
    })
    .await
    .map_err(|e| format!("Preview task failed: {e}"))?
}

#[tauri::command]
pub async fn list_media_stats(app: AppHandle) -> Result<MediaStorageStats, String> {
    let root = media_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut original_count = 0usize;
        let mut preview_count = 0usize;
        let mut total_bytes = 0u64;
        if let Ok(entries) = fs::read_dir(root.join("originals")) {
            for entry in entries.flatten() {
                if let Ok(meta) = entry.metadata() {
                    if meta.is_file() {
                        original_count += 1;
                        total_bytes += meta.len();
                    }
                }
            }
        }
        for tier in ["sm", "md", "lg"] {
            if let Ok(entries) = fs::read_dir(root.join("previews").join(tier)) {
                for entry in entries.flatten() {
                    if let Ok(meta) = entry.metadata() {
                        if meta.is_file() {
                            preview_count += 1;
                            total_bytes += meta.len();
                        }
                    }
                }
            }
        }
        Ok(MediaStorageStats {
            original_count,
            preview_count,
            total_bytes,
            root_dir: root.to_string_lossy().to_string(),
        })
    })
    .await
    .map_err(|e| format!("Stats task failed: {e}"))?
}


#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};

    fn make_test_png(w: u32, h: u32, r: u8, g: u8, b: u8) -> Vec<u8> {
        let img = ImageBuffer::from_fn(w, h, |x, y| {
            Rgb([
                r.wrapping_add((x % 64) as u8),
                g.wrapping_add((y % 64) as u8),
                b,
            ])
        });
        let mut buf = Cursor::new(Vec::new());
        img.write_to(&mut buf, image::ImageFormat::Png)
            .expect("encode test png");
        buf.into_inner()
    }

    #[test]
    fn generates_three_preview_tiers_on_disk() {
        let temp_root = std::env::temp_dir().join(format!(
            "board_media_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&temp_root);
        fs::create_dir_all(temp_root.join("originals")).unwrap();
        fs::create_dir_all(temp_root.join("previews").join("sm")).unwrap();
        fs::create_dir_all(temp_root.join("previews").join("md")).unwrap();
        fs::create_dir_all(temp_root.join("previews").join("lg")).unwrap();

        let bytes = make_test_png(1600, 1200, 120, 80, 200);
        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let hash = hex::encode(hasher.finalize());

        let orig_path = temp_root.join("originals").join(format!("{hash}.png"));
        fs::write(&orig_path, &bytes).unwrap();

        let (w, h, ok) = write_preview_tiers(&temp_root, &hash, &bytes).unwrap();
        assert_eq!((w, h), (1600, 1200));
        assert!(ok);
        assert!(find_original_path(&temp_root, &hash).is_some());

        for (tier, max_dim) in [("sm", TIER_SM), ("md", TIER_MD), ("lg", TIER_LG)] {
            let p = temp_root.join("previews").join(tier).join(format!("{hash}.jpg"));
            assert!(p.exists(), "missing preview tier {tier}");
            let decoded = image::open(&p).expect("decode generated preview");
            let (pw, ph) = decoded.dimensions();
            assert!(pw <= max_dim && ph <= max_dim, "tier {tier} too large: {pw}x{ph}");
            assert!(pw > 0 && ph > 0);
        }

        let _ = fs::remove_dir_all(&temp_root);
    }
}
