# RainShell

一款基于 **Tauri 2.0 + Rust (`russh` / `russh-sftp` / `tokio`) + React 18 + TypeScript + Tailwind CSS + xterm.js** 构建的跨平台 SSH / SFTP 与服务器运维桌面客户端，支持 **Linux、Windows、macOS**，提供一体化的多标签终端、可视化文件传输、实时资源监控与网络诊断体验。

![RainShell 界面预览](docs/rainshell.png)

## 功能特性

### 连接管理与安全存储
- **分组与多种认证**：支持文件夹分组管理主机，支持密码、私钥（含口令）与 Keyboard-Interactive 认证方式。
- **`~/.ssh` 一键导入**：自动扫描本地 `~/.ssh`（或自定义目录）下的 `config`（含 `Include` 与 `Host *` 默认继承）、`known_hosts` 及私钥类型，支持筛选、去重与批量归类导入。
- **代理与端口转发**：支持 HTTP / SOCKS5 代理（含认证），支持本地、远程与动态（SOCKS5）端口转发隧道规则。
- **本地加密保险箱**：敏感凭据通过机器特征派生的 **AES-256-GCM** 算法加密保存于本地配置文件中。

### 多标签终端与命令协作
- **多会话并行**：基于 `xterm.js` 的流畅终端体验，支持多标签页切换、断线一键重连及自定义退格/Delete 键序列。
- **命令输入栏与广播群发**：终端底部提供独立命令输入框，可随时切换为「广播」模式，将同一条命令同时发送到所有打开的终端标签页。
- **读取远端命令历史**：直接读取服务器端的历史文件（支持 Bash、Zsh、Fish、Ash、Sh、Ksh 及 Windows PowerShell `PSReadLine`），支持按来源查看、关键字搜索与 `↑` / `↓` 方向键快速回溯（完整支持 Zsh 中文字符与多行命令）。
- **快捷命令面板**：按分组保存常用命令，支持一键单发执行或批量群发至全部终端。

### 可视化 SFTP 文件管理
- **目录联动与双视图**：支持随终端 `cd` 命令自动切换底部文件目录（默认开启，可随时开关）；文件区域支持**列表视图（默认）**与**网格卡片视图**一键切换并记住偏好。
- **拖拽直传与文件夹传输**：支持将本地文件或文件夹直接拖拽至文件列表上传，也支持通过工具栏与右键菜单递归上传/下载整个目录树。
- **打包传输 (`.tar.gz`)**：支持本地压缩打包为 `.tar.gz` 上传并可选在远端自动解压清理；支持流式打包下载远端目录或文件（不在远端占用临时磁盘空间）。
- **常用文件操作**：支持新建文件夹、新建空文件、重命名、修改权限（`chmod`）、复制完整路径、远端打包与删除；若远端未启用 SFTP 子系统，自动切换为 SSH 命令行浏览模式。

### 实时监控与运维诊断
- **侧边栏实时监控**：实时展示主机 IP、系统信息摘要、运行时长与负载、CPU、内存、Swap、热门进程、网卡上下行流量曲线、延迟波动曲线与磁盘挂载空间；默认优先展示公网出口物理网卡，切换网卡即可查看独立流量曲线。
- **显卡 (GPU) 监控**：支持采集 NVIDIA（`nvidia-smi`）与 Linux AMD/DRM 显卡占用率与显存占用；默认显示显卡占用率，显存占用率可在设置中按需开启。
- **内置诊断工具**：
  - **进程管理**：查看完整进程列表、搜索筛选并终止进程。
  - **网络监控**：按进程、协议与监听端口聚合查看连接数与对端 IP 分布。
  - **路由追踪**：自动探测路径并展示各跳延迟、丢包率、地理位置及 ASN / 归属摘要。
  - **双向测速**：通过 SSH 通道进行纯内存上下行速率测试，不写入远端磁盘。

### 个性化外观与灵活布局
- **多套明暗主题**：内置 6 套 UI 颜色主题（Ocean、Breeze、Nord、Emerald、Catppuccin、Amber），每套均提供浅色与深色两套配色，支持自定义 UI 界面字体与字号。
- **终端外观定制**：支持预设纯色、自定义纯色与本地壁纸背景（含遮罩颜色/透明度、模糊度与填充方式），搭配 9 套 ANSI 配色预设或自定义 16 色调色板，动态调整且不丢失当前终端历史输出。
- **可调节布局与模块显隐**：左侧监控栏与底部面板均可拖拽调整大小并自动记忆尺寸；可在设置中自由开关边栏、底栏、命令栏以及任意监控卡片、图表和工具按钮。

---

## 快速上手

### 1. 下载安装

前往 [GitHub Releases](https://github.com/GuilingQiyu/RainShell/releases) 下载对应平台的最新版本安装包：

- **Linux (x86_64)**：`.deb`、`.rpm`、`.AppImage` 或 `.tar.gz`
- **Windows (x86_64)**：`.msi`、安装版 `.exe` 或免安装单文件便携版 `RainShell_<版本>_windows-x86_64-portable.exe`
- **macOS (Apple Silicon / Intel)**：`.dmg` 或 `.app.tar.gz`

### 2. 日常使用

1. **添加或导入主机**：在起始页点击「导入 `~/.ssh`」一键导入现有配置，或点击标题栏的连接管理图标新建分组与主机连接（双击即可打开终端标签页）。
2. **使用终端与命令协作**：
   - 终端底部的命令输入栏支持直接回车发送命令，点击右侧「历史」即可检索并填入远端服务器历史命令。
   - 切换到「广播开」可将命令同步发送到所有已打开的终端标签页。
   - 在底部「命令」标签页中创建分组与快捷命令，方便日常运维复用。
3. **管理远端文件**：
   - 在底部「文件」标签页中双击文件夹进入目录，双击文件默认下载到设定目录，右键可进行打包下载、下载到指定位置、重命名、`chmod` 或删除。
   - 直接将本地文件或文件夹拖入列表区域即可上传，或使用工具栏「传文件夹」「打包上传」。
   - 工具栏提供**列表/网格视图**切换按钮，以及**终端 `cd` 自动跟随**开关按钮。
4. **查看监控与运行诊断**：左侧边栏持续更新主机资源状态，点击「系统信息」「进程」「网络」「路由追踪」「测速」即可打开对应详情面板。
5. **自定义设置**：点击右上角齿轮图标打开设置中心，调整明暗主题、界面与终端字体、终端背景壁纸/调色板、显示模块、默认下载目录与 `cd` 跟随行为；拖拽边栏或底栏分隔条即可调整区域大小并自动保存。

---

## 从源码构建

### 1. 安装依赖

**openSUSE Tumbleweed：**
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

### 2. 开发与打包

```bash
# 安装前端依赖并启动开发模式
npm install
npm run tauri dev

# Linux 打包
NO_STRIP=true npm run tauri build -- --bundles rpm,deb,appimage

# Windows / macOS 打包
npm run tauri build
```

> **提示**：在 Linux Wayland + NVIDIA 环境下如遇 WebKitGTK DMABUF 渲染闪烁，可附带 `WEBKIT_DISABLE_DMABUF_RENDERER=1` 启动。

---

## 版本历史

各版本的变更内容与问题修复记录请查看 [Version.md](Version.md)。

## 开源许可证 (License)

本项目基于 **[GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)](https://www.gnu.org/licenses/agpl-3.0.html)** 发布，完整许可文本见根目录 [LICENSE](LICENSE) 文件。
