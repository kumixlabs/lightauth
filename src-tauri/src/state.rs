use crate::vault::{storage, types::Vault};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

pub struct AppState {
    inner: Result<(PathBuf, Mutex<Vault>), String>,
}

impl AppState {
    pub fn open(path: Result<PathBuf, String>) -> Self {
        Self {
            inner: path.and_then(|path| {
                let vault = storage::load_vault(&path)?;
                Ok((path, Mutex::new(vault)))
            }),
        }
    }

    pub fn vault(&self) -> Result<MutexGuard<'_, Vault>, String> {
        self.inner
            .as_ref()
            .map_err(Clone::clone)?
            .1
            .lock()
            .map_err(|e| e.to_string())
    }

    pub fn write_export(&self, target: &Path, data: &str) -> Result<(), String> {
        let (path, _) = self.inner.as_ref().map_err(Clone::clone)?;
        let active = path.canonicalize().map_err(|e| e.to_string())?;
        let destination = match target.canonicalize() {
            Ok(path) => path,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let parent = target
                    .parent()
                    .filter(|p| !p.as_os_str().is_empty())
                    .unwrap_or(Path::new("."));
                let name = target.file_name().ok_or("Invalid export name")?;
                parent.canonicalize().map_err(|e| e.to_string())?.join(name)
            }
            Err(e) => return Err(e.to_string()),
        };
        if active == destination
            || (cfg!(windows)
                && active
                    .as_os_str()
                    .eq_ignore_ascii_case(destination.as_os_str()))
        {
            return Err("ACTIVE_VAULT".into());
        }
        storage::write_atomic(target, data)
    }

    pub fn commit(&self, mut current: MutexGuard<'_, Vault>, next: Vault) -> Result<(), String> {
        let (path, _) = self.inner.as_ref().map_err(Clone::clone)?;
        storage::save_vault(path, &next)?;
        *current = next;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exports_cannot_replace_the_active_vault() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let path = dir.join("vault.json");
        let state = AppState::open(Ok(path.clone()));
        let original = std::fs::read(&path).unwrap();
        assert!(state.write_export(&path, "{}").is_err());
        assert!(state.write_export(&dir.join("./vault.json"), "{}").is_err());
        #[cfg(windows)]
        assert!(state.write_export(&dir.join("VAULT.JSON"), "{}").is_err());
        #[cfg(unix)]
        {
            let alias = dir.join("alias.json");
            std::os::unix::fs::symlink(&path, &alias).unwrap();
            assert!(state.write_export(&alias, "{}").is_err());
        }
        let backup = dir.join("backup.json");
        state.write_export(&backup, "{}").unwrap();
        state.write_export(&backup, "[]").unwrap();
        assert_eq!(std::fs::read(backup).unwrap(), b"[]");
        assert_eq!(std::fs::read(path).unwrap(), original);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn invalid_vault_stays_intact_and_unavailable() {
        let path = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::write(&path, b"{broken").unwrap();
        let state = AppState::open(Ok(path.clone()));
        assert!(state.vault().is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"{broken");
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn only_saved_changes_reach_memory() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let path = dir.join("vault.json");
        let state = AppState::open(Ok(path.clone()));
        let current = state.vault().unwrap();
        let mut next = current.clone();
        next.workspaces[0].name = "Saved".into();
        state.commit(current, next).unwrap();
        assert_eq!(
            storage::load_vault(&path).unwrap().workspaces[0].name,
            "Saved"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
                0o600
            );
        }
        std::fs::remove_file(&path).unwrap();
        std::fs::create_dir(&path).unwrap();
        let current = state.vault().unwrap();
        let mut next = current.clone();
        next.workspaces.clear();
        assert!(state.commit(current, next).is_err());
        assert_eq!(state.vault().unwrap().workspaces[0].name, "Saved");
        std::fs::remove_dir(path).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }
}
