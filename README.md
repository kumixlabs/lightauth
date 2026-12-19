# LightAuth

A lightweight, offline-first desktop 2FA authenticator built with Tauri 2, Rust, React, and Tailwind CSS.

![LightAuth](public/favicon.png)

## Features

- **Offline-First & Private** — Zero telemetry, zero network requests (except optional updater checks). Secrets never leave your machine.
- **Plain JSON Vault** — Unencrypted, accessible storage at `%APPDATA%/lightauth/vault.json` (or `~/.local/share/lightauth/vault.json` on Linux, `~/Library/Application Support/lightauth/vault.json` on macOS).
- **Fast TOTP Generation** — RFC 6238 compliant using Rust's `totp-rs`. Supports SHA1, SHA256, SHA512, 6 or 8 digits, custom periods.
- **Easy Import & Share** — Import via `otpauth://` URI, Google Authenticator migration QR/URI (`otpauth-migration://`), QR image file, clipboard paste (`Ctrl+V`), or drag-and-drop; export individual accounts via scannable QR code or `otpauth://` URI.
- **Workspaces & Organization** — Organize 2FA accounts by context (e.g. _Personal_, _Work_, _Crypto_) with live account counters and workspace reassignment.
- **Masked Secrets & Advanced TOTP** — Secrets stay masked behind a reveal toggle during editing/sharing, and manual entry supports custom `SHA1`/`SHA256`/`SHA512`, `6`/`8` digits, and custom periods.
- **One-Click Copy & Visual Feedback** — Click anywhere on an account card to copy the code. Animated check icon and emerald feedback.
- **Clipboard Auto-Clear** — Automatically clears 2FA codes from your clipboard after a configurable timer (15s, 30s, 60s, or disabled).
- **Auto-Update** — silent background update check & download on launch with manual **Restart to update** confirmation, backed by GitHub Releases and cryptographic signatures.
- **Multi-language & theme** — built-in English / Indonesia (`use-intl`) localization, pre-mount dark-mode sync (zero light flash), and root `ErrorBoundary`.
- **Gestures & Drag Reorder** — Swipe right to copy, swipe left to edit or delete. Long press (500ms) to enter drag-and-drop reorder mode.
- **Theme Support** — System, Light, and Dark modes. Window size and position are remembered across launches.
- **Backup & Restore** — Full vault backup or per-workspace JSON export and import for seamless migrations.
- **Settings reset** — confirmed "Reset to defaults" restoring settings and window geometry (accounts and workspaces are kept).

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
| `Ctrl + ,`              | Open Settings modal                       |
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
