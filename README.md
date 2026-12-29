# LightAuth

A lightweight, offline-first desktop 2FA authenticator built with Tauri 2, Rust, React, and Tailwind CSS.

![LightAuth](public/favicon.png)

## Features

- **Offline-First & Private** — No telemetry. Only the built-in updater uses the network to check for and download updates. LightAuth does not send your secrets to a server.
- **Plain JSON Vault** — Unencrypted, accessible storage at `%APPDATA%/lightauth/vault.json` (or `~/.local/share/lightauth/vault.json` on Linux, `~/Library/Application Support/lightauth/vault.json` on macOS).
- **Fast TOTP Generation** — RFC 6238 compliant using Rust's `totp-rs`. Supports SHA1, SHA256, SHA512, 6 or 8 digits, custom periods.
- **Easy Import & Share** — Import via `otpauth://` URI, Google Authenticator migration QR/URI (`otpauth-migration://`), QR image file, clipboard paste (`Ctrl+V`), or drag-and-drop; export individual accounts via scannable QR code or `otpauth://` URI.
- **Workspaces & Organization** — Organize 2FA accounts by context (e.g. _Personal_, _Work_, _Crypto_) with live account counters and workspace reassignment.
- **Masked Secrets & Advanced TOTP** — The account list receives codes without Base32 secrets. When editing, select the eye icon to load the secret. You can change the algorithm, digits, and period without revealing it.
- **One-Click Copy & Visual Feedback** — Click an account card to copy the full code, including any leading zeros. If the code is unavailable, LightAuth shows an error and leaves your clipboard unchanged.
- **Clipboard Auto-Clear** — Clear copied codes and sharing URIs after 15, 30 (default), or 60 seconds, or turn clearing off. Each copy cancels the previous timer. LightAuth leaves other clipboard text alone.
- **Auto-Update** — silent background update check & download on launch with manual **Restart to update** confirmation, backed by GitHub Releases and cryptographic signatures.
- **Multi-language & theme** — built-in English / Indonesia (`use-intl`) localization, pre-mount dark-mode sync (zero light flash), and root `ErrorBoundary`.
- **Gestures & Drag Reorder** — Swipe right to copy, swipe left to edit or delete. Long press (500ms) to enter drag-and-drop reorder mode.
- **Theme Support** — System, Light, and Dark modes. Window size and position are remembered across launches.
- **Backup & Restore** — Export the full vault or the active workspace from **Settings → Backup**. Both exports require a file other than the active `vault.json`. Imports merge accounts and skip duplicates.
- **Settings reset** — confirmed "Reset to defaults" restoring settings and window geometry (accounts and workspaces are kept).
- **Clear cache (Windows)** — In Settings, under Application & Updates, check the estimated cache size and confirm **Clear cache** to remove cached images and files. Cookies, sign-in data, and preferences are not cleared. The option appears only when the app can measure its WebView2 disk cache.

## Protecting your vault

The vault and JSON backups contain unencrypted secrets. Keep backups in a private location. Anyone with a backup, sharing QR code, or sharing URI can generate codes for the accounts it contains.

LightAuth applies changes only after saving them. If it cannot open an existing vault, it leaves the file in place and blocks vault operations. Check file permissions and free disk space, then restart LightAuth. If the file is damaged, close the app and keep a copy before restoring a **full vault** backup as `vault.json`. A workspace export is for import only.

## Tech Stack

- **Framework**: [Tauri 2](https://v2.tauri.app/)
- **Core Backend**: Rust (`totp-rs`, `rqrr`, `quircs`, `image`, `data-encoding`, `serde_json`)
- **Frontend**: React 19, TypeScript, Vite, `use-intl`
- **UI Components**: `@kumix/ui`, Base UI, Lucide Icons
- **Animations**: Framer Motion
- **Package Manager**: [Bun](https://bun.sh/) 1.5.0

## Keyboard Shortcuts

| Shortcut                | Action                                    |
| ----------------------- | ----------------------------------------- |
| `Ctrl + N`              | Add new account manually                  |
| `Ctrl + I`              | Import `otpauth://` URI                   |
| `Ctrl + V`              | Import QR code image from clipboard       |
| `Ctrl + F` / `Ctrl + K` | Focus account search bar                  |
| `Ctrl + ,`              | Open Settings dialog                      |
| `Ctrl + 1` .. `9`       | Switch between workspaces                 |
| `Enter` / `Space`       | Copy focused account code                 |
| `Esc`                   | Exit reorder mode, clear search, or close |

## Download

Grab the latest release for your platform from [GitHub Releases](https://github.com/kumixlabs/lightauth/releases):

| Platform                      | Artifact                                                     |
| ----------------------------- | ------------------------------------------------------------ |
| Windows                       | `*-setup.exe` (installer), `*-portable.exe` (needs WebView2) |
| macOS (Apple Silicon / Intel) | `*.dmg`                                                      |
| Linux                         | `*.AppImage`, `*.deb`                                        |

> macOS builds are ad-hoc signed: on first launch, right-click the app → **Open**.

## Getting Started

### Prerequisites

- [Bun](https://bun.sh/) 1.5.0 or higher
- [Rust](https://www.rust-lang.org/tools/install) (latest stable)
- Platform dependencies for Tauri: see [Tauri Prerequisites](https://v2.tauri.app/start/prerequisites/)

### Development

```bash
# Install dependencies
bun install

# Run checks & tests
bun run lint                                       # Biome check
bun run types:check                                # TypeScript check (tsc -b)
bun test                                           # Frontend unit tests
bun run build                                      # Frontend production build
cargo fmt --check                                  # Rust format check (inside src-tauri/)
cargo check --locked                               # Rust check (inside src-tauri/)
cargo clippy --locked --all-targets -- -D warnings # Rust linter (inside src-tauri/)
cargo test --locked                                # Rust tests (inside src-tauri/)

# Run in development mode
bun tauri dev
```

### Production Build

```bash
bun tauri build
```

The compiled installer and standalone binary will be generated under `src-tauri/target/release/bundle/`.

## License

MIT
