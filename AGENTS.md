# Build & Test Commands

Use Bun 1.5.0, pinned in `package.json` under `packageManager`.

- `bun install` — install dependencies
- `bun run types:check` — TypeScript typecheck (`tsc -b`)
- `bun run lint` — Biome lint check
- `bun run lint:fix` — Biome auto-fix unsafe lint/format errors
- `bun test` — run frontend test suite (Bun test runner)
- `bun run build` — frontend production build (`tsc -b && vite build`)
- `cargo check --locked` — Rust typecheck (run inside `src-tauri/`)
- `cargo fmt --check` — Rust format check, rustfmt default style (run inside `src-tauri/`)
- `cargo clippy --locked --all-targets -- -D warnings` — Rust strict linter check (run inside `src-tauri/`)
- `cargo test --locked` — run Rust test suite (unit tests in `src-tauri/`)
- `bun tauri dev` — launch full development desktop environment
- `bun tauri build` — full production package build

# Architecture & Tech Stack

- **Product**: LightAuth — lightweight offline desktop TOTP authenticator (PRD: `LightAuth-PRD.md`).
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 + `@kumix/ui` + `use-intl` + Lucide icons.
- **Theme, ErrorBoundary & i18n**:
  - `applyInitialTheme(STORAGE_KEY)` (`src/hooks/use-theme.ts`) runs synchronously in `src/main.tsx` before React mounts to prevent white-flash in dark mode.
  - `ErrorBoundary` (`src/components/providers/error-boundary.tsx`) wraps `<App />` inside `I18nProvider` so unexpected UI crashes show a localized recovery screen with reload.
  - `use-intl` via `I18nProvider` (`src/components/providers/i18n.tsx`) with catalogs in `messages/en.json` and `messages/id.json`. Active `locale` (`"en" | "id"`) is auto-detected from `navigator.language` on first launch, persisted in `settings`, and keeps `<html lang>` in sync.
  - Keep locale parity and valid keys: every key and ICU placeholder added to `messages/en.json` must exist in `messages/id.json` (enforced by `src/lib/locale-parity.test.ts`), and literal `useTranslations` keys used in `src/` must exist in `messages/en.json` (`src/lib/i18n-usage.test.ts`). No hardcoded user-facing strings in components.
- **Backend**: Tauri 2 (Rust) + `totp-rs` (code generation) + `rqrr` & `quircs` & `image` (QR decoding) + `data-encoding` (Base32/Base64).
- **Windows cache** (`src-tauri/src/cache.rs`): `cache_size` estimates the default WebView2 disk cache. Hide the Settings action when the estimate is unavailable. After confirmation, `clear_cache` verifies the active profile and requests only `COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE`. Never accept paths or deletion flags from the frontend, delete profile files directly, or clear all browsing data.
- **Auto-update**: `@tauri-apps/plugin-updater`. Logic lives in the store (`checkForUpdates` / `downloadUpdate` / `installUpdate`); `App.tsx` triggers a silent check + background `downloadUpdate()` on launch when `supports_in_app_updates` returns true (disabled in debug, non-AppImage Linux, `.portable` marker, or `-portable.exe` Windows builds). Flow: `check()` → `download()` (progress in `updateProgress`) → `updatePendingRestart = true` → `install()` → `relaunch()` ONLY on explicit user click on **Restart to update** (Header or Settings `UpdateCheckerRow`). Never use `downloadAndInstall()`: on Windows it launches NSIS and exits the process immediately. Artifacts signed in CI (`release.yml`), `createUpdaterArtifacts: true`, macOS bundles `dmg,app`.
- **Window chrome**: Custom frameless `TitleBar` (`src/components/layout/title-bar.tsx`) with Windows 11 Snap Layouts hit-test overlay (`src-tauri/src/snap_layout.rs`, `src-tauri/tauri.windows.conf.json`), keeping native OS decorations on macOS/Linux.
- **UI kit**: prefer `@kumix/ui/motion` for animated controls where used (`MorphSelect`, `DropdownMenu`, `Tooltip` + root `TooltipProvider`); they are not drop-in replacements for the `ui/` primitives (e.g. menu items use `onSelect`, triggers take a single child element).
- **State**: Zustand store at `src/stores/app-store.ts` persisted under `STORAGE_KEY = "lightauth-store"` (`activeWorkspaceId`, `lastNotifiedVersion`, `settings`). Validated deep `merge` for `settings` so newly added keys keep defaults and unknown persisted values (`theme`/`locale`) safely fall back. `resetSettings()` restores `DEFAULT_SETTINGS` and window geometry.
- **Window state**: `src-tauri/src/window_state.rs` persists size/position/maximized atomically (unique sibling `.tmp` file → rename) under the app config dir (`%APPDATA%/lightauth/window-state.json` on Windows, `~/.config/lightauth/window-state.json` on Linux, `~/Library/Application Support/lightauth/window-state.json` on macOS) with 1s throttle, `monitor.work_area()` bounds clamping on restore, fullscreen clearing, and `reset_window_state`.
- **Vault storage**: Plain JSON at `%APPDATA%/lightauth/vault.json` on Windows, `$XDG_DATA_HOME/lightauth/vault.json` (`~/.local/share/lightauth/vault.json`) on Linux, or `~/Library/Application Support/lightauth/vault.json` on macOS.
  - Storage writes are atomic: create a unique sibling `.tmp` file (`0600` on Unix), sync, then rename to `vault.json`. Never publish changes to memory before saving or replace an unreadable vault.
  - Only initialize a missing vault. On load failure, keep the original file and block vault operations. Use `AppState::commit` for mutations and `AppState::write_export` for both backup formats so neither can replace the active vault.
  - Zero encryption, zero master password.
- **Account list UI**: `SwipeableList` from `@kumix/ui/motion/swipeable-list` with long-press (500ms) reorder mode powered by `framer-motion` `Reorder`.
- **Dialogs & Toasts**:
  - Always use `@kumix/ui/custom/toast` (`toastSuccess`, `toastError`, `ToastContainer`). Never introduce `sonner`.
  - Always use `@kumix/ui/custom/confirm-dialog` (`ConfirmDialog`) for destructive actions. Do not use native OS `ask()` dialogs.
- **Single instance**: `tauri-plugin-single-instance` in `lib.rs` — second launch focuses the existing window.

# Import & Export Capabilities

- **Google Authenticator Migration**:
  - Decodes `otpauth-migration://offline?data=...` format via manual protobuf decoder in `src-tauri/src/import/migration.rs`.
  - Zero external protobuf crate; relies on `data-encoding` crate.
  - Supports both QR image import and URI string pasting in Import dialog.
- **QR Image Decoding & Export**:
  - Sequential fallback chain in `src-tauri/src/import/qr.rs`: (1) raw grayscale -> (2) 2× nearest-neighbor upscale -> (3) 3× Lanczos upscale (all `rqrr`) -> (4) `quircs` on raw + 2× (per-grid perspective correction), supporting both file paths (`account_import_qr`), drag-and-drop, and clipboard image paste (`account_import_qr_bytes`).
  - Handles low-quality and perspective-distorted phone photos and screenshots.
  - Individual account sharing (`account_export_share`) uses `totp-rs` `to_url()` via `build_otpauth_uri` (preserves empty account names and names containing colons) and the zero-dependency QR encoder in `src-tauri/src/totp/qr.rs` (verified by `rqrr` + `quircs` round-trip unit tests).
- **Backup & Restore**:
  - `SettingsDialog` → Backup offers full vault and per-workspace JSON export/import. Full vault imports preserve empty workspaces.
  - Duplicate detection rule: skips import if account in target workspace has matching issuer, account name (case-insensitive, trimmed), and Base32 secret (whitespace-stripped, uppercase, padding-normalized).

# Key Project Rules

- **Version bumps**: Always bump ALL THREE manifests together: `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` (enforced by `src/lib/version-sync.test.ts`). Tauri reads the version string from `tauri.conf.json`. Refresh the root package version in `src-tauri/Cargo.lock` and update `CHANGELOG.md` and the PRD status/history.
- **Git tags**: The user pushes git tags manually. Never create or push git tags from assistant tools.
- **Offline only**: Strictly zero outgoing/incoming network requests except the built-in Tauri updater checks and signed update downloads.
- **Zero runtime bloat**: Never add external dependencies if stdlib or existing crates/packages can handle it.
- **Secret exposure**: Never include Base32 secrets in `account_list` or mutation responses. Request `account_secret` only for explicit reveal in the edit form. Keep secrets out of persisted frontend state. Sharing and backups intentionally include secrets.
- **Secret sanitization**: Base32 secrets must always have all whitespace stripped (`\s+`) and converted to uppercase at both UI input and Rust TOTP generation boundaries.
- **Clipboard auto-clear**: Reject invalid codes before copying. Use `copyText` for codes and sharing URIs. Each successful copy cancels the previous timer, even when auto-clear is off. Only clear matching clipboard text (default 30s, 15s, 60s, or disabled).
