mod cache;
pub mod commands;
pub mod import;
mod snap_layout;
pub mod state;
pub mod totp;
pub mod vault;
pub mod window_state;

use tauri::Manager;

use state::AppState;
use std::sync::atomic::{AtomicBool, Ordering};
use vault::storage::vault_path;

use commands::account_commands::*;
use commands::vault_commands::*;
use commands::workspace_commands::*;

#[cfg(any(windows, test))]
fn is_portable_windows_exe(exe: &std::path::Path, pkg_name: &str) -> bool {
    let has_marker = exe
        .parent()
        .map(|dir| dir.join(format!("{pkg_name}.portable")))
        .is_some_and(|marker| marker.is_file());
    let has_portable_suffix = exe
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.to_ascii_lowercase().ends_with("-portable.exe"));
    has_marker || has_portable_suffix
}

/// Returns whether this build supports in-app updates (disabled in debug, non-AppImage Linux, or `.portable` / `-portable.exe` Windows builds).
#[tauri::command]
fn supports_in_app_updates() -> bool {
    if cfg!(debug_assertions) {
        return false;
    }
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("APPIMAGE").is_none() {
            return false;
        }
    }
    #[cfg(windows)]
    {
        if std::env::current_exe()
            .ok()
            .is_some_and(|exe| is_portable_windows_exe(&exe, env!("CARGO_PKG_NAME")))
        {
            return false;
        }
    }
    true
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Single instance: a second launch focuses the running window
        // instead of spawning a duplicate.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                window_state::focus_window(&window);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(snap_layout::SnapLayoutState::default())
        .manage(window_state::WindowStateManager::default())
        .setup(|app| {
            app.manage(AppState::open(vault_path()));
            if let Some(window) = app.get_webview_window("main") {
                window_state::restore_window_state(&window);

                let win_clone = window.clone();
                window.on_window_event(move |event| match event {
                    tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_) => {
                        window_state::update_window_geometry(&win_clone, false);
                    }
                    tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed => {
                        window_state::update_window_geometry(&win_clone, true);
                    }
                    _ => {}
                });
            }

            Ok(())
        })
        .on_page_load(|webview, payload| {
            static INITIAL_FOCUS: AtomicBool = AtomicBool::new(false);
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
                && !INITIAL_FOCUS.swap(true, Ordering::SeqCst)
            {
                if let Some(window) = webview.app_handle().get_webview_window(webview.label()) {
                    window_state::focus_window(&window);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            // Vault
            vault_export,
            vault_import,
            // Workspaces
            workspace_list,
            workspace_create,
            workspace_update,
            workspace_delete,
            workspace_export,
            workspace_import,
            // Accounts
            account_list,
            account_secret,
            account_create,
            account_update,
            account_delete,
            account_reorder,
            account_import_uri,
            account_import_qr,
            account_import_qr_bytes,
            account_export_share,
            account_move,
            // Window
            supports_in_app_updates,
            snap_layout::set_maximize_button_rect,
            cache::cache_size,
            cache::clear_cache,
            window_state::reset_window_state,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Tauri application")
        .run(|app, event| match event {
            tauri::RunEvent::Ready => {
                if let Some(window) = app.get_webview_window("main") {
                    window_state::focus_window(&window);
                }
            }
            tauri::RunEvent::Exit => {
                if let Some(window) = app.get_webview_window("main") {
                    window_state::update_window_geometry(&window, true);
                }
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::is_portable_windows_exe;
    use std::path::Path;

    #[test]
    fn portable_windows_suffix_is_detected() {
        assert!(is_portable_windows_exe(
            Path::new(r"C:\Apps\LightAuth-0.2.3-windows-x64-portable.exe"),
            env!("CARGO_PKG_NAME")
        ));
        assert!(is_portable_windows_exe(
            Path::new(r"C:\Apps\LightAuth-0.2.3-windows-x64-PORTABLE.EXE"),
            env!("CARGO_PKG_NAME")
        ));
        assert!(!is_portable_windows_exe(
            Path::new(r"C:\Program Files\LightAuth\lightauth.exe"),
            env!("CARGO_PKG_NAME")
        ));

        let temp_dir =
            std::env::temp_dir().join(format!("lightauth-portable-test-{}", std::process::id()));
        std::fs::create_dir_all(&temp_dir).unwrap();
        let marker = temp_dir.join(format!("{}.portable", env!("CARGO_PKG_NAME")));
        std::fs::write(&marker, b"").unwrap();
        assert!(is_portable_windows_exe(
            &temp_dir.join("LightAuth.exe"),
            env!("CARGO_PKG_NAME")
        ));
        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
