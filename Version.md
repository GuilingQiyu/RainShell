# RainShell 版本发布记录 (Version History)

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
