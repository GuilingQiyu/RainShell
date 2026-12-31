[English](Version.md) | **简体中文**

# RainShell 版本发布记录 (Version History)

## v0.4.0 (2026-12-31)

### 新增特性
- **全界面国际化 (i18n) 支持 (`src/i18n/` + `models/settings.rs` + `ThemeSettingsTab.tsx`)**：
  - 构建轻量级、零外部依赖、编译期类型安全的 React i18n 框架，初步完整支持**简体中文 (`zh_CN`)** 与 **English (`en_US`)**，覆盖标题栏、垂直标签栏、起始页、设置中心、终端与右键菜单、SFTP 文件面板、监控边栏、进程/网络/路由/测速诊断页、连接管理器、临时连接、SSH 导入、模态对话框及原生文件选择框。
  - 在「设置 → 外观与语言」顶部新增**界面语言**切换项（跟随系统（默认）、`简体中文 (zh_CN)`、`English (en_US)`），设置持久化至 `AppSettings.language`。
  - 默认选项为**跟随系统**：启动时自动依据操作系统/WebView 语言选择界面语言，中文环境使用简体中文，其他语言自动使用英文。
- **中英文双语文档 (`README.md` / `README.zh-CN.md`, `Version.md` / `Version.zh-CN.md`)**：
  - 提供完整的英文版与简体中文版 `README` 及 `Version` 更新日志，默认以英文版作为仓库主页，并在文档左上角提供中英文一键跳转链接。

### 问题修复
- **SFTP 文件右键菜单自适应展开方向与点击外部关闭 (`SftpPanel.tsx`)**：
  - 当右键点击靠近窗口底部（或右侧）导致向下展开空间不足时，右键菜单自动翻转为向上（或向左）展开，避免底部菜单项被窗口裁切。
  - 修复点击菜单外部无法关闭、必须点选功能项的问题：通过全局捕获阶段 `mousedown`、`Esc` 按键及窗口失焦/缩放监听，点击任意空白处、其他文件行或面板外部均可立即取消展开。
- **国际化细节修复 (`MonitorSidebar.tsx` + `SshImportModal.tsx`)**：
  - 本地化运行时长展示文本，并在切换界面语言时同步更新 SSH 导入弹窗的默认新建文件夹名称。

---

## v0.3.2 (2026-12-28)

### 新增特性与体验优化
- **SSH 端口转发主客体表述重构 (`ConnectionEditModal.tsx`)**：
  - 将连接配置中的「隧道」页签统一更名为**「SSH 端口转发」**。
  - 明确每条转发规则的主客体流向：区分**本地转发 (`-L`)：本机 → 远端目标**与**动态代理 (`-D`)：本机 SOCKS5 → 经由远端访问**，标注「本机监听地址 / 本机端口 → 远端可见目标主机 / 远端目标端口」并在规则卡片底部展示实时流量方向摘要。
- **临时连接支持完整 OpenSSH 命令行解析与 `-N` 仅转发会话 (`QuickConnectModal.tsx` + `models/connection.rs` + `ssh/session.rs`)**：
  - 升级临时连接快捷解析器，完整支持解析形如 `ssh -N -L 9091:127.0.0.1:9091 -o ServerAliveInterval=60 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes uscno.glqyu.cn` 的命令（含多条 `-L` / `-D`、IPv6 `[::1]`、`-g`/`GatewayPorts`、`-N` / 组合短参、`-o` 各类选项及跳过无关参数值）；当目标主机/别名匹配已有连接时自动复用其端口与认证默认值（仍以临时会话运行，不修改原配置）。
  - 后端正式支持 `noShell`（`-N` 仅端口转发模式，免开远端 PTY 并在终端页展示已生效的转发规则与状态提示）、`keepaliveMax`（`ServerAliveCountMax`）与 `exitOnForwardFailure`（`ExitOnForwardFailure=yes`，端口绑定失败立即中止并报错）。

### 构建与发布优化
- **CI / Release 耗时与额度压缩 (`Cargo.toml` + `release.yml` + `ci.yml`)**：
  - Release Profile 切换为并行 `ThinLTO` + `codegen-units = 8`；前端 `dist/` 在 `prepare` 阶段仅构建一次并复用；macOS 合并至单台 `macos-26-intel` 构建 `x86_64` 与 `aarch64` 双架构；对齐 `Swatinem/rust-cache@v2` `shared-key` 与 `paths-ignore` / 发版提交防重复触发保护。

---

## v0.3.1 (2026-12-24)

### 新增特性与体验优化
- **状态监控默认 2s 刷新与设置拉条调节 (`models/settings.rs` + `BehaviorSettingsTab.tsx` + `useMetricsPolling.ts` + `ProcessTab.tsx` + `NetworkTab.tsx`)**：
  - 将左侧状态监控边栏、进程监控与网络监控的默认刷新间隔统一调整为 **2.0 秒**（原 2.5s / 4.0s）。
  - 在「设置 → 行为与传输」顶部新增**状态监控更新速度**滑块（`0.5s – 10.0s`，步进 `0.5s`）与快捷档位按钮（`0.5s` / `1s` / `2s` / `3s` / `5s` / `10s`），保存后即时生效并持久化。
- **免保存临时 SSH 连接 (`lib.rs` + `QuickConnectModal.tsx` + `StartPage.tsx` + `TitleBar.tsx` + `ConnectionManagerModal.tsx`)**：
  - 新增后端免持久化连接命令 `ssh_connect_ephemeral` 与「临时 SSH 连接」弹窗，支持不写入本地连接列表与 `store.json` 的情况下直接连接主机。
  - 弹窗顶部支持一行式快捷解析（如 `user@host:port`、`ssh -p 2222 -i ~/.ssh/id_ed25519 root@1.2.3.4`、`[ipv6]:2222`），并支持密码/公钥/键盘交互认证与可选代理；在起始页、标题栏及连接管理器工具栏均提供快捷入口，临时会话同样支持断线重连与分屏。

### 性能优化
- **高 RTT 链路全面提速 (`ssh/probe_shell.rs` + `ssh/sftp/fast_list.rs` + `monitor/metrics/latency.rs` + `SftpPanel.tsx`)**：
  - **持久非交互探针通道池 (`ProbeShellPool`)**：复用长驻 `/bin/sh -s` 通道执行监控探针、进程/网络诊断、远端命令历史与文件操作，省去每次 `channel_open_session` 的额外 1 RTT 开销（将面板刷新从 2 RTT 压降至 1 RTT），并支持非 POSIX 远端无感回退。
  - **1-RTT 高速目录列举 (`fast_list.rs`)**：POSIX 远端优先使用 GNU `find -maxdepth 1 -printf`（回退 Python3 `os.scandir` / `ls -la`）NUL 分隔单次往返拉取完整目录元数据，并正确识别指向目录的符号链接，消除 `russh-sftp` 在高 RTT 下多轮串行 `OPENDIR`/`READDIR`/`CLOSE` 导致的数秒卡顿。
  - **目录树祖先并行展开 & 延迟探测退避**：`SftpPanel` 祖先路径展开改为 `Promise.all` 并行加载并加入防乱序请求序号保护；延迟探测在持久探针通道上直接执行 1-RTT 回显测速，并为禁 Ping 主机增加 ICMP 自动退避。

### 问题修复
- **修复终端内链接点击无法跳转 (`terminalRegistry.ts` + `TerminalContextMenu.tsx`)**：
  - 为 `WebLinksAddon` 与 xterm OSC 8 `linkHandler` 绑定安全外部链接回调（严格校验 `http:` / `https:` / `mailto:` 协议），改用 `@tauri-apps/plugin-opener` 拉起系统默认浏览器，替代在 Tauri 单窗口 WebView 下失效的 `window.open()`。
  - 终端右键菜单新增：当选中单行合法 `http://` 或 `https://` 链接时直接提供「在浏览器中打开链接」。

---

## v0.3.0 (2026-12-21)

### 新增特性与重大升级
- **标签页分屏、跨标签合并、垂直标签栏与分组标签页 (`components/tabs/` + `components/terminal/`)**：
  - 支持右键标签页**向右 / 向下分屏**（可新建同主机连接，也可直接从已存主机列表中选择打开）。
  - 支持将另一个已打开的标签页直接**并入当前活动标签页作为分屏**，也支持将任意分屏**拆分为独立标签页**；基于持久化 xterm 实例注册表 (`terminalRegistry.ts`) 实现零缓冲丢失、零重连切换。
  - 支持在顶部栏或「设置 → 外观与主题」一键切换**顶部水平标签栏 / 左侧垂直标签栏**（宽度可拖拽记忆）。
  - 支持**彩色分组标签页**：可新建分组、归入/移出分组、折叠/展开分组及右键解散分组，分组结构自动持久化。
- **SFTP 左侧树状目录导航与访问历史搜索 (`components/sftp/`)**：
  - 在底部文件面板左侧新增可拖拽宽度的**树状目录导航**（`SftpDirectoryTree.tsx`），与右侧文件列表/网格共用缓存，进入深层目录时自动展开祖先路径并高亮当前目录。
  - 地址栏右侧新增带搜索过滤功能的**「历史」**按钮，可快速检索并跳转本会话已访问的远端路径。
- **设置中心新增「关于」页与在线检查更新 (`updater.rs` + `AboutSettingsTab.tsx`)**：
  - 新增「关于」标签页，展示 RainShell 简介、技术栈、GNU AGPL-3.0+ 许可与 GitHub 项目地址（支持一键打开与复制）。
  - 支持一键向 GitHub Releases 检查更新，展示最新版本状态、更新日志预览与下载直链。
- **GUI 界面全局缩放调节 (`SettingsModal` + `App.tsx` + `lib.rs`)**：
  - 支持在「设置 → 外观与主题」中按 `75%–200%`（步进 `5%` 与常用快捷档位）调节原生 WebView 缩放比例并自动记忆，启动即生效；同步为各模态弹窗补充自适应视口边界以适配高倍缩放。
- **路由追踪支持指定出口网卡与按需提权 (`monitor/traceroute.rs` + `TracerouteTab.tsx`)**：
  - 新增本地网卡枚举与下拉选择（自动标出默认路由与虚拟/TUN 网卡），Linux 自动补充 `/usr/sbin` 与 `/sbin` 寻址路径。
  - 当绑定网卡或 raw socket 遇到权限限制或全星号超时时，自动弹出提权确认框；授权后通过 `pkexec`（Polkit）/ 免密 `sudo`（Linux）或管理员提示（macOS）执行提权 ICMP 追踪。
- **终端内容与历史命令搜索增强 (`TerminalSearchBar.tsx` + `TerminalContextMenu.tsx` + `CommandInputBar.tsx` + `QuickCommandsPanel.tsx`)**：
  - 终端底部命令栏新增显式「搜终端」按钮（同时支持 `Ctrl+Shift+F`），终端输出搜索栏支持**区分大小写 (`Aa`)**、**正则表达式 (`.*`)**、命中计数与上下跳转。
  - 新增**终端自定义右键菜单**（`TerminalContextMenu.tsx`）：支持复制/粘贴/全选（基于 Rust 端原生剪贴板接口兼容 Linux Wayland/X11、macOS 与 Windows，并联动 `Ctrl+Shift+C/V/F`）、右键直接**搜索终端内容**或**搜索当前选中文本**、快捷向右/向下分屏、拆分为独立标签页、清空滚屏与重置终端；同时修复模块化拆分遗漏 `@xterm/xterm/css/xterm.css` 导致的终端渲染错位。
  - 服务器历史命令弹窗强化搜索框与清空/匹配计数；快捷命令面板新增实时关键字搜索。

### 安全加固与问题修复
- **SSH 主机密钥 TOFU 校验与 `known_hosts` 集成 (`ssh/known_hosts.rs` + `HostKeyVerifyModal.tsx`)**：读取 `~/.ssh/known_hosts` 校验 SHA-256 指纹，首次连接支持信任/写入/拒绝，指纹变更时高亮提示中间人风险。
- **本地凭据保险箱升级与最小化 CSP (`storage.rs` + `tauri.conf.json`)**：升级 `enc:v2:`（独立 `0600` `.vault.key` + 本机指纹），使用进程锁 + `create_new(true)` 原子创建避免并发竞态，`store.json` 原子写入并强制 `0600`；解密失败顶部可见告警；CSP 收敛为最小可用策略。
- **SFTP 防注入与非测试 `unwrap()` 清零 (`ssh/sftp/` + `monitor/network.rs` + `monitor/traceroute.rs`)**：移除 `tar` 命令中的嵌套命令替换并统一补齐 `--` 参数结束符。
- **双向测速取消/超时/随机流 & 网络监控回退修复 (`monitor/speedtest.rs` + `monitor/network.rs`)**：测速支持取消、60s 超时与不可压缩随机流；显式区分 `ss`、`netstat` 与 `/proc/net/tcp` 解析布局并改为串行防重叠轮询。
- **修复传输面板「打开下载目录」无效 (`lib.rs` + `TransferPopover.tsx`)**：新增后端 `open_local_folder` 命令处理 `~` 展开与自动创建目录，并显示错误提示。
- **桌面菜单分类注册 (`tauri.conf.json`)**：配置 `"category": "DeveloperTool"`，在 KDE/GNOME（`Categories=Development;`）及 macOS 自动归入「开发工具」。

### 工程化重构
- **前后端超大单体文件模块化拆分**：
  - 后端：`models.rs` → `models/{mod,connection,settings,diagnostics}.rs`；`ssh/sftp.rs` → `ssh/sftp/{mod,transfer,archive,path_utils}.rs`；`ssh/import.rs` → `ssh/import/{mod,config_parser,known_hosts_parser}.rs`；`ssh/session.rs` 抽离 `ssh/tunnel_proxy.rs`；`monitor/metrics.rs` → `monitor/metrics/{mod,latency,parsers}.rs`。
  - 前端：`TerminalTab.tsx` → `components/terminal/*`（含持久化注册表与分屏工作区）；`TitleBar.tsx` → `components/tabs/*`（含右键菜单与垂直标签栏）；`SftpPanel.tsx` → `components/sftp/*`；`SettingsModal.tsx` → `components/settings/*`；`ConnectionManagerModal.tsx` → `components/connection/*`；`App.tsx` 抽离 `hooks/useMetricsPolling.ts` 与 `hooks/usePanelResize.ts`。

---

## v0.2.1 (2026-12-20)

### 性能优化与监控减负
- **消除进程列表采集的子进程风暴 (`monitor/process.rs`)**：
  - 移除原先对前 120 个进程逐行执行 `while read ... $(readlink -f "/proc/$pid/exe")` 的 Shell 循环，改为单次 `ps` 结合单次批量 `stat -c '%n\t%N'`（回退 `ls -ld`）一次性解析全部可执行文件路径，将每轮 120+ 次子进程 `fork/exec` 降至 2~3 次，大幅消除远端 CPU 瞬时毛刺。
- **过滤监控探针自采样虚高 (`monitor/process.rs` + `monitor/metrics.rs`)**：
  - 在进程列表与侧边栏热门进程采集中自动排除当前探针 Shell（`$$` / `$PPID`）及本次短命 `ps` / `awk` 子进程自身，避免刚启动几十毫秒的采样进程因 `ps` 的 `CPU 时间 / 存活时长` 算法被放大为高占用刷榜。
- **按需与串行防重叠轮询 (`App.tsx` + `ProcessTab.tsx` + `lib.rs`)**：
  - 进程标签页与侧边栏监控均由固定 `setInterval` 改为“上一轮请求完成后再延时调度下一轮”，并在窗口最小化或后台隐藏（`document.hidden`）时自动暂停轮询。
  - 后端根据设置中的展示项开关动态裁剪探针脚本：隐藏左侧边栏时完全停止远程监控轮询；关闭「热门进程」「GPU」或「磁盘空间」模块时自动跳过对应的 `ps`、`nvidia-smi` 或 `df` 采集命令。

### 构建与发布优化
- **Release 日志自动追加当前中版本（`major.minor`）全部小版本记录 (`scripts/extract-changelog.mjs`)**：
  - 发布 `vX.Y.Z` 时自动从 `Version.md` 聚合自 `vX.Y.0` 以来的全部小版本更新日志（按版本号倒序排列，例如发布 `v0.2.1` 时同时附带 `v0.2.0` 的完整更新说明），方便跨小版本升级的用户一眼了解整个中版本的完整演进。

---

## v0.2.0 (2026-12-20)

### 新增特性与体验升级
- **全局设置中心与多套明暗主题 (`SettingsModal.tsx` + `src/themes/presets.ts`)**：
  - 新增四分页设置中心（外观与主题 / 终端与背景 / 界面展示项 / 行为与传输），并修复未保存状态下因后台监控轮询导致当前选择项自动跳回已保存设置的问题。
  - 内置 6 套 UI 颜色主题（Ocean、Breeze、Nord、Emerald、Catppuccin、Amber），每套均提供浅色与深色两套完整配色，支持自定义 UI 界面字体与字号。
  - 参考 Konsole 的终端背景与色彩系统：支持预设纯色、自定义纯色与本地壁纸背景（含遮罩颜色/透明度、模糊度与填充方式，配置仅保存文件路径），搭配 9 套 ANSI 配色预设或自定义 16 色调色板，动态热更新且不丢失终端历史缓冲。
  - 支持按模块自由开关边栏、底栏、命令栏及各项监控卡片/图表/快捷工具，完整向下兼容旧版配置文件。
- **可调节边栏与底栏布局 (`App.tsx`)**：
  - 左侧监控栏（`190px–420px`）与底部面板（最小 `140px`，保证终端区域高度 `>= 160px`）支持拖拽分隔条实时调整大小并自动持久化，设置内支持一键恢复默认尺寸。
- **SFTP 双击目录提速、终端 `cd` 自动跟随与列表/网格视图 (`session.rs` + `sftp.rs` + `SftpPanel.tsx`)**：
  - **目录访问提速**：直连与代理 TCP 连接启用 `TCP_NODELAY`；SSH `Handle` 改为无锁 `Arc` 消除与 2.5s 监控采样的锁竞争；连接后后台异步预热并持久化复用 `browse_sftp` 会话（`mkdir`/`rename` 同步复用）；干净的非符号链接绝对路径跳过 `canonicalize` 额外往返；前端增加按会话隔离的目录缓存实现重访/返回上级瞬显。
  - **终端 `cd` 目录联动**：通过 OSC 7、OSC 0/2 与 `cd` 命令回退解析自动同步切换底部 SFTP 目录（支持相对路径、`..`、`-`、`~`），默认开启，可在设置或工具栏快捷开关。
  - **列表 / 网格双视图**：文件面板支持**列表视图（默认）**与**网格卡片视图**一键切换并持久化偏好。
- **显卡 (GPU) 与显存占用监控 (`monitor/metrics.rs` + `MonitorSidebar.tsx`)**：
  - 新增 GPU 监控采集，优先读取 NVIDIA (`nvidia-smi`)，回退读取 Linux AMD/DRM (`/sys/class/drm/card*/device`) 显卡利用率与显存占用；默认开启显卡占用率显示，可在设置中自由开关显卡占用率与显存占用率。
- **读取远端服务器命令历史 (`ssh/history.rs` + `TerminalTab.tsx`)**：
  - 终端底部命令栏「历史」改为直接读取远端服务器历史文件（支持 `$HISTFILE`、`.zsh_history`、`.zhistory`、`.bash_history`、`fish_history`、`.ash_history`、`.sh_history`、`.ksh_history`、`.mksh_history` 及 Windows PowerShell `PSReadLine` 回退），支持 Bash 时间戳过滤、Zsh 扩展格式/多行续行与 Zsh metafied UTF-8 中文逆解码、Fish 历史解析、关键字搜索及 `↑`/`↓` 键快速调用。

### 构建与发布优化
- **Windows 便携包产物优化 (`.github/workflows/release.yml`)**：
  - GitHub Release 中的 Windows 便携版改为直接输出单文件 `RainShell_<tag>_windows-x86_64-portable.exe`，移除多层嵌套目录压缩结构，下载即可直接运行。

---

## v0.1.2 (2026-12-18)

### 新增特性
- **`~/.ssh` 配置与密钥智能导入 (`ssh/import.rs` + `SshImportModal.tsx`)**：
  - 支持一键扫描 `~/.ssh`（或自定义目录）下的 `config`（含 `Include` 子配置文件与 `Host *` 默认继承）、`known_hosts`（非哈希条目与 `[host]:port` 解析）及本地私钥文件（仅检测协议头标识，不存储私钥明文）。
  - 自动映射 `HostName`、`Port`、`User`、`IdentityFile`、`ServerAliveInterval`、`LocalForward` / `DynamicForward` 隧道及 `ProxyCommand` 代理规则，支持去重合并、按来源筛选、批量归属文件夹与覆盖用户/私钥配置。
- **全面 Windows 与 macOS 跨平台支持 (`platform.rs` + `TitleBar.tsx`)**：
  - **macOS 适配**：自拟标题栏在 macOS 上自动渲染左置红黄绿三色交通灯窗口按钮；通过 `ioreg` 读取 `IOPlatformUUID` 派生本地加密保险箱密钥；修复 BSD `ping -W` 毫秒参数差异与 `.app` 环境下 `PATH` 寻址；包标识符调整为 `cn.rainshell.desktop`。
  - **Windows 适配**：所有后台命令（`ping.exe`、`tracert.exe`、`reg`）启用 `CREATE_NO_WINDOW` 隐藏控制台闪烁；通过注册表 `MachineGuid` 派生本地密钥；新增 `tracert -d` 路由追踪解析器；支持 `~\` 路径展开与 Windows 反斜杠文件名显示；补充跨平台等宽字体栈（Cascadia Mono / SF Mono / Menlo / Consolas）。
- **GitHub Actions CI 与全平台自动 Release 发布 (`.github/workflows/`)**：
  - 新增 Linux / Windows / macOS 三端 CI 构建与 `cargo test` 校验流水线 (`ci.yml`)。
  - 新增基于 `v*` 标签触发的跨平台打包与 Release 自动发布工作流 (`release.yml`)，自动运行 `scripts/extract-changelog.mjs` 从 `Version.md` 提取对应版本的更新日志写入 Release 页面，并附带 `SHA256SUMS.txt` 校验文件。
- **规范化 `.gitignore`**：补全 Node / Vite / Rust / Tauri / 多平台安装包 / 敏感凭据与密钥 / 主流 IDE 及系统临时文件的忽略规则。

---

## v0.1.1 (2026-12-18)

### 新增特性与界面升级
- **自拟无边框标题栏 (`TitleBar.tsx`)**：取消系统原生标题栏 (`decorations: false`)，集成 RainShell 品牌标识、连接管理器入口、多会话标签页、拖拽移动、双击最大化/还原、四周缩放热区及最小化/最大化/关闭控制按钮。
- **全新 RainShell 矢量 Logo 与全套图标 (`public/logo.svg`, `src-tauri/icons/`)**：以深海夜空圆角基底结合发光终端提示符 `>_` 与斜向雨滴数据流线条设计品牌图标，并重新生成 Linux / Windows / macOS 全尺寸图标集。
- **SFTP 文件夹直传与打包传输 (`sftp.rs` + `SftpPanel.tsx`)**：
  - **直接上传 / 下载文件夹**：支持通过工具栏按钮、右键菜单或系统文件管理器拖拽直接递归上传与下载整个目录树，不再报错 `os error 21 (是一个目录)`。
  - **打包上传 / 打包下载 (`.tar.gz`)**：引入纯 Rust `tar` + `flate2` 在本地临时打包上传（支持勾选上传后远端自动解压并清理压缩包），并支持通过 SSH Exec 管道流式 `tar -czf -` 打包下载远端目录或文件（远端零临时磁盘占用）。
- **统一应用内模态对话框 (`DialogProvider.tsx`)**：全面替换全部原生 `window.prompt` 与 `window.confirm` 弹窗（新建文件夹、新建文件、重命名、权限修改、删除确认、命令分组、结束进程等），统一深浅色主题风格与快捷键交互。
- **GNU AGPL-3.0 许可证**：新增 [LICENSE](LICENSE) 文件，正式采用 **GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`)**，并在侧边栏底部与起始页提供可点击的官方许可链接；清理旧版中的多余宣传性表述。

### 性能优化
- **高 RTT 链路全面提速 (`ssh/probe_shell.rs` + `ssh/sftp/fast_list.rs` + `monitor/metrics/latency.rs` + `SftpPanel.tsx`)**：
  - **持久非交互探针通道池 (`ProbeShellPool`)**：复用长驻 `/bin/sh -s` 通道执行监控探针、进程/网络诊断、远端命令历史与文件操作，省去每次 `channel_open_session` 的额外 1 RTT 开销（将面板刷新从 2 RTT 压降至 1 RTT），并支持非 POSIX 远端无感回退。
  - **1-RTT 高速目录列举 (`fast_list.rs`)**：POSIX 远端优先使用 GNU `find -maxdepth 1 -printf`（回退 Python3 `os.scandir` / `ls -la`）NUL 分隔单次往返拉取完整目录元数据，并正确识别指向目录的符号链接，消除 `russh-sftp` 在高 RTT 下多轮串行 `OPENDIR`/`READDIR`/`CLOSE` 导致的数秒卡顿。
  - **目录树祖先并行展开 & 延迟探测退避**：`SftpPanel` 祖先路径展开改为 `Promise.all` 并行加载并加入防乱序请求序号保护；延迟探测在持久探针通道上直接执行 1-RTT 回显测速，并为禁 Ping 主机增加 ICMP 自动退避。

### 问题修复与监控优化
- **修复左侧网络流量图与本机延迟图始终为底边直线问题**：
  - 后端采集默认路由出口 (`ip -o route show default`) 与全局 IP (`ip -o addr show scope global`)，自动将公网/主出口物理网卡优先排在首位（跳过 `docker0`、`br-*`、`veth*`、`tun*` 等虚拟网卡）。
  - 前端 `App.tsx` 按会话与网卡名分别记录历史流量序列 (`netHistoryByNic`)，切换下拉网卡即可实时绘制该网卡的上行/下行双曲线面积图。
  - 修复中文环境 (`LANG=zh_CN.UTF-8`) 下 `ping` 输出 `时间=xx 毫秒` 导致正则失效的问题（固定 `LC_ALL=C`）；针对本地代理 / Mihomo TUN 透明劫持造成 TCP 握手误报 `0.5 ms` 的情况，新增端到端 SSH 通道 RTT 探测 (`SSH`)；延迟图改用动态自适应纵轴区间，消除被固定刻度压成直线的问题。
- **终端与会话健壮性**：修复新建连接握手竞态、多标签页 SFTP 拖拽重复上传、UTF-8 跨包截断乱码、`~` 本地路径展开、代理密码加密存储、HTTP 代理 Basic 认证及动态 SOCKS5 隧道转发。

---

## v0.1.0 (2026-12-04)

- 完成基于 Tauri 2.0 + Rust (`russh` / `russh-sftp` / `tokio`) + React 18 + TypeScript + xterm.js 的基础框架搭建。
- 实现连接管理器、AES-256-GCM 本地凭据加密、终端标签页、命令广播栏、快捷命令面板、SFTP 文件浏览/上传/下载及 SSH Exec 降级浏览模式。
- 实现服务器实时监控侧边栏、系统详细信息、进程管理、基于 `ss -tunapH` 的网络套接字聚合监控、路由追踪（`mtr` / `traceroute` / `tracepath` + GeoIP/RDAP）及 SSH 双向纯内存测速。
