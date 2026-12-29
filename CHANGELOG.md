# Changelog

All notable changes to LightAuth will be documented in this file.

## [0.2.7] - 2026-12-30

### Fixed

- Fixed a validation error that blocked copying valid OTP codes and showed “No valid code to copy. Check the account settings.”

### Changed

- Updated `@kumix/ui` from 0.11.0 to 0.12.0 and refreshed frontend and Rust dependencies.

## [0.2.6] - 2026-12-28

### Added

- Windows Settings now shows the estimated WebView2 disk cache size and offers **Clear cache** below the update button. Clearing requires confirmation and preserves cookies, local storage, and sign-in data.

### Changed

- Account lists and edit responses no longer include Base32 secrets. The edit form requests the secret only when you choose to show it.
- Raised the minimum Bun version to 1.5.0. CI and release builds use the version in `package.json`.
- Updated frontend dependencies, including `@kumix/ui` 0.11.0 and Geist 6.0.1, and refreshed Rust dependencies.

### Fixed

- Vault and workspace exports can no longer overwrite the active vault.
- Invalid codes no longer copy placeholder text. Copying with auto-clear disabled cancels the previous clipboard timer.
- LightAuth leaves unreadable or invalid vaults in place and blocks vault operations until you restart. Only a missing vault triggers first-run setup.
- Failed saves no longer change accounts or workspaces in memory. On Unix, temporary files are private from creation.
- Updater tests now exercise the packaged app behavior under Bun 1.5.0.

## [0.2.5] - 2026-12-13

### Fixed

- Full-vault import now always saves: a backup containing only empty workspaces imported zero accounts and was never persisted, so those workspaces vanished on the next launch.
- An unreadable `vault.json` at launch is now preserved as `<timestamp>.json.bak` (same as a corrupt file) after a 10×100ms retry window instead of being silently replaced by an empty vault on the next save.
- `storage::write_atomic` calls `sync_all()` before the rename so a power cut cannot leave a zero-length vault on NTFS.
- Edit-account dialog now exposes algorithm / digits / period (`AccountPatch` already supported them) and validates period on every save; the delete-workspace confirm no longer borrows the reset-dialog cancel key.

### Changed

- Trimmed dependency features: `image` builds only `png`/`jpeg`/`webp`/`bmp` decoders (drops `rav1e`, `ravif`, `exr`, `tiff`, `gif`, `qoi`; 590 → 536 crates in `Cargo.lock`), `totp-rs` without `gen_secret`, `chrono` without `serde`.
- `window_state.rs` reuses `storage::write_atomic` instead of its own temp-file rename.
- `account_import_uri` / `account_import_qr` / `account_import_qr_bytes` share one `import_into_workspace` helper; `import_workspace_accounts` delegates to `import_accounts`; `account_create` uses `next_account_sort_order`.
- Clipboard copy + auto-clear moved to `src/lib/clipboard.ts` (`copyText`) and the modal check to `src/lib/modal.ts` (`hasBlockingModal`), removing duplicated logic from `AccountList`, `ShareAccountDialog`, `App`, and `useKeyboardShortcuts`. The auto-clear timer now survives list unmounts.
- Launch update check skips the redundant `supports_in_app_updates` round-trip (`checkForUpdates` already performs it).
- Updater store: single-flight `checkForUpdates` (`checking` promise); `downloadUpdate` reuses its result instead of re-checking.
- CI: `setup-bun` no longer overrides the version pinned in `packageManager`; `CODEOWNERS` and `capabilities/default.json` wording/order cleanup.

### Added

- Rust test `vault_import_adds_empty_workspaces_from_backup` covering the workspace-only backup case.

## [0.2.4] - 2026-12-08

### Changed

- Renamed `SettingsModal` (`src/components/settings/settings-modal.tsx`) to `SettingsDialog` (`src/components/settings/settings-dialog.tsx`) and aligned width (`w-140`), `w-52` selects, and truncated header/update status text with `lightread` and `tauri-template`.
- Aligned `AccountForm`, `ImportUriDialog`, `ShareAccountDialog`, `TitleBar`'s New Workspace dialog, the import progress dialog in `src/App.tsx`, and `AboutDialog` with unified studio dialog chrome (`border-border`, `rounded-xl`, bordered header, `bg-muted/20` footer).
- Updated `@kumix/ui` (`0.9.0`), `@fontsource-variable/geist` (`5.3.1`), `lucide-react` (`1.88.0`), `use-intl` (`4.15.2`), and transitive Rust lock dependencies.

## [0.2.3] - 2026-12-05

### Fixed

- Restore visibility and raise window focus on launch (`RunEvent::Ready` + initial `PageLoadEvent::Finished`) and single-instance activation via `window_state::focus_window` so Windows auto-update restarts always open in front of other windows.
- Skip overwriting persisted window geometry while fullscreen in `window_state.rs`, align `TitleBar` update menu status priority and workspace truncation at `480px` width (`min-w-0 shrink`) without clipping window controls, remove `maxWidth: 560` so Windows maximize/Snap Layouts work cleanly, disable/spin the Settings Restart button during `installUpdate()`, wrap native file dialogs in `src/lib/tauri.ts`, move `<SettingsModal />` / `<ToastContainer />` to root `<TooltipProvider>`, and guard `formatBytes` against non-finite/negative inputs.
- Accept valid unpadded Base32 secrets, reject empty secrets and unsupported TOTP algorithms (`MD5`/unknown), tighten `parse_otpauth_uri` validation and whitespace trimming, trim migration URIs cleanly, preserve empty workspaces and enforce case-insensitive (padding-normalized) workspace-scoped duplicate checks across URI/workspace/vault imports, retry transient `vault.json` reads before fallback, write exports atomically (`0600` on Unix), reject blank workspace names, fall back gracefully on QR > 287 bytes in `ShareAccountDialog`, and fix React edit/reorder/`Escape`/paste/drop/polling/clipboard error states (`AccountForm`, `ImportUriDialog`, `SettingsModal`, `AccountList`, `CountdownRing`, `SearchBar`, `useTotp`, `app-store.ts`, `commands.ts`).

### Added

- Port full `tauri-template` v0.1.5 updater invariant tests into `src/stores/app-store.test.ts` and add Rust unit tests covering TOTP secret/algorithm/URI validation and vault/workspace/account import-move-delete logic.

## [0.2.2] - 2026-12-04

### Added

- **Frameless title bar & Windows 11 Snap Layouts**: added `TitleBar` (`src/components/layout/title-bar.tsx`) with workspace switcher, draggable caption region, theme switcher, utility menu (`App settings`, `Check updates`, `About app`), and native-style window controls on Windows (`src-tauri/tauri.windows.conf.json` + `src-tauri/src/snap_layout.rs`), while preserving native OS frames on macOS/Linux.
- **About dialog**: added `AboutDialog` (`src/components/settings/about-dialog.tsx`) showing version and release date from `CHANGELOG.md` via `__APP_VERSION_DATE__`.
- **In-app updater safety & post-update notification**: added `supports_in_app_updates` command gating `.portable` marker and `-portable.exe` Windows builds, non-AppImage Linux builds, and dev builds; added 15s update check timeout and one-time post-update toast (`Updater.updated`).
- **Account QR / URI export & management**: added `ShareAccountDialog` powered by zero-dependency pure-Rust QR generation (`src-tauri/src/totp/qr.rs` + `account_export_share`) to scan or copy `otpauth://` URIs per account, wired workspace reassignment in `AccountForm`, added an accessible card action menu (`Copy`, `Show QR / URI`, `Edit`, `Reorder`, `Delete`) alongside swipe/hold gestures, masked secret inputs with reveal toggles, and added collapsible Advanced TOTP options (`SHA1`/`SHA256`/`SHA512`, `6`/`8` digits, period).
- **Clipboard paste & drag-and-drop QR import**: added `account_import_qr_bytes` plus window `paste` image handling and Tauri drag-and-drop overlay for `.png`/`.jpg`/`.bmp`/`.webp` QR images.
- **Production browser hardening**: suppressed WebView context menu (`Reload`/`Save As`/`Inspect`, preserving inputs and selected text) and browser reload/save/print/devtools/find shortcuts (`F3`, `F5`, `F12`, `Ctrl+R/S/P/U/G`, `Ctrl+Shift+I/J`, plus modal `Ctrl+F`) in packaged desktop builds.

### Fixed

- **Updater menu progress state**: prioritized active `checking` and `updateProgress` spinner/labels over the `Download v...` state in `TitleBar`.
- **Centered content width in maximized mode**: constrained `SearchBar`, `AccountList`, reorder controls, and the bottom Add Account bar to `max-w-120` (`480px`) so the content stays compact and centered even when the window is maximized full-width.
- **Modal backdrop & reset behavior**: offset modal overlays below the `h-10` title bar so window controls remain accessible, closed `SettingsModal` on settings reset, and guarded `MorphSelect` handlers against null clears.
- **Window state durability & clamping**: made `window-state.json` writes atomic (`json.tmp` → rename), cleared fullscreen before `unmaximize()` in `reset_window_state`, and extracted/tested `monitor.work_area()` bounds clamping.
- **Account list interactions & accessibility**: removed the nested button inside account cards, prevented `Space` scroll on card activation, tracked/cleared copy feedback timers cleanly, surfaced reorder/delete errors via `toastError`, added `Esc` clear in `SearchBar`, and linked the `ImportUriDialog` label via `htmlFor`.
- **Vault & import integrity**: prevented `account.id` collisions and rebased `sort_order` in `vault_import`, updated `account_move` to append moved accounts at the destination workspace's `max_order + 1`, validated target workspaces and normalized secrets across account commands, sorted `workspace_export` by `sort_order`, tried all `rqrr` grids when decoding QR images, and bounds-checked fixed-width protobuf wire skips in `migration.rs`.
- **Capabilities & docs**: removed redundant `core:window:allow-is-maximized` permission and aligned `README.md`, `AGENTS.md`, and `LightAuth-PRD.md` with Base UI, Windows portable artifacts, `480×720` minimum bounds, and platform vault/config paths.

## [0.2.1] - 2026-12-02

### Changed

- **Template & CI alignment**: added `.gitattributes` (enforcing LF line endings on Windows checkout), anchored `/logs/` and `/dist/` in `.gitignore`, ran `.github/workflows/lint.yml` on `ubuntu-24.04`, enabled `cargo fmt --check`, `cargo check --locked`, `cargo clippy --locked --all-targets -- -D warnings`, and `cargo test --locked` in `.github/actions/checks/action.yml`, and updated `AGENTS.md`, `CONTRIBUTING.md`, `README.md`, and `.github/PULL_REQUEST_TEMPLATE.md`.
- **Dependencies, assets & build**: updated `@kumix/ui` (`^0.8.1`), `lucide-react` (`^1.86.0`), `@vitejs/plugin-react` (`^6.3.1`), `vite` (`^8.4.1`), updated the app logo assets, and split `motion` chunks cleanly in `vite.config.ts`.
- **Dynamic window reset size**: updated `window_state::reset_window_state` to read default dimensions from `tauri.conf.json` (`app.windows[0]`).

### Added

- **i18n literal key verification**: added `src/lib/i18n-usage.test.ts` validating literal `useTranslations` keys against `messages/en.json`, plus `App.commandFailed` localization (`messages/en.json`, `messages/id.json`).

### Fixed

- **Release workflow race condition**: updated `.github/workflows/release.yml` with `create-release` and `publish-release` jobs around `publish-tauri` (`releaseId` + direct GitHub Release Assets API upload for Windows portable `.exe`) so parallel matrix jobs never collide on release creation.
- **Hardened store hydration, resets & browser-dev guards**: guarded `persist.merge` against corrupt non-object entries and stale ephemeral top-level flags (covered in `src/stores/app-store.test.ts`), propagated `resetSettings` errors in `SettingsModal` (`toastError`), and guarded Tauri IPC calls (`loadWorkspaces`, `useTotp`) outside Tauri.

## [0.2.0] - 2026-12-01

### Changed

- **beUI Motion controls**: Settings now uses `@kumix/ui/motion` `Switch` and `MorphSelect` (theme, clipboard auto-clear); workspace switcher and Add Account menus use `motion/dropdown-menu`.
- **Tooltips**: icon-only buttons (Settings, clear search, rename/delete workspace) show `motion/tooltip` labels and carry `aria-label`s.
- **Auto-update**: download and install are now separate steps (Windows-safe: `downloadAndInstall()` launched NSIS and exited before anything could be guarded), one in-flight guard shared by the background check and the Settings row, no duplicate release checks, live download progress in Settings. Updates download silently in the background and install only when you click **Restart to update** (Header or Settings) — the auto-update toggle is gone because the check is free and the restart is always yours.
- **Localization**: English and Indonesian interfaces (`use-intl`, `messages/en.json` / `messages/id.json`) selectable in Settings, auto-detected from the OS language on first launch; locale parity enforced by `src/lib/locale-parity.test.ts`.
- **Crash recovery**: root `ErrorBoundary` shows a localized recovery screen with a reload button instead of a blank window.
- **Dark-mode flash fixed**: theme is applied before React mounts (`applyInitialTheme`).
- **Window state**: size, position and maximized state persist across launches (`window-state.json`); "Reset to defaults" in Settings now also resets window geometry and asks for confirmation.
- **Settings dialog**: grouped rows with icons, sticky header/footer (Reset + Close always reachable), live update status line with proper idle / up-to-date / error states, account counts per workspace.
- Keyboard shortcuts now ignore CapsLock/layout differences and no longer fire while a dialog is open (typing `Ctrl+N` inside a form no longer opens another dialog).
- All three manifests' version sync enforced by `src/lib/version-sync.test.ts`; `removeUnusedCommands` strips unused Tauri commands from the binary.
- **Window layout**: `html`, `body`, `#root` fill the window with `overflow: hidden` and `overscroll-behavior: none` (plus scroll containers) so touchpad scrolling no longer rubber-bands the app shell.

## [0.1.7] - 2026-11-26

### Features

- Single instance — relaunching LightAuth focuses the running window instead of opening a duplicate.
- Auto-update — silent check on launch with background download & install, toggleable in Settings; manual check and install remain available.
- Auto-update now also ships macOS updater artifacts (`.app.tar.gz`).
- Phone-photo QR decoding via `quircs` fallback with perspective correction — angled or blurry photos that `rqrr` cannot read now import.
- Import URI and account form dialogs are scrollable on small windows.

### Fixes & Improvements

- Accept 80-bit (10-byte) TOTP seeds — GitHub, PayPal, OVH and other services with short secrets no longer fail with `SecretTooSmall`.
- Parse percent-encoded `Issuer%3Aaccount` labels (Google Authenticator, Aegis, 2FAS exports) — issuer no longer glued to the account name.
- Fix crash on malformed or truncated Google Authenticator migration payloads (bounds-checked protobuf decoding).
- Fix a corrupt vault silently resetting to an empty vault — the corrupt file is preserved as `vault.json.bak`.
- Skip MD5 migration entries instead of generating wrong codes; reject `digits` outside 6–8.
- Validate secrets on full vault import and account edits; case-insensitive duplicate detection on every import path.
- Pause TOTP polling while the window is hidden.
- Error toasts for export and workspace create/update failures instead of silent failures.
- Remove system tray, close-to-tray and start-minimized settings — closing the window now quits LightAuth.
- Remove unused commands, window permissions, and the unused log/opener plugins; deduplicate import logic between URI and QR paths.

## [0.1.6] - 2026-09-25

### Features

- Support text paste of Google Authenticator migration URIs (`otpauth-migration://offline?data=...`) in URI import dialog.
- Frontend test suite with `bun test` covering secret sanitization, TOTP code formatting, and store actions.
- Backend test suite with `cargo test` covering RFC 6238 TOTP generation, URI parsing, and protobuf migration decoding.
- CI integration: automated test runs for both frontend and backend on PR and push.

### Fixes & Improvements

- Prevent accidental drag-and-drop reorder mode trigger when clicking, dragging, or scrolling with the scrollbar.
- Atomic vault storage: write to `.tmp` and atomic rename to eliminate risk of vault corruption or 0-byte files on crash.
- Full whitespace stripping on secrets at both Rust boundary and client form inputs (supports grouped Base32 strings like `JBSW Y3DP`).
- Refactored QR decoding fallback chain to eliminate closure heap allocations and satisfy Clippy strict checks.
- Unified `account_import_uri` return signature to return structured `ImportResult` (imported/skipped counts).

## [0.1.5] - 2026-09-22

### Features

- Google Authenticator migration QR import — decode `otpauth-migration://` protobuf format with batch multi-account import.
- QR decode fallback chain — auto-retry with 2× and 3× upscale for low-quality phone photos.
- Import progress dialog — loading spinner shown while decoding QR and importing accounts.

### Fixes & Improvements

- Copy button no longer triggers duplicate click events.
- Secret field shows read-only label during account editing.
- Error toast on complete URI batch import failure.
- QR import returns detailed count (imported/skipped) instead of single account.

## [0.1.4] - 2026-09-21

### Features

- Per-workspace export and import — backup or restore accounts for the active workspace as clean JSON without workspace metadata.
- Integrated `@kumix/ui` `ConfirmDialog` for delete actions (replaces native OS dialogs).

### Fixes & Improvements

- Stop click event propagation on TOTP code button to prevent duplicate copy triggers.
- Clearer visual indicator for read-only secret field during account editing.
- Error toast notification when batch URI import fails completely.
- Removed unused `dialog:allow-ask` capability.

## [0.1.3] - 2026-09-21

### Fixes

- Add `createUpdaterArtifacts: true` to bundle config — enables `.sig` files and `latest.json` generation for auto-updater.

## [0.1.2] - 2026-09-21

### Fixes

- Hide console window on Windows release build.
- QR import now validates secret before saving.
- `save_vault` propagates write errors instead of silently ignoring.
- Guard against `period=0` division by zero in TOTP generator.
- Typed `ImportResult` struct replaces untyped `serde_json::Value`.
- Native Tauri confirm dialogs replace ugly browser `confirm()`.
- Long-press reorder cancels on pointer movement (prevents accidental trigger during scroll).
- Removed dead `totpGenerate` / `totpGenerateAll` commands.
- Merged duplicate `loadAccounts` / `refreshCodes` store actions.
- Version sync across all manifests (`package.json`, `tauri.conf.json`, `Cargo.toml`).

## [0.1.0] - 2026-09-21

Initial release.

### Core

- Offline-first desktop TOTP authenticator (Tauri 2 + React + TypeScript).
- Windows first; macOS & Linux builds shipped via GitHub Releases (NSIS installer + portable exe, DMG, AppImage + deb).

### Features

- RFC 6238 compliant TOTP generation (SHA1, SHA256, SHA512; 6/8 digits; configurable period) via Rust `totp-rs`.
- Import accounts via `otpauth://` URI or QR code image scanning.
- Multiple workspaces for organizing 2FA accounts with live account counters in the switcher.
- One-click copy with visual feedback (emerald check icon + "Copied" text, 1.5s).
- Clipboard auto-clear after configurable timer (15s, 30s, 60s, or off).
- System tray support: minimize to tray on close, left-click toggle, right-click menu (Show/Quit).
- Long-press (500ms) drag-and-drop reorder via framer-motion Reorder.
- Swipe gestures: left to copy, right to edit/delete.
- Theme support: System, Light, Dark.
- Timestamped JSON vault backup & restore.
- Keyboard shortcuts: Ctrl+N (add), Ctrl+I (import URI), Ctrl+F/K (search), Ctrl+, (settings), Ctrl+1-9 (workspace switch).
- Secret key auto-sanitization: strips whitespace, forces uppercase on manual input.
- Auto-updater with signing key verification.
