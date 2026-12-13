use tauri::State;

use super::account_commands::{has_duplicate_account, next_account_sort_order};
use crate::state::AppState;
use crate::totp::generator::{generate_code, sanitize_secret};
use crate::vault::storage;
use crate::vault::types::{ImportResult, Vault};

#[tauri::command]
pub fn vault_export(path: String, state: State<AppState>) -> Result<(), String> {
    let vault = state.vault.lock().map_err(|e| e.to_string())?;
    let data = serde_json::to_string_pretty(&*vault).map_err(|e| e.to_string())?;
    storage::write_atomic(std::path::Path::new(&path), &data)
}

pub fn import_vault_data(vault: &mut Vault, incoming: Vault) -> ImportResult {
    let mut imported = 0u32;
    let mut skipped = 0u32;

    // Resolve and create incoming workspaces (including empty ones) upfront so
    // backups preserve workspace structure and remap matching default names cleanly.
    let mut ws_remap = std::collections::HashMap::<String, String>::new();
    for iw in incoming.workspaces {
        if vault.workspaces.iter().any(|w| w.id == iw.id) {
            ws_remap.insert(iw.id.clone(), iw.id);
        } else if let Some(existing) = vault
            .workspaces
            .iter()
            .find(|w| w.name.trim().eq_ignore_ascii_case(iw.name.trim()))
        {
            ws_remap.insert(iw.id, existing.id.clone());
        } else {
            let mut ws = iw;
            let max_ws_order = vault
                .workspaces
                .iter()
                .map(|w| w.sort_order)
                .max()
                .unwrap_or(-1);
            ws.sort_order = max_ws_order + 1;
            ws_remap.insert(ws.id.clone(), ws.id.clone());
            vault.workspaces.push(ws);
        }
    }

    for mut account in incoming.accounts {
        let clean_secret = sanitize_secret(&account.secret);

        // Skip invalid secrets (same rule as workspace import)
        if generate_code(
            &clean_secret,
            &account.algorithm,
            account.digits,
            account.period,
        )
        .is_err()
        {
            skipped += 1;
            continue;
        }

        if let Some(mapped_ws) = ws_remap.get(&account.workspace_id) {
            account.workspace_id = mapped_ws.clone();
        } else if !vault
            .workspaces
            .iter()
            .any(|w| w.id == account.workspace_id)
        {
            if let Some(first) = vault.workspaces.first() {
                account.workspace_id = first.id.clone();
            } else {
                skipped += 1; // nowhere to place the account
                continue;
            }
        }

        // Duplicate detection: issuer + account + secret, case-insensitive within target workspace
        if has_duplicate_account(
            vault,
            &account.workspace_id,
            &account.issuer,
            &account.account,
            &clean_secret,
        ) {
            skipped += 1;
            continue;
        }
        account.secret = clean_secret;

        // Assign a fresh ID if the incoming ID collides with an existing account,
        // and place it at the end of the target workspace order.
        if vault.accounts.iter().any(|a| a.id == account.id) {
            account.id = uuid::Uuid::new_v4().to_string();
        }
        account.sort_order = next_account_sort_order(vault, &account.workspace_id);
        vault.accounts.push(account);
        imported += 1;
    }

    ImportResult { imported, skipped }
}

#[tauri::command]
pub fn vault_import(path: String, state: State<AppState>) -> Result<ImportResult, String> {
    let data = std::fs::read_to_string(&path).map_err(|e| format!("Failed to read file: {e}"))?;
    let incoming: Vault =
        serde_json::from_str(&data).map_err(|e| format!("Invalid vault file: {e}"))?;

    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    let result = import_vault_data(&mut vault, incoming);
    // A workspace-only backup imports zero accounts but still changes the vault.
    storage::save_vault(&vault)?;

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::import_vault_data;
    use crate::vault::types::{Account, Vault, Workspace};

    fn sample_workspace(id: &str, name: &str, sort_order: i32) -> Workspace {
        Workspace {
            id: id.into(),
            name: name.into(),
            sort_order,
            created_at: String::new(),
            updated_at: String::new(),
            account_count: 0,
        }
    }

    fn sample_account(id: &str, workspace_id: &str, issuer: &str, account: &str) -> Account {
        Account {
            id: id.into(),
            workspace_id: workspace_id.into(),
            issuer: issuer.into(),
            account: account.into(),
            secret: "JBSWY3DPEHPK3PXP".into(),
            algorithm: "SHA1".into(),
            digits: 6,
            period: 30,
            sort_order: 0,
            created_at: String::new(),
            updated_at: String::new(),
        }
    }

    #[test]
    fn vault_import_scopes_duplicates_per_workspace_and_appends_workspace_order() {
        let mut vault = Vault::default();
        let default_ws = vault.workspaces[0].id.clone();
        vault.accounts.push(sample_account(
            "existing-id",
            &default_ws,
            "GitHub",
            "user@example.com",
        ));

        let incoming = Vault {
            workspaces: vec![
                sample_workspace(&default_ws, "Personal", 0),
                sample_workspace("work-ws", "Work", 0),
            ],
            accounts: vec![
                // Case-insensitive duplicate in default workspace -> skipped
                sample_account("dup-id", &default_ws, " github ", "USER@EXAMPLE.COM"),
                // Same issuer/account/secret in another workspace + colliding ID -> imported with new ID
                sample_account("existing-id", "work-ws", "GitHub", "user@example.com"),
            ],
        };

        let result = import_vault_data(&mut vault, incoming);
        assert_eq!(result.imported, 1);
        assert_eq!(result.skipped, 1);
        assert_eq!(vault.workspaces.len(), 2);
        assert_eq!(vault.workspaces[1].sort_order, 1);
        assert_eq!(vault.accounts.len(), 2);
        assert_ne!(vault.accounts[1].id, "existing-id");
    }

    #[test]
    fn vault_import_adds_empty_workspaces_from_backup() {
        let mut vault = Vault::default();
        let incoming = Vault {
            workspaces: vec![sample_workspace("empty-ws", "Empty", 0)],
            accounts: vec![],
        };
        let result = import_vault_data(&mut vault, incoming);
        assert_eq!(result.imported, 0);
        assert_eq!(vault.workspaces.len(), 2);
    }
}
