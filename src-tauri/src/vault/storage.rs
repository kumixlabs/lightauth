use std::fs;
use std::path::{Path, PathBuf};

use crate::vault::types::Vault;

fn vault_path() -> PathBuf {
    let dir = dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("lightauth");
    fs::create_dir_all(&dir).ok();
    dir.join("vault.json")
}

/// Write `data` atomically (`<filename>.tmp` -> target) and restrict Unix permissions to 0600.
pub fn write_atomic(path: &Path, data: &str) -> Result<(), String> {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {e}"))?;
    }
    let tmp_name = path
        .file_name()
        .map(|n| format!("{}.tmp", n.to_string_lossy()))
        .unwrap_or_else(|| "temp.tmp".to_string());
    let tmp_path = path.with_file_name(tmp_name);
    fs::write(&tmp_path, data).map_err(|e| format!("Failed to write temp file: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600))
            .map_err(|e| format!("Failed to set permissions: {e}"))?;
    }
    fs::rename(&tmp_path, path).map_err(|e| format!("Failed to commit file: {e}"))
}

pub fn load_vault() -> Vault {
    let path = vault_path();
    if path.exists() {
        let mut last_err = None;
        let mut data = None;
        for attempt in 0..3 {
            match fs::read_to_string(&path) {
                Ok(content) => {
                    data = Some(content);
                    break;
                }
                Err(e) => {
                    last_err = Some(e);
                    if attempt < 2 {
                        std::thread::sleep(std::time::Duration::from_millis(50));
                    }
                }
            }
        }
        let Some(data) = data else {
            // Never overwrite an unreadable vault file with an empty vault.
            if let Some(e) = last_err {
                eprintln!("Failed to read vault at {}: {e}", path.display());
            }
            return Vault::default();
        };
        match serde_json::from_str(&data) {
            Ok(vault) => return vault,
            Err(_) => {
                // Preserve the corrupt file for manual recovery instead of
                // silently replacing it with an empty vault on next save.
                // Timestamped so a second corruption never overwrites the first backup.
                let bak =
                    path.with_extension(format!("{}.json.bak", chrono::Utc::now().timestamp()));
                if let Err(e) = fs::rename(&path, &bak) {
                    eprintln!("Failed to preserve corrupt vault as {}: {e}", bak.display());
                }
            }
        }
    }
    let vault = Vault::default();
    save_vault(&vault).ok();
    vault
}

pub fn save_vault(vault: &Vault) -> Result<(), String> {
    let path = vault_path();
    let data = serde_json::to_string_pretty(vault).map_err(|e| format!("Serialize error: {e}"))?;
    write_atomic(&path, &data)
}
