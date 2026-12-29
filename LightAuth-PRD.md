# LightAuth — Product Requirements Document (PRD)

**Product:** LightAuth\
**Tagline:** A lightweight desktop authenticator for secure two-factor authentication.\
**Status:** Released (`v0.2.7`)\
**Platforms:** Windows, macOS, Linux\
**Primary Audience:** Developers, power users, and anyone who needs
TOTP authenticator codes on their desktop without reaching for a phone.

---

# 1. Product Overview

## 1.1 Product Definition

LightAuth is a lightweight, fully offline desktop TOTP authenticator — think
**Google Authenticator, but on your laptop**:

- Generates time-based one-time passwords (TOTP) for any service.
- Organizes accounts into workspaces (e.g., "Personal", "Work", "Client X").
- Imports accounts via `otpauth://` URI, QR code image, or manual entry.
- Exports and imports vault backups for portability.

The core product philosophy is:

> **Open → See Codes → Copy → Done.**

LightAuth is **not** a password manager. There is no browser extension, no
form autofill, no password generation, no cloud sync, no master password.

### Google Authenticator (Mobile)

> Generate TOTP codes on your phone.

### Authy (Desktop + Mobile)

> Cloud-synced TOTP with account recovery.

### LightAuth

> Offline desktop TOTP authenticator with workspace organization.

---

# 2. Problem Statement

Typical situations:

- SSH into a server and need a 2FA code — phone is across the room.
- Working in a VM or remote desktop — no phone camera for QR scan.
- Managing dozens of 2FA accounts across personal and client projects.
- Need a TOTP code during a deploy — fumbling with a phone breaks flow.
- Want a local-first authenticator that never phones home.

Using a phone authenticator is friction. Using Authy requires an account and
cloud sync. Using a password manager is heavy if you only need TOTP.

LightAuth reduces this to:

> **Open LightAuth → find account → click code → pasted.**

---

# 3. Product Goals

## 3.1 Primary Goals

1. Generate standard TOTP codes (RFC 6238) with live countdown.
2. Support SHA1, SHA256, SHA512 algorithms; 6 or 8 digit codes; configurable period.
3. Organize accounts into workspaces.
4. Add accounts via manual entry, `otpauth://` URI paste, or QR code image import.
5. One-click copy code to clipboard.
6. Search and filter accounts.
7. Local file storage — secrets stored in a local data file, no master password required.
8. Export vault as backup file; import from backup file.
9. Keep authentication and vault operations offline. Only the updater may use the network.
10. Stay small, fast, simple.

## 3.2 Secondary Goals

1. Bulk import/export of accounts.
2. Drag-and-drop reordering of accounts.
3. Customizable appearance (theme).
4. Keyboard shortcuts for common actions (search, copy, switch workspace).

---

# 4. Non-Goals

Explicitly outside the scope:

- Password management of any kind.
- Browser extension or autofill.
- Cloud sync, cloud backup, remote accounts.
- Mobile companion app.
- HOTP (counter-based) support.
- Hardware key (FIDO2/WebAuthn) management.
- Biometric unlock (fingerprint, face).
- Multi-user / shared vaults.
- Push notification–based 2FA.

---

# 5. Target Platform

## 5.1 Window Size

480px default width (min 480px) × 720px default height (min 720px),
freely resizable and maximizable (supporting Windows 11 Snap Layouts).
Main content stays centered at `max-w-120` (480px) even when maximized.

## 5.2 Initial Release (0.1.0)

**All three desktop platforms** — Windows, macOS, Linux. Built via
GitHub Actions matrix (NSIS + portable exe, DMG + app updater bundle per-arch, AppImage + deb).

## 5.3 Future Releases

Platform-specific refinements as needed. No platform-specific complexity
unless required for cross-platform parity.

---

# 6. Technology Stack

### Desktop Runtime

- Tauri 2.x
- Rust

### Frontend

- React
- TypeScript

### UI

- shadcn/ui-style components (@kumix/ui)
- Tailwind CSS

### Package Manager

- Bun 1.5.0

### TOTP Generation

- Rust-side TOTP implementation (RFC 6238) using `totp-rs`.

### QR Code

- `image` + `rqrr` + `quircs` (Rust) for QR code decoding from image files/clipboard, plus zero-dependency Rust ISO 18004 QR encoder (`src-tauri/src/totp/qr.rs`) for sharing accounts.

Use the Bun version pinned in `package.json` and the dependency versions in `bun.lock` and `src-tauri/Cargo.lock`.

---

# 7. Core Product Principles

## 7.1 Simple & Instant

No master password, no unlock screen. Open the app, codes are there.
Relies on OS-level user account protection for security.

## 7.2 Offline Only

No user telemetry or analytics. Strictly offline — only the built-in updater checks GitHub Releases and downloads signed updates on supported builds. Secrets never leave the machine.

## 7.3 Workspace-Centric

Accounts are organized into workspaces. Users switch or create workspaces from `TitleBar` (or `Ctrl+1`..`9`) and manage them in `SettingsDialog`. Each workspace is a logical grouping — the vault is a single JSON file containing all workspaces.

## 7.4 Fast First

Cold start to first code visible must be near-instant. No unlock step;
codes render immediately on launch.

## 7.5 Familiar UX

Compact single-column layout. Header → Search → List. Keyboard-first where
possible.

---

# 8. Data Model

## 8.1 Vault

```
Vault (single JSON file on disk)
├── workspaces: Workspace[]
│   ├── id: string (UUID)
│   ├── name: string
│   ├── sort_order: number
│   ├── account_count: number
│   ├── created_at: string (ISO 8601)
│   └── updated_at: string (ISO 8601)
│
└── accounts: Account[]
    ├── id: string (UUID)
    ├── workspace_id: string (FK → Workspace)
    ├── issuer: string (e.g., "Google", "GitHub")
    ├── account: string (e.g., "user@example.com")
    ├── secret: string (Base32-encoded TOTP secret)
    ├── algorithm: "SHA1" | "SHA256" | "SHA512"
    ├── digits: 6 | 8
    ├── period: number (seconds, default 30)
    ├── sort_order: number
    ├── created_at: string (ISO 8601)
    └── updated_at: string (ISO 8601)
```

## 8.2 Storage

- Single vault file in the OS data directory: `%APPDATA%/lightauth/vault.json` (Windows), `$XDG_DATA_HOME/lightauth/vault.json` / `~/.local/share/lightauth/vault.json` (Linux), `~/Library/Application Support/lightauth/vault.json` (macOS).
- Vault file format: JSON written atomically (unique sibling `.tmp` file → `vault.json`, `0600` on Unix).
- Window state persisted separately in OS config directory: `%APPDATA%/lightauth/window-state.json` (Windows), `~/.config/lightauth/window-state.json` (Linux), `~/Library/Application Support/lightauth/window-state.json` (macOS).
- Only a missing vault triggers first-run setup. If the vault cannot be read or parsed, LightAuth leaves it in place and blocks vault operations. Fix access or restore a valid backup, then restart.
- The app saves a copy of the proposed changes before updating the in-memory vault. Failed saves leave the previous state intact.
- The vault and JSON backups are unencrypted.
- Backup files: JSON files exported to user-chosen location (`lightauth-vault-YYYY-MM-DD.json` or per-workspace `lightauth-<slug>-YYYY-MM-DD.json`).

---

# 9. Main User Workflows

## 9.1 First Launch

1. User opens LightAuth for the first time.
2. Empty vault created automatically.
3. Default workspace "Personal" created automatically.
4. User lands on the main screen with an empty account list and a prompt to add their first account.

## 9.2 Add Account — Manual Entry

1. Click "+ Add Account" → Manual Entry or press `Ctrl+N`.
2. Form: Issuer, Account name, Secret (Base32, masked with reveal toggle), plus collapsible Advanced options (Algorithm, Digits, Period); editing also includes a Workspace selector.
3. Save → account appears in the active workspace with first-letter initial badge, generating codes immediately.

## 9.3 Add Account — URI Paste

1. Click "+ Add Account" → Import URI or press `Ctrl+I`.
2. Paste one or more `otpauth://totp/...` or `otpauth-migration://offline?data=...` URIs (one per line).
3. Parsed and validated → accounts created in current workspace.

## 9.4 Add Account — QR Code Image

1. Click "+ Add Account" → Import QR Image, paste (`Ctrl+V`), or drag-and-drop an image file (`png`, `jpg`, `bmp`, `webp`).
2. Image decoded via `rqrr` / `quircs` → `otpauth://` or `otpauth-migration://` URIs extracted → accounts created.

## 9.5 Copy Code

1. Click an account card, swipe right, or focus it with `Tab` and press `Enter` or `Space`.
2. LightAuth copies a valid code and confirms the copy. If the code is unavailable, it displays an error and leaves the clipboard unchanged.
3. Each successful copy of a code or sharing URI cancels the previous timer. If auto-clear is enabled, LightAuth clears the clipboard after the configured delay only if its text still matches.

## 9.6 Switch Workspace

1. Click the workspace switcher dropdown in `TitleBar` → account list updates.
2. Keyboard shortcut: `Ctrl+1` through `Ctrl+9` for workspace 1–9.

## 9.7 Manage Workspaces

1. Create from `TitleBar` workspace dropdown → New Workspace.
2. Rename or delete in `SettingsDialog` → Workspaces. Use Backup for imports and exports.
3. Deleting a workspace requires confirmation and blocks deleting the last remaining workspace.

## 9.8 Export Vault / Workspace

1. Open `SettingsDialog` → Backup and choose the full vault or the active workspace.
2. Save the JSON backup to a separate file. Both export commands reject the active `vault.json` as a destination.

## 9.9 Import Vault / Workspace

1. Open `SettingsDialog` → Backup and choose a vault or workspace import.
2. File picker → select JSON backup file.
3. Import valid accounts and skip duplicates within the target workspace. Compare trimmed issuer and account names without regard to case and normalize Base32 whitespace, case, and padding. Full vault imports also preserve empty workspaces.

---

# 10. Application Layout

```
┌────────────────────────────────────────┐
│ LightAuth [Personal ▾]   [☾] [⋮] [-□×] │
├────────────────────────────────────────┤
│ [🔍 Search accounts... (Ctrl+F)]       │
├────────────────────────────────────────┤
│ SwipeableList                          │
│ ┌────────────────────────────────────┐ │
│ │ ← [edit] [Google]        482 193  │ │
│ │            user@gmail.com  18s ██▓ │ │
│ ├────────────────────────────────────┤ │
│ │ ← [edit] [GitHub]        719 054  │ │
│ │            username        12s █▓░ │ │
│ ├────────────────────────────────────┤ │
│ │ ← [edit] [AWS]           305 827  │ │
│ │            admin@co.com     4s ▓░░ │ │
│ └────────────────────────────────────┘ │
│  ← swipe left: edit / delete          │
│  → swipe right: copy code             │
│  ⋮ card menu: copy/share/edit/reorder │
│  ↕ long-press drag-and-drop reorder   │
├────────────────────────────────────────┤
│ [+ Add Account]                        │
└────────────────────────────────────────┘
```

- **TitleBar**: Branding, workspace switcher (`New Workspace`), optional `Restart to update` pill, theme switcher, utility menu (`Settings`, `Check updates`, `About`), and custom Windows window controls (native decorations on macOS/Linux).
- **Search bar**: Below title bar, instant filter by issuer/account name (`Esc` clears).
- **Account list**: Uses `SwipeableList` from `@kumix/ui/motion/swipeable-list`, with an accessible `⋮` menu (`Copy`, `Show QR / URI`, `Edit`, `Reorder`, `Delete`) and long-press (500ms) drag-and-drop reorder mode.
- **SettingsDialog**: Language, theme, clipboard auto-clear, workspace management, JSON backup and restore, updates, Windows disk cache, and settings/window reset.

---

# 11. Account List

## 11.1 SwipeableList View

Uses `SwipeableList` from `@kumix/ui/motion/swipeable-list`. Each item passes custom card content rendering the issuer first-letter initial avatar, issuer, account name, spaced monospaced TOTP code, circular countdown ring, and `⋮` action menu (`Copy`, `Show QR / URI`, `Edit`, `Reorder`, `Delete`), plus swipe left/right actions and click/keyboard copy.

## 11.2 Drag-and-Drop Reorder

- Accounts are reorderable via drag-and-drop.
- Custom order persisted to vault.
- Default sort: user-defined custom order.

## 11.3 Search

- Search by issuer or account name (instant filter in search bar below header).

---

# 12. Security Model

## 12.1 Local Storage

- Vault stored as a local JSON file in the app data directory.
- No master password, no encryption layer — the app opens instantly.
- Relies on OS-level user account protection (file permissions, OS login).

## 12.2 Secret Handling

- The account list polls once per second for codes, countdowns, and metadata. List and mutation responses exclude Base32 secrets.
- The edit form requests `account_secret` only on explicit reveal. Sharing a QR code or URI also exposes the secret. Treat both as sensitive.
- No secrets written to logs.
- Secrets are never transmitted over the network.

---

# 13. Settings

| Setting              | Default | Options               |
| -------------------- | ------- | --------------------- |
| Language             | OS      | English / Indonesia   |
| Theme                | System  | Light / Dark / System |
| Clipboard auto-clear | 30s     | Off / 15 / 30 / 60s   |

On Windows, **Application & Updates** shows **Clear cache** only when the WebView2 disk cache size can be estimated. After confirmation, LightAuth checks the active profile and clears cached files only. Cookies, sign-in data, preferences, and accounts are preserved.

Settings stored separately from the vault (webview `localStorage`, key `lightauth-store`) — no secrets in it. Window geometry is persisted in `%APPDATA%/lightauth/window-state.json` (or OS config dir).

---

# 14. Keyboard Shortcuts

| Action                | Shortcut             |
| --------------------- | -------------------- |
| Search accounts       | `Ctrl+K` or `Ctrl+F` |
| Add account (manual)  | `Ctrl+N`             |
| Import URI            | `Ctrl+I`             |
| Paste QR image        | `Ctrl+V`             |
| Open settings         | `Ctrl+,`             |
| Switch workspace 1–9  | `Ctrl+1` … `Ctrl+9`  |
| Copy focused account  | `Enter` / `Space`    |
| Cancel / exit reorder | `Esc`                |

---

# 15. Import & Export Formats

## 15.1 Import

| Source                   | Format                                               |
| ------------------------ | ---------------------------------------------------- |
| `otpauth://` URI         | Single or multi-line paste                           |
| Google Auth migration    | `otpauth-migration://offline?data=...` (URI or QR)   |
| QR code image            | PNG, JPG, BMP, WEBP (file, drag-and-drop, clipboard) |
| Vault / workspace backup | LightAuth `.json` backup file                        |

## 15.2 Export

| Target            | Format                                               |
| ----------------- | ---------------------------------------------------- |
| Account share     | Scannable QR code SVG + copyable `otpauth://` URI    |
| Vault / workspace | `.json` backup file (`lightauth-vault-*.json`, etc.) |

---

# 16. Tauri Backend Commands

The Rust backend exposes these Tauri commands to the frontend:

```
// Vault
vault_export(path: String) → Result<()>
vault_import(path: String) → Result<ImportResult>

// Workspaces
workspace_list() → Result<Vec<Workspace>>
workspace_create(name: String) → Result<Workspace>
workspace_update(id: String, name: String) → Result<Workspace>
workspace_delete(id: String) → Result<()>
workspace_export(workspace_id: String, path: String) → Result<()>
workspace_import(workspace_id: String, path: String) → Result<ImportResult>

// Accounts
account_list(workspace_id: String) → Result<Vec<AccountWithCode>> // excludes Base32 secrets
account_secret(id: String) → Result<String> // explicit reveal in edit form
account_create(workspace_id: String, input: AccountInput) → Result<()>
account_update(id: String, patch: AccountPatch) → Result<()>
account_delete(id: String) → Result<()>
account_reorder(ids: Vec<String>) → Result<()>
account_import_uri(workspace_id: String, uri: String) → Result<ImportResult>
account_import_qr(workspace_id: String, path: String) → Result<ImportResult>
account_import_qr_bytes(workspace_id: String, bytes: Vec<u8>) → Result<ImportResult>
account_export_share(id: String) → Result<AccountShare>
account_move(id: String, workspace_id: String) → Result<()>

// Platform & Window
supports_in_app_updates() → bool
cache_size() → Option<u64> // estimated bytes, Windows only
clear_cache() → Result<()> // active WebView2 disk cache only
set_maximize_button_rect(rect: Rect) → ()
reset_window_state() → Result<()>
```

---

# 17. Frontend Architecture

```
src/
├── main.tsx                           # Entry point + theme pre-sync
├── App.tsx                            # Root layout, drop/paste QR import, updater
├── components/
│   ├── layout/
│   │   └── title-bar.tsx              # Branding, workspace switcher, window controls
│   ├── accounts/
│   │   ├── account-list.tsx           # Swipeable account list, copy, reorder, menu
│   │   ├── account-form.tsx           # Add/edit account dialog + Advanced TOTP
│   │   ├── import-uri.tsx             # URI import dialog
│   │   └── share-account-dialog.tsx   # Account QR / URI export dialog
│   ├── providers/
│   │   ├── error-boundary.tsx         # Localized UI error boundary
│   │   └── i18n.tsx                   # use-intl provider
│   ├── settings/
│   │   ├── settings-dialog.tsx        # Settings, workspaces, backups, updates, cache
│   │   └── about-dialog.tsx           # App version & changelog date dialog
│   └── shared/
│       ├── countdown-ring.tsx         # Circular countdown indicator
│       └── search-bar.tsx             # Account search bar
├── hooks/
│   ├── use-keyboard-shortcuts.ts      # Global shortcuts & prod WebView hardening
│   ├── use-theme.ts                   # Theme class + OS preference sync
│   └── use-totp.ts                    # TOTP code polling
├── lib/
│   ├── commands.ts                    # Account/workspace/vault IPC wrappers
│   ├── clipboard.ts                   # Copy and shared auto-clear timer
│   ├── modal.ts                       # Blocking dialog detection
│   ├── tauri.ts                       # Runtime, window, dialog, updater & cache helpers
│   └── format.ts                      # Code spacing, secret sanitization, formatBytes
├── stores/
│   └── app-store.ts                   # Zustand persisted settings + updater state
├── types/
│   └── index.ts                       # Shared TypeScript interfaces
└── styles/
    └── globals.css                    # Tailwind CSS v4 tokens & overlay rules
```

---

# 18. Rust Backend Architecture

```
src-tauri/src/
├── main.rs                     # Tauri entry point
├── lib.rs                      # Plugin registration, single-instance, commands
├── cache.rs                    # Windows WebView2 cache estimate and clearing
├── snap_layout.rs              # Windows 11 Snap Layouts hit-test overlay
├── window_state.rs             # Atomic window geometry save/restore/reset
├── vault/
│   ├── mod.rs                  # Vault module
│   ├── storage.rs              # Atomic vault/export file IO
│   └── types.rs                # Vault data structures
├── totp/
│   ├── mod.rs                  # TOTP module
│   ├── generator.rs            # RFC 6238 TOTP generation + Base32 validation
│   └── qr.rs                   # Zero-dependency QR encoder
├── import/
│   ├── mod.rs                  # Import module
│   ├── migration.rs            # Google Authenticator migration decoder
│   ├── uri.rs                  # otpauth:// URI parser
│   └── qr.rs                   # rqrr + quircs QR code image decoder
├── commands/
│   ├── mod.rs                  # Command module
│   ├── vault_commands.rs       # Full vault import/export commands
│   ├── workspace_commands.rs   # Workspace CRUD & export/import commands
│   └── account_commands.rs     # Account CRUD, import/share & move commands
└── state.rs                    # Vault access, save-before-commit and export checks
```

---

# 19. Release History

- **`v0.1.x` – `v0.2.0`**: Vault storage, TOTP generation (`SHA1`/`SHA256`/`SHA512`), multiple workspaces, URI/QR/migration imports, JSON backups, clipboard auto-clear, shortcuts, and themes.
- **`v0.2.1` – `v0.2.3`**: Custom `TitleBar` + Windows 11 Snap Layouts, `ShareAccountDialog`, `AboutDialog`, clipboard paste / drag-and-drop QR import, signed background auto-updater, window focus/state hardening, and strict Base32/vault validation.
- **`v0.2.4`**: Renamed the settings dialog to `SettingsDialog` and standardized dialog layouts.
- **`v0.2.5`**: Added advanced TOTP editing, preserved empty workspaces on import, and improved atomic writes and update checks.
- **`v0.2.6`**: Added Windows disk cache controls, protected the active vault from exports, blocked unsafe saves, removed secrets from polling, and fixed clipboard handling.
- **`v0.2.7`**: Restored copying valid OTP codes, including those with leading zeros. See [CHANGELOG.md](./CHANGELOG.md) for details.

---

# 20. Success Metrics

1. Cold start to first code visible: < 300ms (no unlock step).
2. Code copy to clipboard: < 100ms (click to clipboard).
3. Vault file size: < 1MB for 1000 accounts.
4. Binary size: < 15MB (Tauri target).
5. Zero network calls in production builds.

---

# 21. Open Questions

1. **Multi-vault support:** Single vault per user, or allow multiple vault files?
2. **Issuer icons:** Bundle common issuer icons, or generate from first letter only?
3. **Accessibility:** Screen reader support for countdown timers — announce when code refreshes?
4. **Optional encryption:** Add opt-in master password in future version for users who want extra security?
5. **Group feature:** Add sub-grouping within workspaces in future version?
