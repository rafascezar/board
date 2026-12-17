use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::Deserialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardFileInput {
    pub file_name: String,
    pub hash: Option<String>,
    pub bytes_base64: Option<String>,
}

fn sanitize_file_name(raw: &str) -> String {
    let base = Path::new(raw)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("board-file");
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if (c as u32) < 0x20 => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "board-file".to_string()
    } else {
        trimmed.to_string()
    }
}

fn dedupe_file_name(name: &str, used: &mut HashSet<String>) -> String {
    let lower = name.to_lowercase();
    if used.insert(lower) {
        return name.to_string();
    }
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or(name);
    let ext = path.extension().and_then(|s| s.to_str());
    for n in 2..1000 {
        let candidate = match ext {
            Some(e) if !e.is_empty() => format!("{stem} ({n}).{e}"),
            _ => format!("{stem} ({n})"),
        };
        if used.insert(candidate.to_lowercase()) {
            return candidate;
        }
    }
    name.to_string()
}

fn find_stored_original(app: &AppHandle, hash: &str) -> Option<PathBuf> {
    if hash.is_empty() || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let originals = app.path().app_data_dir().ok()?.join("media").join("originals");
    let entries = fs::read_dir(originals).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.file_stem().and_then(|s| s.to_str()) == Some(hash) && path.is_file() {
            return Some(path);
        }
    }
    None
}

fn cleanup_old_batches(root: &Path, keep_dir: &Path) {
    let Ok(entries) = fs::read_dir(root) else { return };
    let mut dirs: Vec<(SystemTime, PathBuf)> = entries
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            if p == keep_dir || !p.is_dir() {
                return None;
            }
            let modified = e.metadata().ok()?.modified().ok()?;
            Some((modified, p))
        })
        .collect();
    dirs.sort_by(|a, b| b.0.cmp(&a.0));
    // Keep the most recent previous batch in case another app is still reading it; remove older ones.
    for (_, old_dir) in dirs.into_iter().skip(1) {
        let _ = fs::remove_dir_all(old_dir);
    }
}

#[tauri::command]
pub fn copy_files_to_clipboard(
    app: AppHandle,
    files: Vec<ClipboardFileInput>,
    tldraw_html: Option<String>,
) -> Result<usize, String> {
    if files.is_empty() {
        return Err("No files provided".to_string());
    }

    let root = app
        .path()
        .cache_dir()
        .map_err(|e| format!("Failed to resolve cache dir: {e}"))?
        .join("board-clipboard");
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let batch_dir = root.join(format!("batch-{stamp}"));
    fs::create_dir_all(&batch_dir).map_err(|e| format!("Failed to create clipboard cache dir: {e}"))?;

    let mut used_names = HashSet::new();
    let mut staged_paths = Vec::with_capacity(files.len());

    for item in files {
        let clean_name = dedupe_file_name(&sanitize_file_name(&item.file_name), &mut used_names);
        let dest = batch_dir.join(&clean_name);

        if let Some(hash) = item.hash.as_deref() {
            if let Some(src) = find_stored_original(&app, hash) {
                fs::copy(&src, &dest).map_err(|e| format!("Failed to stage file from disk: {e}"))?;
                staged_paths.push(dest);
                continue;
            }
        }

        if let Some(b64) = item.bytes_base64.as_deref() {
            let bytes = BASE64
                .decode(b64)
                .map_err(|e| format!("Invalid base64 payload: {e}"))?;
            fs::write(&dest, bytes).map_err(|e| format!("Failed to write staged file: {e}"))?;
            staged_paths.push(dest);
        }
    }

    if staged_paths.is_empty() {
        let _ = fs::remove_dir_all(&batch_dir);
        return Err("No readable files to copy".to_string());
    }

    set_os_clipboard_files(&staged_paths, tldraw_html.as_deref())?;
    cleanup_old_batches(&root, &batch_dir);
    Ok(staged_paths.len())
}

#[cfg(target_os = "windows")]
fn set_os_clipboard_files(paths: &[PathBuf], tldraw_html: Option<&str>) -> Result<(), String> {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;

    const CF_HDROP: u32 = 15;
    const GMEM_MOVEABLE: u32 = 0x0002;
    const GMEM_ZEROINIT: u32 = 0x0040;

    #[repr(C)]
    struct DropFiles {
        p_files: u32,
        pt_x: i32,
        pt_y: i32,
        f_nc: i32,
        f_wide: i32,
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn OpenClipboard(hwnd_new_owner: *mut c_void) -> i32;
        fn EmptyClipboard() -> i32;
        fn SetClipboardData(u_format: u32, h_mem: *mut c_void) -> *mut c_void;
        fn CloseClipboard() -> i32;
        fn RegisterClipboardFormatW(lpsz_format: *const u16) -> u32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GlobalAlloc(u_flags: u32, dw_bytes: usize) -> *mut c_void;
        fn GlobalLock(h_mem: *mut c_void) -> *mut c_void;
        fn GlobalUnlock(h_mem: *mut c_void) -> i32;
        fn GlobalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    unsafe fn alloc_global_bytes(bytes: &[u8]) -> Result<*mut c_void, String> {
        let handle = unsafe { GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, bytes.len()) };
        if handle.is_null() {
            return Err("GlobalAlloc failed".to_string());
        }
        let locked = unsafe { GlobalLock(handle) };
        if locked.is_null() {
            unsafe { GlobalFree(handle) };
            return Err("GlobalLock failed".to_string());
        }
        unsafe {
            ptr::copy_nonoverlapping(bytes.as_ptr(), locked as *mut u8, bytes.len());
            GlobalUnlock(handle);
        }
        Ok(handle)
    }

    // Build DROPFILES + UTF-16LE null-terminated paths + final double-null terminator.
    let mut wide_paths: Vec<u16> = Vec::new();
    for path in paths {
        let resolved = fs::canonicalize(path).unwrap_or_else(|_| path.clone());
        let display = resolved.to_string_lossy();
        let clean = display.strip_prefix(r"\\?\").unwrap_or(&display);
        let os_str = std::ffi::OsStr::new(clean);
        wide_paths.extend(os_str.encode_wide());
        wide_paths.push(0);
    }
    wide_paths.push(0);

    let header = DropFiles {
        p_files: std::mem::size_of::<DropFiles>() as u32,
        pt_x: 0,
        pt_y: 0,
        f_nc: 0,
        f_wide: 1,
    };
    let mut drop_bytes = Vec::with_capacity(std::mem::size_of::<DropFiles>() + wide_paths.len() * 2);
    let header_slice = unsafe {
        std::slice::from_raw_parts(
            (&header as *const DropFiles) as *const u8,
            std::mem::size_of::<DropFiles>(),
        )
    };
    drop_bytes.extend_from_slice(header_slice);
    for unit in wide_paths {
        drop_bytes.extend_from_slice(&unit.to_le_bytes());
    }

    let cf_html_bytes = tldraw_html.map(build_windows_cf_html);

    unsafe {
        // Retry briefly in case another app briefly holds the clipboard lock.
        let mut opened = false;
        for _ in 0..8 {
            if OpenClipboard(ptr::null_mut()) != 0 {
                opened = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(12));
        }
        if !opened {
            return Err("Could not open Windows clipboard".to_string());
        }
        if EmptyClipboard() == 0 {
            CloseClipboard();
            return Err("Could not clear Windows clipboard".to_string());
        }

        let h_drop = match alloc_global_bytes(&drop_bytes) {
            Ok(h) => h,
            Err(e) => {
                CloseClipboard();
                return Err(e);
            }
        };
        if SetClipboardData(CF_HDROP, h_drop).is_null() {
            GlobalFree(h_drop);
            CloseClipboard();
            return Err("SetClipboardData(CF_HDROP) failed".to_string());
        }

        if let Some(html_bytes) = cf_html_bytes {
            let fmt_name: Vec<u16> = "HTML Format\0".encode_utf16().collect();
            let cf_html = RegisterClipboardFormatW(fmt_name.as_ptr());
            if cf_html != 0 {
                if let Ok(h_html) = alloc_global_bytes(&html_bytes) {
                    if SetClipboardData(cf_html, h_html).is_null() {
                        GlobalFree(h_html);
                    }
                }
            }
        }

        CloseClipboard();
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn build_windows_cf_html(fragment: &str) -> Vec<u8> {
    let prefix = "<html><body>\r\n<!--StartFragment-->";
    let suffix = "<!--EndFragment-->\r\n</body></html>";
    let header_template =
        "Version:0.9\r\nStartHTML:0000000000\r\nEndHTML:0000000000\r\nStartFragment:0000000000\r\nEndFragment:0000000000\r\n";
    let start_html = header_template.len();
    let start_fragment = start_html + prefix.len();
    let end_fragment = start_fragment + fragment.len();
    let end_html = end_fragment + suffix.len();
    let mut out = format!(
        "Version:0.9\r\nStartHTML:{start_html:010}\r\nEndHTML:{end_html:010}\r\nStartFragment:{start_fragment:010}\r\nEndFragment:{end_fragment:010}\r\n{prefix}{fragment}{suffix}\0"
    );
    out.shrink_to_fit();
    out.into_bytes()
}

#[cfg(target_os = "macos")]
fn set_os_clipboard_files(paths: &[PathBuf], tldraw_html: Option<&str>) -> Result<(), String> {
    use std::process::Command;

    let path_strings: Vec<String> = paths
        .iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    let payload = serde_json::json!({
        "paths": path_strings,
        "html": tldraw_html,
    })
    .to_string();

    let script = r#"
ObjC.import('AppKit');
ObjC.import('Foundation');
function run(argv) {
  var data = JSON.parse(argv[0]);
  var pb = $.NSPasteboard.generalPasteboard;
  pb.clearContents();
  var urls = $.NSMutableArray.alloc.init;
  for (var i = 0; i < data.paths.length; i++) {
    urls.addObject($.NSURL.fileURLWithPath($(data.paths[i])));
  }
  pb.writeObjects(urls);
  if (data.html) {
    pb.setStringForType($(data.html), $('public.html'));
  }
}
"#;

    let output = Command::new("osascript")
        .args(["-l", "JavaScript", "-e", script, &payload])
        .output()
        .map_err(|e| format!("Failed to invoke osascript: {e}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(())
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn set_os_clipboard_files(_paths: &[PathBuf], _tldraw_html: Option<&str>) -> Result<(), String> {
    Err("Native file clipboard is only supported on Windows and macOS".to_string())
}
