**English** | [简体中文](README.zh-CN.md)

# RainShell

A cross-platform SSH / SFTP and server operations desktop client built with **Tauri 2.0 + Rust (`russh` / `russh-sftp` / `tokio`) + React 18 + TypeScript + Tailwind CSS + xterm.js**. Available for **Linux, Windows, and macOS**, providing an integrated workspace for multi-tab split terminals, visual file transfers, real-time resource monitoring, and network diagnostics.

![RainShell Preview](docs/rainshell.png)

## Features

### Connection Management & Secure Storage
- **Folders & Authentication Methods**: Organize hosts into folders with support for Password, Public Key (with optional passphrase), and Keyboard-Interactive authentication.
- **Ephemeral Quick Connect**: Open temporary SSH sessions without saving to the connection list or config file. Includes a full OpenSSH command parser supporting `-L` / `-D` port forwarding, `-N` forward-only mode, `-o ServerAliveInterval` / `ServerAliveCountMax` / `ExitOnForwardFailure`, `-p`, `-i`, and more.
- **One-Click `~/.ssh` Import**: Scans `~/.ssh` (or any custom directory) for `config` (including `Include` directives and `Host *` inheritance), `known_hosts`, and local private keys with filtering, deduplication, and batch folder assignment.
- **Proxy & SSH Port Forwarding**: Supports HTTP CONNECT / SOCKS5 proxies (with authentication), clear Local Port Forwarding (`-L`, Local → Remote Target), and Dynamic SOCKS5 Forwarding (`-D`).
- **Encrypted Local Vault & Host Key Verification**: Sensitive credentials are encrypted with **AES-256-GCM** (`enc:v2:` with an independent `0600` `.vault.key` + machine-derived key). Built-in **SSH TOFU host key verification** checks `~/.ssh/known_hosts` SHA-256 fingerprints and alerts on key mismatches.

### Multi-Tab Terminal, Split Panes & Command Collaboration
- **Split Panes & Zero-Reconnect Detach/Merge**: Smooth `xterm.js` terminals supporting right-click **Split Right / Split Down** (same host or any saved host), **merging another tab into a split**, and **detaching any pane into a standalone tab** without losing scrollback or reconnecting.
- **Vertical Tab Rail & Tab Groups**: Toggle between **Top Horizontal Tabs** and **Left Vertical Tab Rail** (resizable and remembered); organize sessions into **color-coded collapsible tab groups** with automatic persistence.
- **Terminal Search & Custom Context Menu**: Open search via the bottom bar, context menu, or `Ctrl+Shift+F` (with **Match Case `Aa`**, **Regex `.*`**, match count, and prev/next navigation). The custom context menu provides Copy/Paste/Select All (via native cross-platform clipboard API), **search selected text**, **open selected URL in browser**, split actions, clear scrollback, and reset terminal.
- **Command Input Bar & Broadcast**: Dedicated bottom command bar with one-click **Broadcast** mode to send a command to all open terminal tabs simultaneously.
- **Remote Shell History**: Directly reads remote shell history files (Bash, Zsh with extended/multiline/metafied UTF-8 decoding, Fish, Ash, Sh, Ksh, and Windows PowerShell `PSReadLine`), with source badges, keyword filtering, and `↑` / `↓` history navigation.
- **Quick Commands Panel**: Save reusable commands by group with live search and single-tab execution or multi-tab broadcast.

### Visual SFTP File Management
- **Directory Tree & Visited Path History**: Resizable, collapsible **directory tree** on the left (shared cache with the file view, auto-expanding ancestor paths) plus a searchable **History** popover next to the address bar.
- **Terminal `cd` Auto-Follow & Dual Views**: Automatically follows terminal `cd` directory changes (enabled by default, toggleable anytime) and switches between **List View (default)** and **Grid View**.
- **Drag-and-Drop & Recursive Folder Transfers**: Drag local files or folders directly into the panel to upload, or recursively upload/download entire directory trees via the toolbar and context menu.
- **Packed Transfers (`.tar.gz`)**: Compress local folders to `.tar.gz` before uploading (with optional remote auto-extract & cleanup), or stream-download remote files/folders as `.tar.gz` without consuming temporary remote disk space.
- **File Operations & Fallback Mode**: Create folders/files, rename, `chmod`, copy full path, remote archive, and delete; automatically falls back to SSH command browsing if the remote server disables the SFTP subsystem.

### Real-Time Monitoring & Diagnostics
- **Live Monitor Sidebar**: Refreshes every **2.0s** by default (configurable `0.5s–10.0s` slider in Settings), displaying host IP, system info, uptime & load average, CPU, RAM, Swap, top processes, per-NIC throughput charts, local latency sparkline, and disk usage. Automatically prioritizes the primary physical outbound NIC.
- **GPU Monitoring**: Collects NVIDIA (`nvidia-smi`) and Linux AMD/DRM GPU utilization and VRAM usage; GPU utilization is enabled by default and VRAM can be toggled in Settings.
- **Built-In Diagnostics**:
  - **Process Manager**: Search, filter, and terminate (`SIGTERM` / `SIGKILL`) remote processes.
  - **Network Monitor**: Aggregated listening ports, protocols, remote IP counts, and connection states (`ss` / `netstat` / `/proc/net/tcp`).
  - **Traceroute**: Supports selecting a local outbound network interface (to bypass virtual/TUN interfaces) and on-demand privilege elevation (`pkexec` / passwordless `sudo` / macOS admin prompt), showing per-hop RTT, loss %, GeoIP, and ASN / RDAP WHOIS summary.
  - **Bidirectional Speed Test**: Pure in-memory incompressible stream upload/download test over SSH with cancel and timeout support (zero remote disk writes).

### Customization, Internationalization & Updates
- **Internationalization (i18n)**: Supports **English (`en_US`)** and **Simplified Chinese (`zh_CN`)**, switchable in Settings. Defaults to **System Default** (automatically uses Chinese on Chinese OS locales and English on all other locales).
- **Color Themes & Global GUI Zoom**: 6 built-in UI color themes (Ocean, Breeze, Nord, Emerald, Catppuccin, Amber) each with Light & Dark variants, custom UI font/size, and `75%–200%` native WebView GUI zoom.
- **Terminal Appearance**: Preset solid colors, custom solid colors, or local wallpapers (with overlay color/opacity, blur, and fit modes), paired with 9 ANSI color presets or a custom 16-color palette — applied live without losing terminal output.
- **Flexible Layout & Module Visibility**: Resizable sidebar, vertical tab rail, SFTP tree, and bottom panel with persisted dimensions; toggle any panel, metric card, chart, or diagnostic button in Settings.
- **About & Online Update Check**: View version, license, and repository links in Settings → About, and check GitHub Releases for new versions with changelog preview.

---

## Quick Start

### 1. Download & Install

Download the latest release for your platform from [GitHub Releases](https://github.com/GuilingQiyu/RainShell/releases):

- **Linux (x86_64)**: `.deb`, `.rpm`, `.AppImage`, or `.tar.gz`
- **Windows (x86_64)**: `.msi`, installer `.exe`, or single-file portable `RainShell_<version>_windows-x86_64-portable.exe`
- **macOS (Apple Silicon / Intel)**: `.dmg` or `.app.tar.gz`

### 2. Everyday Usage

1. **Add or Import Hosts**: Click **Import `~/.ssh`** on the Start Page to import existing SSH configs, use **Quick Connect** for temporary sessions, or open **Connection Manager** to create folders and saved hosts (double-click to connect).
2. **Terminals, Splits & Commands**:
   - **Right-click a tab** to split right/down, merge other tabs into a split, assign color-coded tab groups, or switch to the left vertical tab rail.
   - **Right-click inside the terminal** for Copy/Paste/Select All, searching terminal output or selected text, opening links in your browser, splitting, clearing scrollback, or resetting (shortcuts: `Ctrl+Shift+C` / `Ctrl+Shift+V` / `Ctrl+Shift+F`).
   - Use the bottom command bar to send commands, search remote history, or toggle **Broadcast** to send to all open terminal tabs.
3. **Manage Remote Files**:
   - Navigate with the left **directory tree** or click **History** next to the path bar to jump to visited directories.
   - Double-click folders to enter, double-click files to download, right-click for packed download / rename / `chmod` / delete, or drag local files/folders directly into the list to upload.
4. **Monitor & Diagnose**: Use the left sidebar for live metrics and click **System Info**, **Processes**, **Network**, **Traceroute**, or **Speed Test** for detailed views.
5. **Settings & Updates**: Click the gear icon in the title bar to switch **Language**, themes, fonts, GUI zoom, terminal wallpaper/palette, display items, monitoring refresh interval, and check for updates.

---

## Building from Source

### 1. Prerequisites

**openSUSE Tumbleweed:**
```bash
sudo zypper install -t pattern devel_basis
sudo zypper install webkitgtk3-devel gtk3-devel libopenssl-devel libayatana-appindicator3-devel librsvg-devel libsoup-devel patchelf rust cargo nodejs npm mtr iputils
```

**Debian 13/14 / Ubuntu 24.04:**
```bash
sudo apt update
sudo apt install build-essential curl libssl-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libwebkit2gtk-4.1-dev patchelf rpm mtr-tiny iputils-tracepath
```

**Windows 10 / 11 (x86_64):**
- Install [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) (pre-installed on Windows 11).
- Install **Visual Studio Build Tools** ("Desktop development with C++"), **Rust (MSVC)**, and **Node.js LTS**.

**macOS (Apple Silicon / Intel):**
- Install Xcode Command Line Tools (`xcode-select --install`), **Rust (`rustup`)**, and **Node.js LTS**.

### 2. Development & Packaging

```bash
# Install frontend dependencies and start dev server
npm install
npm run tauri dev

# Linux bundles
NO_STRIP=true npm run tauri build -- --bundles rpm,deb,appimage

# Windows / macOS bundles
npm run tauri build
```

> **Tip**: On Linux Wayland + NVIDIA setups, if you encounter WebKitGTK DMABUF rendering flicker, launch with `WEBKIT_DISABLE_DMABUF_RENDERER=1`.

---

## Version History

See [Version.md](Version.md) ([中文更新日志](Version.zh-CN.md)) for full release notes and changelogs.

## License

Released under the **[GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)](https://www.gnu.org/licenses/agpl-3.0.html)**. See [LICENSE](LICENSE) for the full text.
