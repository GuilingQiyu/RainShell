[English](README.md) | **简体中文**

# RainShell

一款基于 **Tauri 2.0 + Rust (`russh` / `russh-sftp` / `tokio`) + React 18 + TypeScript + Tailwind CSS + xterm.js** 构建的跨平台 SSH / SFTP 与服务器运维桌面客户端，支持 **Linux、Windows、macOS**，提供一体化的多标签终端、可视化文件传输、实时资源监控与网络诊断体验。

![RainShell 界面预览](docs/rainshell.png)

## 功能特性

### 连接管理与安全存储
- **分组与多种认证**：支持文件夹分组管理主机，支持密码、私钥（含口令）与 Keyboard-Interactive 认证方式。
- **免保存临时连接**：支持不写入本地连接列表与配置文件直接发起 SSH 会话，内置完整 `ssh` 命令快捷解析（支持 `-L` / `-D` 端口转发、`-N` 仅转发模式、`-o ServerAliveInterval` / `ServerAliveCountMax` / `ExitOnForwardFailure`、`-p`、`-i` 等参数）。
- **`~/.ssh` 一键导入**：自动扫描本地 `~/.ssh`（或自定义目录）下的 `config`（含 `Include` 与 `Host *` 默认继承）、`known_hosts` 及私钥类型，支持筛选、去重与批量归类导入。
- **代理与 SSH 端口转发**：支持 HTTP / SOCKS5 代理（含认证），支持清晰的本地端口转发（`-L`，本机监听 → 远端目标）与动态 SOCKS5 转发（`-D`）规则。
- **本地加密保险箱与主机密钥校验**：敏感凭据采用 `enc:v2:`（独立 `0600` `.vault.key` + 本机特征派生）**AES-256-GCM** 加密存储；内置 **SSH TOFU 主机密钥校验**，读取 `~/.ssh/known_hosts` 校验 SHA-256 指纹并在指纹变更时高亮告警。

### 多标签终端、分屏与命令协作
- **多会话并行与高级分屏**：基于 `xterm.js` 的流畅终端体验，支持右键标签页**向右 / 向下分屏**（可新建同主机连接或从已存主机中选择），支持将其他标签页**并入当前标签页分屏**，也支持将分屏**拆分为独立标签页**（零缓冲丢失、零重连切换）。
- **垂直标签栏与分组标签页**：支持一键切换**顶部水平标签栏 / 左侧垂直标签栏**（宽度可拖拽记忆）；支持**彩色分组标签页**，可新建、归入/移出、折叠/展开分组并自动持久化。
- **终端搜索与自定义右键菜单**：支持底栏「搜终端」、右键菜单与 `Ctrl+Shift+F` 打开搜索栏（含**区分大小写 `Aa`**、**正则表达式 `.*`**、命中计数与上下跳转）；终端自定义右键菜单集成复制/粘贴/全选（基于原生跨平台剪贴板接口，兼容 Linux Wayland/X11、macOS 与 Windows）、**直接搜索选中文本**、**在浏览器中打开选中链接**、快捷分屏、清空滚屏与重置终端。
- **命令输入栏与广播群发**：终端底部提供独立命令输入框，可随时切换为「广播」模式，将同一条命令同时发送到所有打开的终端标签页。
- **读取远端命令历史**：直接读取服务器端的历史文件（支持 Bash、Zsh、Fish、Ash、Sh、Ksh 及 Windows PowerShell `PSReadLine`），支持按来源查看、关键字搜索与 `↑` / `↓` 方向键快速回溯（完整支持 Zsh 中文字符与多行命令）。
- **快捷命令面板**：按分组保存常用命令，支持关键字搜索与一键单发或批量群发至全部终端。

### 可视化 SFTP 文件管理
- **树状目录导航与历史路径**：左侧提供可折叠、可拖拽宽度的**树状目录导航**（与右侧文件区域共享缓存，自动展开祖先路径并高亮当前目录）；地址栏右侧内置带搜索过滤功能的**「历史」**按钮，可快速跳转本会话访问过的目录。
- **目录联动与双视图**：支持随终端 `cd` 命令自动切换底部文件目录（默认开启，可随时开关）；文件区域支持**列表视图（默认）**与**网格卡片视图**一键切换并记住偏好。
- **拖拽直传与文件夹传输**：支持将本地文件或文件夹直接拖拽至文件列表上传，也支持通过工具栏与右键菜单递归上传/下载整个目录树。
- **打包传输 (`.tar.gz`)**：支持本地压缩打包为 `.tar.gz` 上传并可选在远端自动解压清理；支持流式打包下载远端目录或文件（不在远端占用临时磁盘空间）。
- **常用文件操作**：支持新建文件夹、新建空文件、重命名、修改权限（`chmod`）、复制完整路径、远端打包与删除；若远端未启用 SFTP 子系统，自动切换为 SSH 命令行浏览模式。

### 实时监控与运维诊断
- **侧边栏实时监控**：默认每 **2.0 秒** 刷新一次（可在设置中通过拉条按 `0.5s–10.0s` 调节），实时展示主机 IP、系统信息摘要、运行时长与负载、CPU、内存、Swap、热门进程、网卡上下行流量曲线、延迟波动曲线与磁盘挂载空间；默认优先展示公网出口物理网卡，切换网卡即可查看独立流量曲线。
- **显卡 (GPU) 监控**：支持采集 NVIDIA（`nvidia-smi`）与 Linux AMD/DRM 显卡占用率与显存占用；默认显示显卡占用率，显存占用率可在设置中按需开启。
- **内置诊断工具**：
  - **进程管理**：查看完整进程列表、搜索筛选并终止进程。
  - **网络监控**：按进程、协议与监听端口聚合查看连接数与对端 IP 分布。
  - **路由追踪**：支持指定本机出口网卡（如绕过虚拟/TUN 网卡）并在权限受限时按需弹框提权（`pkexec` / 免密 `sudo` 或 macOS 管理员授权），展示各跳延迟、丢包率、地理位置及 ASN / 归属摘要。
  - **双向测速**：通过 SSH 通道进行纯内存不可压缩随机流上下行速率测试，支持取消与超时控制，不写入远端磁盘。

### 个性化外观、多语言与更新
- **多语言国际化 (i18n)**：内置**简体中文 (`zh_CN`)** 与 **English (`en_US`)**，可在设置中随时切换；默认**跟随系统语言**（系统为中文时使用简体中文，其他语言自动使用英文）。
- **多套明暗主题与全局 GUI 缩放**：内置 6 套 UI 颜色主题（Ocean、Breeze、Nord、Emerald、Catppuccin、Amber），每套均提供浅色与深色两套配色，支持自定义 UI 界面字体、字号与 `75%–200%` 原生界面缩放。
- **终端外观定制**：支持预设纯色、自定义纯色与本地壁纸背景（含遮罩颜色/透明度、模糊度与填充方式），搭配 9 套 ANSI 配色预设或自定义 16 色调色板，动态调整且不丢失当前终端历史输出。
- **可调节布局与模块显隐**：左侧监控栏、垂直标签栏、SFTP 目录树与底部面板均可拖拽调整大小并自动记忆尺寸；可在设置中自由开关边栏、底栏、命令栏以及任意监控卡片、图表和工具按钮。
- **关于与在线检查更新**：设置中心「关于」页展示版本信息、许可与项目地址，支持一键向 GitHub Releases 检查更新并查看更新日志预览与下载直链。

---

## 快速上手

### 1. 下载安装

前往 [GitHub Releases](https://github.com/GuilingQiyu/RainShell/releases) 下载对应平台的最新版本安装包：

- **Linux (x86_64)**：`.deb`、`.rpm`、`.AppImage` 或 `.tar.gz`
- **Windows (x86_64)**：`.msi`、安装版 `.exe` 或免安装单文件便携版 `RainShell_<版本>_windows-x86_64-portable.exe`
- **macOS (Apple Silicon / Intel)**：`.dmg` 或 `.app.tar.gz`

### 2. 日常使用

1. **添加或导入主机**：在起始页点击「导入 `~/.ssh`」一键导入现有配置，或点击标题栏的连接管理图标新建分组与主机连接（双击即可打开终端标签页）。
2. **使用终端、分屏与命令协作**：
   - **右键标签页**可向右/向下分屏、将其他标签页并入当前分屏、管理彩色分组或切换为左侧垂直标签栏。
   - **右键终端**可使用自定义菜单进行复制/粘贴/全选、搜索终端内容、直接搜索当前选中文本、快捷分屏、清空滚屏或重置终端（也可使用 `Ctrl+Shift+C` / `Ctrl+Shift+V` / `Ctrl+Shift+F`）。
   - 终端底部的命令输入栏支持直接回车发送命令，点击右侧「搜终端」可搜索输出，「历史」可检索并填入远端服务器历史命令；切换到「广播开」可同步发送至全部终端标签页。
   - 在底部「命令」标签页中创建分组与快捷命令，支持实时搜索与一键复用。
3. **管理远端文件**：
   - 在底部「文件」标签页左侧可使用**树状目录导航**快速切换路径，地址栏右侧点击「历史」可搜索并跳转本会话已访问的目录。
   - 双击文件夹进入目录，双击文件默认下载到设定目录，右键可进行打包下载、下载到指定位置、重命名、`chmod` 或删除；直接将本地文件或文件夹拖入列表区域即可上传。
   - 工具栏提供**目录树开关**、**列表/网格视图**切换以及**终端 `cd` 自动跟随**开关按钮。
4. **查看监控与运行诊断**：左侧边栏持续更新主机资源状态，点击「系统信息」「进程」「网络」「路由追踪」「测速」即可打开对应详情面板；路由追踪页面支持选择本机出口网卡与按需提权追踪。
5. **自定义设置与检查更新**：点击右上角齿轮图标打开设置中心，切换**界面语言**、明暗主题、界面与终端字体、**GUI 全局缩放**、垂直/水平标签栏、终端背景壁纸/调色板、显示模块与默认下载目录；在「关于」标签页可一键检查新版本。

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

各版本的变更内容与问题修复记录请查看 [Version.zh-CN.md](Version.zh-CN.md)（[English Changelog](Version.md)）。

## 开源许可证 (License)

本项目基于 **[GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)](https://www.gnu.org/licenses/agpl-3.0.html)** 发布，完整许可文本见根目录 [LICENSE](LICENSE) 文件。
