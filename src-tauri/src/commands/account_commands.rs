use std::path::PathBuf;

use tauri::State;

use crate::import::qr::{decode_qr_bytes, decode_qr_image};
use crate::import::uri::parse_otpauth_uri;
use crate::state::AppState;
use crate::totp::generator::{build_otpauth_uri, generate_code, sanitize_secret};
use crate::totp::qr::QrCode;
use crate::vault::storage;
use crate::vault::types::{
    Account, AccountInput, AccountPatch, AccountShare, AccountWithCode, ImportResult, Vault,
};

fn input_to_account(input: AccountInput, workspace_id: &str) -> Account {
    let now = chrono::Utc::now().to_rfc3339();
    Account {
        id: uuid::Uuid::new_v4().to_string(),
        workspace_id: workspace_id.to_string(),
        issuer: input.issuer,
        account: input.account,
        secret: input.secret,
        algorithm: input.algorithm,
        digits: input.digits,
        period: input.period,
        sort_order: 0,
        created_at: now.clone(),
        updated_at: now,
    }
}

fn account_with_code(account: &Account) -> AccountWithCode {
    let (code, seconds_remaining) = generate_code(
        &account.secret,
        &account.algorithm,
        account.digits,
        account.period,
    )
    .unwrap_or_else(|_| ("------".into(), 0));

    AccountWithCode {
        account: account.clone(),
        code,
        seconds_remaining,
    }
}

#[tauri::command]
pub fn account_list(
    workspace_id: String,
    state: State<AppState>,
) -> Result<Vec<AccountWithCode>, String> {
    let vault = state.vault.lock().map_err(|e| e.to_string())?;
    let mut accounts: Vec<_> = vault
        .accounts
        .iter()
        .filter(|a| a.workspace_id == workspace_id)
        .collect();
    accounts.sort_by_key(|a| a.sort_order);
    Ok(accounts.iter().map(|a| account_with_code(a)).collect())
}

/// Check if an account with matching issuer, account name (case-insensitive, trimmed),
/// and normalized Base32 secret (ignoring trailing `=` padding) already exists in `workspace_id`.
pub fn has_duplicate_account(
    vault: &Vault,
    workspace_id: &str,
    issuer: &str,
    account: &str,
    clean_secret: &str,
) -> bool {
    let target_issuer = issuer.trim();
    let target_account = account.trim();
    let target_secret = clean_secret.trim_end_matches('=');
    vault.accounts.iter().any(|a| {
        a.workspace_id == workspace_id
            && a.issuer.trim().eq_ignore_ascii_case(target_issuer)
            && a.account.trim().eq_ignore_ascii_case(target_account)
            && sanitize_secret(&a.secret).trim_end_matches('=') == target_secret
    })
}

/// Return the next `sort_order` value at the end of `workspace_id`.
pub fn next_account_sort_order(vault: &Vault, workspace_id: &str) -> i32 {
    vault
        .accounts
        .iter()
        .filter(|a| a.workspace_id == workspace_id)
        .map(|a| a.sort_order)
        .max()
        .unwrap_or(-1)
        + 1
}

/// Shared import loop for URI/QR imports: sanitizes the secret,
/// skips duplicates, assigns sort order, validates generation.
pub fn import_accounts(
    vault: &mut Vault,
    workspace_id: &str,
    inputs: Vec<AccountInput>,
) -> ImportResult {
    let mut imported = 0u32;
    let mut skipped = 0u32;

    for mut input in inputs {
        input.secret = sanitize_secret(&input.secret);

        if has_duplicate_account(
            vault,
            workspace_id,
            &input.issuer,
            &input.account,
            &input.secret,
        ) {
            skipped += 1;
            continue;
        }

        let sort_order = next_account_sort_order(vault, workspace_id);
        let mut account = input_to_account(input, workspace_id);
        account.sort_order = sort_order;
        match generate_code(
            &account.secret,
            &account.algorithm,
            account.digits,
            account.period,
        ) {
            Ok(_) => {
                vault.accounts.push(account);
                imported += 1;
            }
            Err(_) => skipped += 1,
        }
    }

    ImportResult { imported, skipped }
}

pub fn move_account_in_vault(
    vault: &mut Vault,
    id: &str,
    workspace_id: String,
) -> Result<Account, String> {
    if !vault.workspaces.iter().any(|w| w.id == workspace_id) {
        return Err("Target workspace not found".into());
    }
    if let Some(existing) = vault.accounts.iter().find(|a| a.id == id) {
        if existing.workspace_id == workspace_id {
            return Ok(existing.clone());
        }
    }
    let next_order = next_account_sort_order(vault, &workspace_id);
    let account = vault
        .accounts
        .iter_mut()
        .find(|a| a.id == id)
        .ok_or("Account not found")?;
    account.workspace_id = workspace_id;
    account.sort_order = next_order;
    account.updated_at = chrono::Utc::now().to_rfc3339();
    Ok(account.clone())
}

#[tauri::command]
pub fn account_create(
    workspace_id: String,
    mut input: AccountInput,
    state: State<AppState>,
) -> Result<Account, String> {
    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    if !vault.workspaces.iter().any(|w| w.id == workspace_id) {
        return Err("Target workspace not found".into());
    }
    input.secret = sanitize_secret(&input.secret);
    let max_order = vault
        .accounts
        .iter()
        .filter(|a| a.workspace_id == workspace_id)
        .map(|a| a.sort_order)
        .max()
        .unwrap_or(-1);
    let mut account = input_to_account(input, &workspace_id);
    account.sort_order = max_order + 1;
    // Validate secret can generate a code
    generate_code(
        &account.secret,
        &account.algorithm,
        account.digits,
        account.period,
    )?;
    vault.accounts.push(account.clone());
    storage::save_vault(&vault)?;
    Ok(account)
}

#[tauri::command]
pub fn account_update(
    id: String,
    patch: AccountPatch,
    state: State<AppState>,
) -> Result<Account, String> {
    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;

    // Validate the patched values BEFORE mutating: on Err the in-memory
    // vault must stay untouched
    let (secret, algorithm, digits, period) = {
        let account = vault
            .accounts
            .iter()
            .find(|a| a.id == id)
            .ok_or("Account not found")?;
        (
            patch
                .secret
                .as_deref()
                .map(sanitize_secret)
                .unwrap_or_else(|| account.secret.clone()),
            patch
                .algorithm
                .clone()
                .unwrap_or_else(|| account.algorithm.clone()),
            patch.digits.unwrap_or(account.digits),
            patch.period.unwrap_or(account.period),
        )
    };
    generate_code(&secret, &algorithm, digits, period)?;

    let account = vault
        .accounts
        .iter_mut()
        .find(|a| a.id == id)
        .ok_or("Account not found")?;
    if let Some(issuer) = patch.issuer {
        account.issuer = issuer;
    }
    if let Some(name) = patch.account {
        account.account = name;
    }
    account.secret = secret;
    account.algorithm = algorithm;
    account.digits = digits;
    account.period = period;
    account.updated_at = chrono::Utc::now().to_rfc3339();
    let result = account.clone();
    storage::save_vault(&vault)?;
    Ok(result)
}

#[tauri::command]
pub fn account_delete(id: String, state: State<AppState>) -> Result<(), String> {
    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    vault.accounts.retain(|a| a.id != id);
    storage::save_vault(&vault)?;
    Ok(())
}

#[tauri::command]
pub fn account_reorder(ids: Vec<String>, state: State<AppState>) -> Result<Vec<Account>, String> {
    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    for (i, id) in ids.iter().enumerate() {
        if let Some(a) = vault.accounts.iter_mut().find(|a| &a.id == id) {
            a.sort_order = i as i32;
        }
    }
    storage::save_vault(&vault)?;
    Ok(vault.accounts.clone())
}

#[tauri::command]
pub fn account_import_uri(
    workspace_id: String,
    uri: String,
    state: State<AppState>,
) -> Result<ImportResult, String> {
    let uri = uri.trim();
    let inputs = if uri.starts_with("otpauth-migration://") {
        crate::import::migration::parse_migration_uri(uri)?
    } else {
        vec![parse_otpauth_uri(uri)?]
    };

    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    if !vault.workspaces.iter().any(|w| w.id == workspace_id) {
        return Err("Target workspace not found".into());
    }
    let result = import_accounts(&mut vault, &workspace_id, inputs);
    if result.imported > 0 {
        storage::save_vault(&vault)?;
    }
    Ok(result)
}

#[tauri::command]
pub fn account_import_qr(
    workspace_id: String,
    path: String,
    state: State<AppState>,
) -> Result<ImportResult, String> {
    let inputs = decode_qr_image(&PathBuf::from(&path))?;
    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    if !vault.workspaces.iter().any(|w| w.id == workspace_id) {
        return Err("Target workspace not found".into());
    }
    let result = import_accounts(&mut vault, &workspace_id, inputs);
    if result.imported > 0 {
        storage::save_vault(&vault)?;
    }
    Ok(result)
}

#[tauri::command]
pub fn account_import_qr_bytes(
    workspace_id: String,
    bytes: Vec<u8>,
    state: State<AppState>,
) -> Result<ImportResult, String> {
    let inputs = decode_qr_bytes(&bytes)?;
    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    if !vault.workspaces.iter().any(|w| w.id == workspace_id) {
        return Err("Target workspace not found".into());
    }
    let result = import_accounts(&mut vault, &workspace_id, inputs);
    if result.imported > 0 {
        storage::save_vault(&vault)?;
    }
    Ok(result)
}

#[tauri::command]
pub fn account_export_share(id: String, state: State<AppState>) -> Result<AccountShare, String> {
    let vault = state.vault.lock().map_err(|e| e.to_string())?;
    let account = vault
        .accounts
        .iter()
        .find(|a| a.id == id)
        .ok_or("Account not found")?;
    let uri = build_otpauth_uri(account)?;
    let (qr_size, qr_modules) = match QrCode::encode_bytes(uri.as_bytes()) {
        Ok(qr) => (qr.size, qr.modules),
        Err(_) => (0, Vec::new()),
    };
    Ok(AccountShare {
        uri,
        qr_size,
        qr_modules,
    })
}

#[tauri::command]
pub fn account_move(
    id: String,
    workspace_id: String,
    state: State<AppState>,
) -> Result<Account, String> {
    let mut vault = state.vault.lock().map_err(|e| e.to_string())?;
    let previous = vault
        .accounts
        .iter()
        .find(|a| a.id == id)
        .map(|a| a.workspace_id.clone());
    let moved = move_account_in_vault(&mut vault, &id, workspace_id)?;
    if previous.as_deref() != Some(moved.workspace_id.as_str()) {
        storage::save_vault(&vault)?;
    }
    Ok(moved)
}

#[cfg(test)]
mod tests {
    use super::{import_accounts, move_account_in_vault};
    use crate::vault::types::{AccountInput, Vault, Workspace};

    fn make_input(issuer: &str, account: &str, secret: &str) -> AccountInput {
        AccountInput {
            issuer: issuer.into(),
            account: account.into(),
            secret: secret.into(),
            algorithm: "SHA1".into(),
            digits: 6,
            period: 30,
        }
    }

    #[test]
    fn import_accounts_skips_case_insensitive_duplicates_and_invalid_secrets() {
        let mut vault = Vault::default();
        let ws_id = vault.workspaces[0].id.clone();

        let first = import_accounts(
            &mut vault,
            &ws_id,
            vec![make_input(
                "GitHub",
                "alice@example.com",
                "jbsw y3dp ehpk 3pxp",
            )],
        );
        assert_eq!(first.imported, 1);
        assert_eq!(first.skipped, 0);

        let second = import_accounts(
            &mut vault,
            &ws_id,
            vec![
                make_input(" github ", "ALICE@EXAMPLE.COM", "JBSWY3DP===="),
                make_input("Bad", "bad", "not-base32!"),
            ],
        );
        assert_eq!(second.imported, 0);
        assert_eq!(second.skipped, 2);
        assert_eq!(vault.accounts.len(), 1);
    }

    #[test]
    fn move_account_appends_to_destination_workspace_order() {
        let mut vault = Vault::default();
        let ws1 = vault.workspaces[0].id.clone();
        vault.workspaces.push(Workspace {
            id: "ws2".into(),
            name: "Work".into(),
            sort_order: 1,
            created_at: String::new(),
            updated_at: String::new(),
            account_count: 0,
        });

        import_accounts(
            &mut vault,
            &ws1,
            vec![make_input("GitHub", "a", "JBSWY3DPEHPK3PXP")],
        );
        import_accounts(
            &mut vault,
            "ws2",
            vec![make_input("AWS", "b", "GEZDGNBVGY3TQOJQ")],
        );

        let id_to_move = vault.accounts[0].id.clone();
        let moved = move_account_in_vault(&mut vault, &id_to_move, "ws2".into()).unwrap();
        assert_eq!(moved.workspace_id, "ws2");
        assert_eq!(moved.sort_order, 1);
    }
}
