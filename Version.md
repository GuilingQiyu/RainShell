# RainShell 版本发布记录 (Version History)

## v0.2.2 (2026-12-21)

### 安全加固
- **SSH 主机密钥 TOFU 校验与 `known_hosts` 集成 (`ssh/known_hosts.rs` + `ssh/session.rs` + `HostKeyVerifyModal.tsx`)**：
  - 移除原先 `check_server_key` 无条件返回 `Ok(true)` 的实现，改为读取 `~/.ssh/known_hosts` 比对主机公钥 SHA-256 指纹。
  - 首次连接未知主机时弹出交互式确认框，支持「仅本次信任 / 信任并写入 known_hosts / 拒绝连接」；检测到主机指纹变更时以高危红色警示展示新旧指纹差异，防范中间人攻击（MITM）。
- **本地凭据保险箱升级、并发安全与解密失败可观测 (`storage.rs` + `App.tsx`)**：
  - 引入 `enc:v2:` 加密格式，使用 `~/.config/rainshell/.vault.key`（`0600` 权限独立随机 32 字节密钥）混合本机指纹派生 AES-256-GCM 密钥，并向下兼容自动迁移旧版 `enc:v1:` 密文；创建 `.vault.key` 使用进程锁 + 原子 `create_new(true)` 消除并发覆盖竞态，单元测试完全隔离在临时目录中。
  - `store.json` 改为临时文件原子写入并强制设置 Unix `0600` 权限；解密失败时不再静默清空，改为在界面顶部展示明确的凭据解密告警条。
- **最小化 Tauri CSP (`tauri.conf.json`)**：
  - 将 `"csp": null` 收敛为最小可用策略（放行 `'self'`、内联样式、终端壁纸 `data:`/`blob:`/`asset:` 及 `http://ipc.localhost` / `https://ipc.localhost`）。
- **SFTP 远端命令防注入与非测试 `unwrap()` 清零 (`ssh/sftp.rs` + `monitor/network.rs` + `monitor/traceroute.rs`)**：
  - 移除 `sftp.rs` 中 `tar` 分支的 `$(dirname ...)` / `$(basename ...)` 嵌套命令替换，改为 Rust 侧拆分父目录与文件名，并为 `tar`/`rm`/`mv`/`chmod`/`mkdir`/`touch` 统一补充 `--` 防止以 `-` 开头或含空格路径导致的选项注入。
  - 清除全部非测试 Rust 代码中的 `.unwrap()` 调用，统一改为可恢复的错误传播。

### 缺陷修复与体验优化
- **双向测速支持取消、超时保护与不可压缩流 (`monitor/speedtest.rs` + `SpeedTestModal.tsx`)**：
  - 新增 `SpeedTestRegistry` 与 `cancel_speed_test` 命令，支持在弹窗点击「停止测速」或关闭窗口时立即中止远端流，并为上传/下载阶段增加 60 秒超时保护。
  - 下载阶段优先使用 `openssl rand` / `/dev/urandom`、上传阶段使用随机填充块以避免压缩链路导致测速虚高；上传 `eof()` 后等待服务端通道关闭再结算真实链路吞吐。
- **网络监控 `netstat` / `/proc/net/tcp` 回退解析修复与轮询优化 (`monitor/network.rs` + `NetworkTab.tsx`)**：
  - 通过显式分段标记区分 `ss`、`netstat` 与 `/proc/net/tcp` 输出格式，修复触发 `netstat` 回退时的列解析错位，移除恒为 `0` 的冗余流量字段，并改为串行防重叠 + 后台自动暂停轮询。
- **终端内置输出搜索 (`TerminalTab.tsx`)**：
  - 新增零外部依赖的 `Ctrl+Shift+F` 终端缓冲区搜索栏，支持命中计数、上下跳转（`Enter` / `Shift+Enter`）与自动滚动高亮。
- **新增 GUI 界面全局缩放调节 (`SettingsModal.tsx` + `App.tsx` + `lib.rs`)**：
  - 支持在「设置 → 外观与主题」中按 `75%–200%`（步进 `5%` 与常用快捷档位）调节全局原生 WebView 缩放比例并自动记忆，启动即生效，同时为各模态弹窗补充自适应视口边界以适配高倍缩放。
- **修复传输面板「打开下载目录」无效 (`lib.rs` + `TransferPopover.tsx`)**：
  - 新增后端 `open_local_folder` 命令处理 `~` 路径展开、自动创建缺失下载目录并通过系统文件管理器打开，修复前端受 `opener:default` 默认权限限制导致点击无响应的问题，并增加异常提示。
- **桌面菜单分类注册 (`tauri.conf.json`)**：
  - 配置 `"category": "DeveloperTool"`，在 KDE / GNOME 等 Linux 桌面环境（`Categories=Development;`）及 macOS 中自动归入「开发工具」分类。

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
