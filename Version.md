**English** | [简体中文](Version.zh-CN.md)

# RainShell Version History

## v0.4.0 (2026-12-31)

### New Features
- **Full Internationalization (i18n) Support (`src/i18n/` + `models/settings.rs` + `ThemeSettingsTab.tsx`)**:
  - Built a lightweight, zero-dependency, type-safe React i18n framework supporting **Simplified Chinese (`zh_CN`)** and **English (`en_US`)** across the entire application (title bar, vertical tabs, start page, settings, terminal & context menus, SFTP panel, monitor sidebar, diagnostics, connection manager, quick connect, SSH import, dialogs, and native file pickers).
  - Added a **Language** selector in Settings → Appearance & Language (`System Default`, `简体中文 (zh_CN)`, `English (en_US)`), persisted in `AppSettings.language`.
  - When set to **System Default** (default on first launch), RainShell automatically detects the OS/WebView locale: Chinese locales (`zh*`) select `zh_CN`, and all other locales default to `en_US`.
- **Bilingual Documentation (`README.md` / `README.zh-CN.md`, `Version.md` / `Version.zh-CN.md`)**:
  - Added full English and Simplified Chinese versions of `README` and `Version` with English as the default repository homepage and top-left language switch links.

### Bug Fixes
- **SFTP Context Menu Adaptive Positioning & Outside-Click Dismiss (`SftpPanel.tsx`)**:
  - Automatically flips the SFTP right-click context menu upward (and leftward near the right window edge) when viewport space below is insufficient, preventing menu items from being clipped at the bottom of the window.
  - Fixed an issue where clicking outside the context menu did not dismiss it: now closes reliably on clicking anywhere outside (capture-phase listener), pressing `Esc`, or losing window focus.
- **i18n Polish (`MonitorSidebar.tsx` + `SshImportModal.tsx`)**:
  - Localized server uptime formatting and synchronized the default SSH import folder name when switching interface language.

---

## v0.3.2 (2026-12-28)

### New Features & Enhancements
- **Clearer SSH Port Forwarding Terminology (`ConnectionEditModal.tsx`)**:
  - Renamed the "Tunnels" tab to **SSH Port Forwarding** with explicit Local Forward (`-L`: Local → Remote Target) and Dynamic Proxy (`-D`: Local SOCKS5 → Via Remote) direction labels and live summaries.
- **Full OpenSSH Command Parsing & `-N` Forward-Only Sessions (`QuickConnectModal.tsx` + `models/connection.rs` + `ssh/session.rs`)**:
  - Upgraded the Quick Connect parser to handle full `ssh` commands including multiple `-L` / `-D` forwards, IPv6 `[::1]`, `-g` / `GatewayPorts`, `-N`, and `-o` options (`ServerAliveInterval`, `ServerAliveCountMax`, `ExitOnForwardFailure`), automatically reusing port/auth defaults when matching a saved host without modifying saved configs.
  - Added backend support for `noShell` (`-N` forward-only mode), `keepaliveMax`, and `exitOnForwardFailure`.

### CI / Release Improvements
- Switched release profile to parallel `ThinLTO` + `codegen-units = 8`, reused frontend `dist/` across jobs, consolidated macOS builds onto `macos-26-intel`, and optimized `rust-cache` keys.

---

## v0.3.1 (2026-12-24)

### New Features & Enhancements
- **Configurable 2.0s Monitoring Refresh Interval**: Unified default refresh rate to **2.0s** and added a `0.5s – 10.0s` slider with presets in Settings → Behavior & Transfer.
- **Ephemeral Quick SSH Connect**: Added `ssh_connect_ephemeral` and the Quick Connect modal for temporary in-memory SSH sessions with one-line command parsing.

### Performance
- **High-RTT Latency Optimization (`ProbeShellPool` & 1-RTT `fast_list`)**: Reused persistent `/bin/sh -s` probe channels to cut monitoring & diagnostic RTT from 2 RTT to 1 RTT, added 1-RTT POSIX directory listing, parallelized SFTP tree ancestor expansion, and added ICMP backoff for ping-blocked hosts.

### Bug Fixes
- **Terminal Link Opening**: Bound `WebLinksAddon` and xterm OSC 8 `linkHandler` to `@tauri-apps/plugin-opener` (validating `http:`, `https:`, `mailto:`) and added "Open Link in Browser" to the terminal context menu.

---

## v0.3.0 (2026-12-21)

### Major Features
- **Split Panes, Tab Merge/Detach, Vertical Tab Rail & Tab Groups**: Right-click split right/down, merge tabs into splits, detach panes to standalone tabs without losing scrollback, toggle top horizontal / left vertical tab rail, and manage persisted color-coded tab groups.
- **SFTP Directory Tree & Visited Path History**: Added resizable left directory tree (`SftpDirectoryTree.tsx`) and searchable visited-path history popover.
- **About Page & Online Update Checker**: Added Settings → About with GitHub Releases update checking and changelog preview.
- **Global GUI Zoom (`75%–200%`)**: Native WebView zoom slider with presets in Settings.
- **Traceroute Interface Selection & On-Demand Elevation**: Select local outbound interface and elevate via `pkexec` / `sudo` / macOS admin prompt when needed.
- **Terminal Search & Custom Context Menu**: Added regex/case-sensitive terminal output search (`Ctrl+Shift+F`), custom terminal context menu with native clipboard support, and keyword search in remote history and quick commands.

### Security & Fixes
- Added **SSH TOFU host key verification** against `~/.ssh/known_hosts`.
- Upgraded local credential vault to `enc:v2:` with atomic `0600` `.vault.key` and minimal CSP.
- Hardened SFTP archive commands against injection, added speedtest cancel/timeout/incompressible stream, fixed `open_local_folder`, and registered `DeveloperTool` desktop category.
- Modularized large frontend and backend files into cohesive submodules.

---

## v0.2.1 (2026-12-20)

### Performance
- Eliminated per-process `readlink` subshell storms in `monitor/process.rs`, filtered out probe self-sampling spikes, switched to serial non-overlapping polling that pauses when hidden, and skipped disabled monitor modules on the backend.

### Release Automation
- Updated `scripts/extract-changelog.mjs` to aggregate all patch releases within the current `major.minor` series.

---

## v0.2.0 (2026-12-20)

- **Settings Center & 6 Dual-Mode Themes**: Added 6 UI color themes (Ocean, Breeze, Nord, Emerald, Catppuccin, Amber), Konsole-style terminal backgrounds/wallpapers, 9 ANSI palettes + custom 16-color palette, and module visibility toggles.
- **Resizable Panels**: Drag-resizable sidebar and bottom panel with persisted dimensions.
- **Faster SFTP, Terminal `cd` Auto-Follow & Grid/List View**: Added `TCP_NODELAY`, persistent `browse_sftp` reuse, OSC 7 / `cd` directory syncing, and list/grid views.
- **GPU & VRAM Monitoring**: Added NVIDIA (`nvidia-smi`) and Linux AMD/DRM GPU monitoring.
- **Remote Command History**: Direct reading of remote Bash, Zsh (with metafied UTF-8 decoding), Fish, Ash/Sh/Ksh, and PowerShell `PSReadLine` histories.
- **Single-File Windows Portable Build**: Simplified Windows portable release to a standalone `.exe`.

---

## v0.1.2 (2026-12-18)

- **`~/.ssh` Smart Import**: Scan and import `config` (`Include`, `Host *`), `known_hosts`, and private keys.
- **Windows & macOS Cross-Platform Support**: macOS traffic-light controls & `IOPlatformUUID` vault key, Windows `CREATE_NO_WINDOW`, `MachineGuid` vault key, and `tracert -d` parser.
- **GitHub Actions CI & Cross-Platform Release Workflow**: Automated builds and checksums for Linux, Windows, and macOS.

---

## v0.1.1 (2026-12-18)

- **Custom Frameless Title Bar & Brand Icon Set**: Integrated multi-tab title bar with drag/resize zones and vector logo/icon set.
- **Recursive SFTP Folder & `.tar.gz` Packed Transfers**: Direct folder upload/download and streaming `.tar.gz` archive transfers.
- **Unified In-App Dialogs & AGPL-3.0+ License**: Replaced native browser `prompt`/`confirm` dialogs and adopted GNU AGPL-3.0-or-later.
- **Network & Latency Chart Fixes**: Prioritized primary physical outbound NIC, fixed `LC_ALL=C` ping parsing, added SSH RTT probe, and improved session stability.

---

## v0.1.0 (2026-12-04)

- Initial release built on Tauri 2.0 + Rust (`russh` / `russh-sftp` / `tokio`) + React 18 + TypeScript + xterm.js with Connection Manager, AES-256-GCM vault, terminal tabs, command broadcast bar, quick commands, SFTP panel, live monitor sidebar, process/network/traceroute diagnostics, and SSH speed test.
