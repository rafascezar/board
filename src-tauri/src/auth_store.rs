use keyring::Entry;
use std::process::Command;

const SERVICE_NAME: &str = "com.rafascezar.board.cloud";

fn normalize_account(endpoint: &str) -> Result<String, String> {
    let trimmed = endpoint.trim().trim_end_matches('/');
    if trimmed.is_empty() || (!trimmed.starts_with("https://") && !trimmed.starts_with("http://")) {
        return Err("Invalid cloud server URL.".into());
    }
    Ok(trimmed.to_ascii_lowercase())
}

#[tauri::command]
pub fn save_cloud_token(endpoint: String, token: String) -> Result<(), String> {
    let account = normalize_account(&endpoint)?;
    let trimmed_token = token.trim();
    if trimmed_token.is_empty() {
        return Err("Device token cannot be empty.".into());
    }
    let entry = Entry::new(SERVICE_NAME, &account).map_err(|e| format!("Keychain error: {e}"))?;
    entry
        .set_password(trimmed_token)
        .map_err(|e| format!("Could not save token to OS keychain: {e}"))
}

#[tauri::command]
pub fn load_cloud_token(endpoint: String) -> Result<Option<String>, String> {
    let account = normalize_account(&endpoint)?;
    let entry = Entry::new(SERVICE_NAME, &account).map_err(|e| format!("Keychain error: {e}"))?;
    match entry.get_password() {
        Ok(token) if !token.trim().is_empty() => Ok(Some(token)),
        Ok(_) => Ok(None),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Could not read token from OS keychain: {e}")),
    }
}

#[tauri::command]
pub fn delete_cloud_token(endpoint: String) -> Result<(), String> {
    let account = normalize_account(&endpoint)?;
    let entry = Entry::new(SERVICE_NAME, &account).map_err(|e| format!("Keychain error: {e}"))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Could not remove token from OS keychain: {e}")),
    }
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err("Only http(s) URLs can be opened.".into());
    }
    if trimmed.chars().any(|ch| ch.is_control() || ch == '"' || ch == '\'' || ch == '\n' || ch == '\r') {
        return Err("URL contains invalid characters.".into());
    }

    #[cfg(target_os = "windows")]
    let status = Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", trimmed])
        .spawn()
        .map_err(|e| format!("Could not open browser: {e}"))?;

    #[cfg(target_os = "macos")]
    let status = Command::new("open")
        .arg(trimmed)
        .spawn()
        .map_err(|e| format!("Could not open browser: {e}"))?;

    #[cfg(all(unix, not(target_os = "macos")))]
    let status = Command::new("xdg-open")
        .arg(trimmed)
        .spawn()
        .map_err(|e| format!("Could not open browser: {e}"))?;

    let _ = status;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::normalize_account;

    #[test]
    fn normalizes_valid_endpoints() {
        assert_eq!(
            normalize_account(" https://Board.Orafacezar.workers.dev/ ").unwrap(),
            "https://board.orafacezar.workers.dev"
        );
        assert!(normalize_account("javascript:alert(1)").is_err());
        assert!(normalize_account("").is_err());
    }
}
