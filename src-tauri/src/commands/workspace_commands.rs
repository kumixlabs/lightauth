use tauri::State;

use super::account_commands::{has_duplicate_account, next_account_sort_order};
use crate::state::AppState;
use crate::totp::generator::{generate_code, sanitize_secret};
use crate::vault::storage;
use crate::vault::types::{Account, ImportResult, Vault, Workspace};

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct WorkspaceAccountExport {
    pub issuer: String,
    pub account: String,
    pub secret: String,
    #[serde(default = "default_algo")]
    pub algorithm: String,
    #[serde(default = "default_digits")]
    pub digits: u8,
    #[serde(default = "default_period")]
    pub period: u32,
}

fn default_algo() -> String {
    "SHA1".to_string()
}
fn default_digits() -> u8 {
    6
}
fn default_period() -> u32 {
    30
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct WorkspaceExportData {
    pub version: u32,
    pub workspace_name: String,
    pub accounts: Vec<WorkspaceAccountExport>,
}

#[derive(serde::Deserialize)]
#[serde(untagged)]
enum WorkspaceImportPayload {
    Wrapped(WorkspaceExportData),
    List(Vec<WorkspaceAccountExport>),
}

#[tauri::command]
pub fn workspace_list(state: State<AppState>) -> Result<Vec<Workspace>, String> {
    let vault = state.vault.lock().map_err(|e| e.to_string())?;
    let mut ws = vault.workspaces.clone();
    ws.sort_by_key(|w| w.sort_order);
    for w in &mut ws {
        w.account_count = vault
            .accounts
            .iter()
            .filter(|a| a.workspace_id == w.id)
            .count();
    }
    Ok(ws)
}

#[tauri::command]
pub fn workspace_create(name: String, state: State<AppState>) -> Result<Workspace, String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Workspace name cannot be empty".into());
    }
    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    let now = chrono::Utc::now().to_rfc3339();
    let max_order = vault
        .workspaces
        .iter()
        .map(|w| w.sort_order)
        .max()
        .unwrap_or(-1);
    let ws = Workspace {
        id: uuid::Uuid::new_v4().to_string(),
        name: trimmed,
        sort_order: max_order + 1,
        created_at: now.clone(),
        updated_at: now,
        account_count: 0,
    };
    vault.workspaces.push(ws.clone());
    storage::save_vault(&vault)?;
    Ok(ws)
}

#[tauri::command]
pub fn workspace_update(
    id: String,
    name: String,
    state: State<AppState>,
) -> Result<Workspace, String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Workspace name cannot be empty".into());
    }
    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    let ws = vault
        .workspaces
        .iter_mut()
        .find(|w| w.id == id)
        .ok_or("Workspace not found")?;
    ws.name = trimmed;
    ws.updated_at = chrono::Utc::now().to_rfc3339();
    let result = ws.clone();
    storage::save_vault(&vault)?;
    Ok(result)
}

pub fn delete_workspace_in_vault(vault: &mut Vault, id: &str) -> Result<(), String> {
    if vault.workspaces.len() <= 1 {
        return Err("Cannot delete the last workspace".into());
    }
    vault.workspaces.retain(|w| w.id != id);
    vault.accounts.retain(|a| a.workspace_id != id);
    Ok(())
}

#[tauri::command]
pub fn workspace_delete(id: String, state: State<AppState>) -> Result<(), String> {
    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    delete_workspace_in_vault(&mut vault, &id)?;
    storage::save_vault(&vault)?;
    Ok(())
}

pub fn build_workspace_export(
    vault: &Vault,
    workspace_id: &str,
) -> Result<WorkspaceExportData, String> {
    let ws = vault
        .workspaces
        .iter()
        .find(|w| w.id == workspace_id)
        .ok_or("Workspace not found")?;

    let mut ws_accounts: Vec<_> = vault
        .accounts
        .iter()
        .filter(|a| a.workspace_id == workspace_id)
        .collect();
    ws_accounts.sort_by_key(|a| a.sort_order);

    let accounts: Vec<WorkspaceAccountExport> = ws_accounts
        .into_iter()
        .map(|a| WorkspaceAccountExport {
            issuer: a.issuer.clone(),
            account: a.account.clone(),
            secret: a.secret.clone(),
            algorithm: a.algorithm.clone(),
            digits: a.digits,
            period: a.period,
        })
        .collect();

    Ok(WorkspaceExportData {
        version: 1,
        workspace_name: ws.name.clone(),
        accounts,
    })
}

#[tauri::command]
pub fn workspace_export(
    workspace_id: String,
    path: String,
    state: State<AppState>,
) -> Result<(), String> {
    let vault = state.vault.lock().map_err(|e| e.to_string())?;
    let export = build_workspace_export(&vault, &workspace_id)?;
    let data = serde_json::to_string_pretty(&export).map_err(|e| e.to_string())?;
    storage::write_atomic(std::path::Path::new(&path), &data)
}

pub fn import_workspace_accounts(
    vault: &mut Vault,
    workspace_id: &str,
    incoming_accounts: Vec<WorkspaceAccountExport>,
) -> Result<ImportResult, String> {
    if !vault.workspaces.iter().any(|w| w.id == workspace_id) {
        return Err("Target workspace not found".into());
    }

    let mut imported = 0u32;
    let mut skipped = 0u32;
    let now = chrono::Utc::now().to_rfc3339();

    for acc in incoming_accounts {
        let clean_secret = sanitize_secret(&acc.secret);
        if generate_code(&clean_secret, &acc.algorithm, acc.digits, acc.period).is_err() {
            skipped += 1;
            continue;
        }

        if has_duplicate_account(
            vault,
            workspace_id,
            &acc.issuer,
            &acc.account,
            &clean_secret,
        ) {
            skipped += 1;
        } else {
            vault.accounts.push(Account {
                id: uuid::Uuid::new_v4().to_string(),
                workspace_id: workspace_id.to_string(),
                issuer: acc.issuer,
                account: acc.account,
                secret: clean_secret,
                algorithm: acc.algorithm,
                digits: acc.digits,
                period: acc.period,
                sort_order: next_account_sort_order(vault, workspace_id),
                created_at: now.clone(),
                updated_at: now.clone(),
            });
            imported += 1;
        }
    }

    Ok(ImportResult { imported, skipped })
}

#[tauri::command]
pub fn workspace_import(
    workspace_id: String,
    path: String,
    state: State<AppState>,
) -> Result<ImportResult, String> {
    let data = std::fs::read_to_string(&path).map_err(|e| format!("Failed to read file: {e}"))?;
    let payload: WorkspaceImportPayload =
        serde_json::from_str(&data).map_err(|e| format!("Invalid workspace backup format: {e}"))?;

    let incoming_accounts = match payload {
        WorkspaceImportPayload::Wrapped(wrapped) => wrapped.accounts,
        WorkspaceImportPayload::List(list) => list,
    };

    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    let result = import_workspace_accounts(&mut vault, &workspace_id, incoming_accounts)?;
    if result.imported > 0 {
        storage::save_vault(&vault)?;
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::{
        build_workspace_export, delete_workspace_in_vault, import_workspace_accounts,
        WorkspaceAccountExport,
    };
    use crate::vault::types::{Account, Vault, Workspace};

    #[test]
    fn delete_workspace_blocks_last_and_removes_accounts_otherwise() {
        let mut vault = Vault::default();
        let default_ws = vault.workspaces[0].id.clone();
        assert!(delete_workspace_in_vault(&mut vault, &default_ws).is_err());

        vault.workspaces.push(Workspace {
            id: "ws2".into(),
            name: "Work".into(),
            sort_order: 1,
            created_at: String::new(),
            updated_at: String::new(),
            account_count: 0,
        });
        vault.accounts.push(Account {
            id: "a1".into(),
            workspace_id: "ws2".into(),
            issuer: "GitHub".into(),
            account: "user".into(),
            secret: "JBSWY3DPEHPK3PXP".into(),
            algorithm: "SHA1".into(),
            digits: 6,
            period: 30,
            sort_order: 0,
            created_at: String::new(),
            updated_at: String::new(),
        });

        delete_workspace_in_vault(&mut vault, "ws2").unwrap();
        assert_eq!(vault.workspaces.len(), 1);
        assert!(vault.accounts.is_empty());
    }

    #[test]
    fn workspace_export_and_import_respects_order_and_case_insensitive_duplicates() {
        let mut vault = Vault::default();
        let ws = vault.workspaces[0].id.clone();
        let entries = vec![WorkspaceAccountExport {
            issuer: "GitHub".into(),
            account: "octocat".into(),
            secret: "jbsw y3dp ehpk 3pxp".into(),
            algorithm: "SHA1".into(),
            digits: 6,
            period: 30,
        }];
        let res = import_workspace_accounts(&mut vault, &ws, entries).unwrap();
        assert_eq!(res.imported, 1);

        let exported = build_workspace_export(&vault, &ws).unwrap();
        assert_eq!(exported.accounts.len(), 1);
        assert_eq!(exported.accounts[0].secret, "JBSWY3DPEHPK3PXP");

        let dup_res = import_workspace_accounts(
            &mut vault,
            &ws,
            vec![WorkspaceAccountExport {
                issuer: "GITHUB".into(),
                account: "OCTOCAT".into(),
                secret: "JBSWY3DPEHPK3PXP".into(),
                algorithm: "SHA1".into(),
                digits: 6,
                period: 30,
            }],
        )
        .unwrap();
        assert_eq!(dup_res.imported, 0);
        assert_eq!(dup_res.skipped, 1);
    }
}
