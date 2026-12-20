# RainShell

基于 **Tauri 2.0 + Rust (`russh` / `russh-sftp` / `tokio`) + React 18 + TypeScript + Tailwind CSS + xterm.js** 开发的现代化跨平台 SSH / SFTP 与服务器运维诊断工具，完整复刻高效双栏运维交互布局，并针对 Linux (Wayland / KDE Plasma / HiDPI) 与现代发行版（Debian 13/14、Ubuntu 24.04、openSUSE Tumbleweed）深度优化。

![RainShell 界面预览](docs/rainshell.png)

## 核心架构与特性

| 维度 | 传统方案痛点 | RainShell 0.2.0 实现 |
| :--- | :--- | :--- |
| 运行时与内存 | JVM 常驻 400MB+ | Tauri 2.0 + 原生 Rust（轻量低占用） |
| SSH / SFTP 引擎 | 第三方封装易出现 NPE 与阻塞 | 纯 Rust 异步 `russh` + `russh-sftp` (`tokio`) |
| 跨平台桌面适配 | XWayland 缩放模糊、系统标题栏割裂 | 原生支持 Linux / Windows / macOS，自拟无边框标题栏（macOS 交通灯 / Win-Linux 窗口控制） |
| 配置迁移 | 需手动逐台重新录入 | 一键扫描 `~/.ssh/config`、`known_hosts` 与本地私钥批量导入 |
| 凭据存储 | 明文或专有弱混淆存储 | 跨平台机器指纹派生 **AES-256-GCM** 加密 (`store.json`) |
| 目录与归档传输 | 仅支持单文件传输或拖入目录报错 | 支持文件夹直接递归上传/下载，以及 `.tar.gz` 打包上传（自动解压）与流式打包下载 |
| 开源协议 | 闭源或部分功能受限 | 采用 [GNU AGPL-3.0 或更高版本](https://www.gnu.org/licenses/agpl-3.0.html) 自由软件许可 |

## 核心功能与缺陷修复亮点

1. **精准网络与延迟实时监控图** (`src-tauri/src/monitor/metrics.rs` + `MonitorSidebar.tsx`)
   - **公网网卡自动优先**：通过 `ip -o route show default` 与 `ip -o addr show scope global` 自动识别默认出口与公网网卡，将 `eth0`/`ens*` 等主网卡置于首位，跳过 `docker0`、`br-*`、`veth*` 等容器虚拟网卡。
   - **真实自适应延迟曲线**：在中文 Locale 下固定 `LC_ALL=C` 解析 `ping` RTT；若处于代理模式、Fake-IP 或本地透明 TUN 环境（如 Mihomo TUN），自动使用端到端 SSH 通道 RTT 探测，避免本机 TUN 劫持导致的假 `0.5 ms` 直线，并采用动态自适应纵轴缩放折线图。
   - **按网卡独立缓存流量历史**：每块网卡独立维护收发历史序列，下拉切换网卡即可实时呈现上/下行双曲线面积图。
2. **SFTP 文件夹直传与打包传输** (`src-tauri/src/ssh/sftp.rs` + `SftpPanel.tsx`)
   - **防空指针与 SSH Exec 自动降级**：使用 `Option<String>` 安全归一化路径；若远端 SFTP 子系统异常，自动降级至 SSH Exec (`ls -la --time-style=long-iso`) 浏览模式。
   - **文件夹直接上传/下载**：支持通过按钮、右键菜单或直接拖拽本地文件夹到文件面板递归上传；支持右键直接递归下载远端目录。
   - **打包上传与流式打包下载**：内置纯 Rust `tar` + `flate2`，支持本地压缩为 `.tar.gz` 上传并可选在远端自动解压清理；支持远端通过 `tar -czf -` 管道流式打包下载到本地（远端零临时文件）。
3. **现代网络监控 (`网络-<host>`)** (`src-tauri/src/monitor/network.rs`)
   - 全面使用现代 `iproute2` 的 `ss -tunapH`（保留 `netstat` 回退），按 PID / 进程名 / 协议 / 监听 IP / 端口聚合统计对端 IP 数与连接数，兼容 Debian 13/14、Ubuntu 24.04 与 openSUSE Tumbleweed。
4. **并发增强路由追踪** (`src-tauri/src/monitor/traceroute.rs`)
   - 按 `mtr --report` → `traceroute -n` → `tracepath -n` 三级自动探测，使用 `JoinSet` 并发查询各跳 GeoIP/ASN 并获取目标 RDAP 归属摘要。
5. **SSH 双向纯内存测速与完整系统信息** (`src-tauri/src/monitor/speedtest.rs`)
   - 复用 SSH Exec 通道进行纯内存双向流压测（下载 `dd if=/dev/zero`、上传 `cat > /dev/null`，不写远程磁盘），实时推送速率与 Mbps。
   - 左侧「系统信息」直接展示 OS、内核、CPU 型号与核数、内存/Swap、虚拟化类型、IP 列表与运行时长。
6. **自拟无边框标题栏与统一应用内对话框** (`TitleBar.tsx` + `DialogProvider.tsx`)
   - 自拟一体化标题栏支持拖拽、双击最大化/还原、无边框边缘缩放，在 Windows/Linux 下渲染右侧控制按钮，在 macOS 下自动渲染左置交通灯按钮。
   - 全面移除系统原生 `JavaScript` 弹窗，提供深浅色一致的现代化模态输入与确认框。
7. **`~/.ssh` 一键扫描导入** (`src-tauri/src/ssh/import.rs` + `SshImportModal.tsx`)
   - 自动解析 `~/.ssh/config`（含 `Include`、`Host *` 继承、端口转发隧道与 `ProxyCommand` 代理）、`known_hosts` 及本地私钥类型，支持筛选、去重与按文件夹批量导入。
8. **全局设置中心、多套明暗主题与 Konsole 风格终端** (`SettingsModal.tsx` + `src/themes/presets.ts` + `TerminalTab.tsx`)
   - 内置 6 套均含浅/深两色的 UI 主题、自定义 UI/终端字体字号、可开关展示模块及可拖拽记忆尺寸的边栏与底栏。
   - 终端支持预设纯色、自定义纯色与本地壁纸背景（含遮罩与模糊度），搭配 9 套 ANSI 配色预设或自定义 16 色调色板，动态热更新不丢失历史输出。
9. **SFTP 提速、`cd` 自动跟随、列表/网格视图与远端历史** (`src-tauri/src/ssh/sftp.rs` + `history.rs` + `SftpPanel.tsx`)
   - 开启 `TCP_NODELAY`、无锁 SSH `Handle`、持久化 `browse_sftp` 复用与前端目录缓存大幅加快目录切换；支持终端 `cd` 自动跟随及列表（默认）/ 网格视图切换。
   - 终端命令栏历史直接读取远端 `.zsh_history` / `.bash_history` / `fish_history` / PowerShell 历史文件（含 Zsh metafied UTF-8 中文逆解码与搜索过滤）。
10. **显卡 (GPU) 与显存占用监控** (`src-tauri/src/monitor/metrics.rs` + `MonitorSidebar.tsx`)
    - 支持采集 NVIDIA (`nvidia-smi`) 与 Linux AMD/DRM (`/sys/class/drm`) 显卡利用率与显存占用，默认展示显卡占用率，显存占用率可在设置中开启。

## 本地构建与运行

### 1. 安装系统依赖

**openSUSE Tumbleweed (KDE Plasma / Wayland)：**
```bash
sudo zypper install -t pattern devel_basis
sudo zypper install webkitgtk3-devel gtk3-devel libopenssl-devel libayatana-appindicator3-devel librsvg-devel libsoup-devel patchelf rust cargo nodejs npm mtr iputils
```

**Debian 13/14 / Ubuntu 24.04：**
```bash
sudo apt update
sudo apt install build-essential curl libssl-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libwebkit2gtk-4.1-dev patchelf rpm mtr-tiny iputils-tracepath
```

**Windows 10 / 11 (x86_64)：**
- 安装 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)（Windows 11 默认内置）。
- 安装 **Visual Studio Build Tools**（勾选「使用 C++ 的桌面开发」）、**Rust (MSVC)** 与 **Node.js LTS**。

**macOS (Apple Silicon / Intel)：**
- 安装 Xcode Command Line Tools (`xcode-select --install`)、**Rust (`rustup`)** 与 **Node.js LTS**。

### 2. 安装前端依赖并启动开发模式

```bash
npm install
npm run tauri dev
```

### 3. 编译打包发布版本

```bash
# Linux
NO_STRIP=true npm run tauri build -- --bundles rpm,deb,appimage

# Windows / macOS
npm run tauri build
```

> **GitHub Actions 自动发布**：向仓库推送 `v*` 标签（如 `git tag v0.2.0 && git push origin v0.2.0`）即可触发 `.github/workflows/release.yml`，自动完成 Linux / Windows / macOS 四目标平台编译打包，并从 `Version.md` 提取对应版本的更新日志写入 GitHub Release 页面。

> **KDE Plasma 6 / Wayland + NVIDIA 提示**：如在 Wayland 下遇到 WebKitGTK DMABUF 渲染闪烁，可附带 `WEBKIT_DISABLE_DMABUF_RENDERER=1` 启动；Fcitx5 中文输入法在 WebKitGTK 下开箱即用。

## 开源许可证 (License)

本项目基于 **[GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)](https://www.gnu.org/licenses/agpl-3.0.html)** 发布，完整许可文本见根目录 [LICENSE](LICENSE) 文件。
