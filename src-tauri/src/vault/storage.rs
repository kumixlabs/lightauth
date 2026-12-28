use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use crate::vault::types::Vault;

pub fn vault_path() -> Result<PathBuf, String> {
    dirs::data_dir()
        .map(|dir| dir.join("lightauth/vault.json"))
        .ok_or_else(|| "Application data directory unavailable".into())
}

pub fn write_atomic(path: &Path, data: &str) -> Result<(), String> {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {e}"))?;
    }
    let tmp = path.with_file_name(format!(".{}.tmp", uuid::Uuid::new_v4()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(&tmp)
        .map_err(|e| format!("Failed to create temp file: {e}"))?;
    let result = file
        .write_all(data.as_bytes())
        .and_then(|_| file.sync_all());
    drop(file);
    result.and_then(|_| fs::rename(&tmp, path)).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Failed to commit file: {e}")
    })
}

pub fn load_vault(path: &Path) -> Result<Vault, String> {
    for attempt in 0..10 {
        match fs::read(path) {
            Ok(data) => {
                return serde_json::from_slice(&data).map_err(|e| format!("Invalid vault: {e}"))
            }
            Err(e)
                if attempt == 0
                    && e.kind() == io::ErrorKind::NotFound
                    && fs::symlink_metadata(path)
                        .is_err_and(|e| e.kind() == io::ErrorKind::NotFound) =>
            {
                let vault = Vault::default();
                save_vault(path, &vault)?;
                return Ok(vault);
            }
            Err(_) if attempt < 9 => std::thread::sleep(std::time::Duration::from_millis(100)),
            Err(e) => return Err(format!("Failed to read vault: {e}")),
        }
    }
    unreachable!()
}

pub fn save_vault(path: &Path, vault: &Vault) -> Result<(), String> {
    let data = serde_json::to_string_pretty(vault).map_err(|e| format!("Serialize error: {e}"))?;
    write_atomic(path, &data)
}
