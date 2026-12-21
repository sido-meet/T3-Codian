# 23 — R6 上手事实核查：T3 Code 安装、Agent 登录、协议 v2 与自检

- 日期：2026-12-20 · 分支：`feat/autonomous-dev` · 证据等级：**[亲自验证]** / [源码确认] / [文档描述] / [推测]
- 方法/来源：`gh api` 只读读取 `pingdotgg/t3code`（`main@289a4471b9adc55fdc885f0c81d8733240dc94d3`；标签 `v0.1.17`、`v0.1.18-nightly.20261220.6504`；上游 README/`docs/user/install.md` 在 v0.1.17 与 main 经 `diff` 无差异）；本机只读 CLI 帮助与 HTTP 探测；未安装、未启停服务、未读写真实 Vault、未输出凭据。

## 1. 安装渠道与规范链接

规范链接（2026-12-20 可访问）：下载页 <https://t3.codes/download> · 仓库 <https://github.com/pingdotgg/t3code>（MIT；代码许可不含 T3 Code 名称/图标商标）· 安装文档 <https://github.com/pingdotgg/t3code/blob/main/docs/user/install.md>（Provider 章节 `#providers`）· 更新文档 <https://github.com/pingdotgg/t3code/blob/main/docs/user/updating.md>。

桌面端（上游 README:44-54、install.md:47-64，[文档描述]）：

- 从 <https://t3.codes/download> 下载 macOS / Windows / Linux 安装包。
- macOS：`brew install --cask t3-code`；Windows：`winget install T3Tools.T3Code`，或先 `scoop bucket add extras` 再 `scoop install extras/t3code`。
- Debian/Ubuntu：从 [Releases](https://github.com/pingdotgg/t3code/releases) 下载 `.deb` 后 `sudo apt install ./T3-Code-*.deb`；Arch：`yay -S t3code-bin`（nightly 为 `yay -S t3code-nightly-bin`）；Nix（flakes，Nix 2.30+）：`nix profile add github:NixOS/nixpkgs/nixos-unstable#t3code`。
- Intel Mac 无独立 `t3` 二进制，请用桌面端或从源码构建（install.md:37-43）；NixOS/Home Manager 用 `pkgs.t3code` 并随 Nix 更新（install.md:64）。

命令行（上游 README:57-70、install.md:9-35，[文档描述]；命令原文，未在本轮执行安装）：

```sh
# macOS / Linux
curl -fsSL https://t3.codes/install.sh | sh
```

```powershell
# Windows (PowerShell)
irm https://t3.codes/install.ps1 | iex
```

- 免安装尝试：`npx t3@latest`（需 Node.js，始终运行最新稳定版；`npm view t3 dist-tags` 实测 `latest=0.1.17`、`nightly=0.1.18-nightly.20261220.6504`，2026-12-20）。安装脚本支持 `T3CODE_CHANNEL=nightly` 或 `T3CODE_VERSION=<ver>`；默认 `T3CODE_HOME=~/.t3`、Unix 安装目录 `~/.local/bin`、Windows CLI 安装目录 `%USERPROFILE%\.local\bin`（`scripts/install.sh:8-31`、`scripts/install.ps1:10-24`，[源码确认]）。
- 启动/管理：`t3`（或 `t3 ./my-project`）启动服务并打开 Web 应用；`t3 serve` 不打开浏览器；`t3 up` 配置远程访问与后台服务；`t3 service install` 安装后台服务；`t3 app [path]` 在运行中的桌面端打开目录；`t3 update` 更新 CLI（及已装后台服务）；`t3 uninstall` 移除服务/启动器/下载版本但保留项目与线程（本机 `--help`，[亲自验证]；install.md:25-35、background-service.md，[文档描述]）。

## 2. Agent 登录方式

- 前提：运行 T3 Code 的机器上至少有一个已安装并登录的 coding agent（install.md:7，[文档描述]）。
- CLI 登录示例（在运行服务的机器上执行；上游 README:78、install.md:89-90，[文档描述]）：

```bash
claude auth login   # Claude Code
codex login         # Codex CLI
```

  本机存在 `claude` 与 `codex`，`claude auth --help` 列出 `login`，`codex login --help` 存在；未实际登录（[亲自验证] 仅子命令存在）。
- T3 Code 界面：全新安装的 **Welcome 页**可逐个 **Set up**（安装 → 登录 → Finish，支持浏览器或设备码；也可 **Set up all**）；或打开 **Settings → Providers** 选择环境后启用/登录 Provider，并在卡片上 **Update now**（welcome-page.md、install.md:85-101，[文档描述]）。指南：<https://github.com/pingdotgg/t3code/blob/main/docs/user/welcome-page.md> · <https://github.com/pingdotgg/t3code/blob/main/docs/user/providers-claude.md> · <https://github.com/pingdotgg/t3code/blob/main/docs/user/providers-codex.md>。
- 勿混淆：`t3 auth` 是 “Manage the local auth control plane for headless deployments”（子命令 `pairing`/`session`/`connect-device`），**不是** Agent 登录；本地帮助没有 `t3 auth login`（[亲自验证]）。

## 3. Orchestration Protocol v2 证据与插件要求

- 上游常量 `packages/contracts/src/environment.ts:15`：`export const ORCHESTRATION_PROTOCOL_VERSION = 2;`（`:16` 文本 `"2"`、`:18` 请求头 `x-t3-orchestration-protocol`）。两个标签均相同（`gh api`，[源码确认]）：
  - `v0.1.17`（最新稳定版，release 2026-12-19T03:06:50Z，commit `7d83e0cad934e53da313b1e4e410695d9706669d`）
  - `v0.1.18-nightly.20261220.6504`（最新 nightly，release 2026-12-20T03:49:51Z，commit `67ee179b5bcfe8d8110bb62283f41c4f1304204d`）
- 本机运行时：`t3 --version` → `t3 v0.1.18-nightly.20261219.6491`；`GET http://127.0.0.1:3773/.well-known/t3/environment` → HTTP 200，`serverVersion=0.1.18-nightly.20261219.6491`、`orchestrationProtocolVersion=2`（[亲自验证]）。
- 插件强制校验：`src/t3/discovery.ts:287-296` 要求 `orchestrationProtocolVersion === 2`、非空字符串 `environmentId`、字符串 `serverVersion`，否则抛 `本地 T3 Code 服务不支持 Orchestrator 协议 v2。`（远程变体在 `:294`）；`:297-299` 在 `server-runtime.json` 含 `serverVersion` 且与 descriptor 不一致时拒绝连接。`src/t3/connection.ts:46-51` 再次检查协议 2 与 `environmentId`（[源码确认]）。
- 桌面端 `t3` 命令设置位置：**Settings → About → t3 command**，可点 **Add to PATH** 后重开终端（install.md:68，[文档描述]；`apps/web/src/components/settings/settingsSearch.ts:1143-1146` 定义 `id: "cli-command"`、`title: "t3 command"`、`to: "/settings/about"`、`desktopOnly: true`；`SettingsPanels.tsx:462` 在 `AboutVersionSection` 内渲染，[源码确认]）。本机桌面自带启动器位于 `%USERPROFILE%\.t3\bin\t3.cmd`，文件头写明运行桌面端内置 CLI（[亲自验证]）；CLI 安装脚本默认写到 `%USERPROFILE%\.local\bin`，二者不同。

## 4. 已验证自检清单（可放 README）

1. `t3 --version`：应输出 `t3 v<version>`（本机为 `t3 v0.1.18-nightly.20261219.6491`）。新终端仍找不到 `t3` 时：桌面端 **Settings → About → t3 command → Add to PATH** 后重开终端（[文档描述]），或直接用 `%USERPROFILE%\.t3\bin\t3.cmd --version`（桌面自带；[亲自验证]）。本机 PowerShell 可直接解析 `t3`，Git Bash 不能解析裸 `t3`（[亲自验证]）。
2. `t3 status --json`：只读返回 `service`/`connect`/`lan`；`--json` 帮助原文 “Does not test connections”（[亲自验证]），字段语义经 `apps/server/src/cli/up.ts:568-586` 确认（[源码确认]）：

| 字段 | 含义（本机值） |
| --- | --- |
| `service.supported` | 平台是否支持后台服务（`true`） |
| `service.installed` / `installedVersion` | 后台服务是否已安装/其版本；本机 `false` / `null`（不等于服务未运行） |
| `service.otherBaseDir` | 服务安装在别的 T3 home 时的路径，否则 `null`（`up.ts:168-172,574-575`） |
| `connect` | `{enabled,revoked}`；无 T3 Connect 的构建可为 `null`（`up.ts:59-62,577-578`）；本机 `enabled=true,revoked=false` |
| `lan.enabled` / `inheritedDefault` / `hostOverride` | LAN/tailnet 访问是否开启（`false`）/ 是否沿用旧安装默认开启（`false`）/ 服务环境中 `T3CODE_HOST` 覆盖值（`null`） |

   自定义 T3 home 时加 `--base-dir <dir>`；**不要**把 `t3 status --json` 当作服务健康、协议版本或 Agent 就绪检查。
3. 读取 runtime 的 `origin` 并探测环境描述（PowerShell 5.1 与 PowerShell 7 均实测通过；只读 `origin`，不要公开 `server-runtime.json` 其他内容）：

```powershell
$ErrorActionPreference = 'Stop'
$t3Home = if ($env:T3CODE_HOME -and [IO.Path]::IsPathRooted($env:T3CODE_HOME)) { $env:T3CODE_HOME } else { Join-Path $HOME '.t3' }
$runtimePath = @(
  (Join-Path $t3Home 'userdata\server-runtime.json'),
  (Join-Path $t3Home 'userdata\dev\server-runtime.json')
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $runtimePath) { throw "No server-runtime.json under $t3Home\userdata (is T3 Code running?)" }
$runtime = Get-Content -LiteralPath $runtimePath -Raw | ConvertFrom-Json
Invoke-RestMethod "$($runtime.origin.TrimEnd('/'))/.well-known/t3/environment" -TimeoutSec 5 |
  Select-Object serverVersion, orchestrationProtocolVersion
```

   本机输出：`serverVersion = 0.1.18-nightly.20261219.6491`、`orchestrationProtocolVersion = 2`。要求 `orchestrationProtocolVersion` 为 `2`；缺失/过期 runtime 文件时先启动 T3 Code 再重试。

4. macOS/Linux 等价片段（Git Bash 实测通过；依赖 `curl` 与 `node`；Python 3 的 `urllib` 版本也已本机验证可作无 Node 备选）：

```sh
#!/bin/sh
set -eu
case "${T3CODE_HOME:-}" in /*) t3_home="$T3CODE_HOME" ;; *) t3_home="$HOME/.t3" ;; esac
runtime="$t3_home/userdata/server-runtime.json"
[ -f "$runtime" ] || runtime="$t3_home/userdata/dev/server-runtime.json"
[ -f "$runtime" ] || { echo "No server-runtime.json under $t3_home/userdata (is T3 Code running?)" >&2; exit 1; }
origin=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).origin)' "$runtime")
curl -fsS --max-time 5 "${origin%/}/.well-known/t3/environment" |
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(JSON.stringify({serverVersion:j.serverVersion,orchestrationProtocolVersion:j.orchestrationProtocolVersion}))})'
```

5. Agent 就绪：`t3 status --json` 不显示 Provider 状态；在 T3 Code 的 Welcome 页或 **Settings → Providers** 确认至少一个 Provider 已安装并登录，或执行第 2 节的 CLI 登录命令。

## 5. 计划事实的偏差/风险与不得宣称

- **最低版本号未知**：上游文档未声明协议 v2 的引入版本或最低 T3 Code 版本；本轮仅源码确认 `v0.1.17` 与最新 nightly 声明常量 2，插件运行时只实测过 nightly（`0.1.18-nightly.20261219.6491`；STATUS 另记 `0.1.13-nightly.20261125.5258`、`0.1.17-nightly.20261217.6347`），**稳定版 `v0.1.17` 未运行实测**。不得写 “requires T3 Code ≥ X”“tested with v0.1.17 stable” 或“所有协议 v2 服务均兼容”（插件还依赖 `/oauth/token`、websocket ticket、bounded threads 等）。安全表述：“requires a T3 Code server reporting `orchestrationProtocolVersion: 2`；该常量声明于 v0.1.17 与 v0.1.18-nightly.20261220.6504；本插件在 0.1.18-nightly.20261219.6491 实测”。
- **计划中的自检片段不完整**：只查 `userdata\server-runtime.json`，未回退 `userdata\dev\server-runtime.json`（插件 `discovery.ts:238-241` 会回退），缺文件无清晰报错，也未按插件语义要求 `T3CODE_HOME` 为绝对路径（`discovery.ts:204`）。建议 README 采用 §4 已验证片段；另 Windows 启动器可在 `T3CODE_HOME` 未设时自带该值（`discovery.ts:207-214`），本机与 `%USERPROFILE%\.t3` 一致。
- **`t3 status --json` 语义**：不测试连接、不报告运行中服务/协议/Agent；`connect` 可为 `null`；`service.installed=false` 是正常桌面场景；不能据此判断服务未运行。
- **`t3 update` 与桌面端更新不同**：`t3 update [<version>]` 更新 `t3` CLI 及已安装的后台服务（`--channel stable|nightly|preview`、`--allow-downgrade`、`--yes`；本机帮助 [亲自验证]）；桌面 Web 客户端用侧栏 **Update**、**Settings → About → Update track**、**Settings → Environments → Update server**，包管理器安装用包管理器更新（updating.md，[文档描述]）。不要写“运行 `t3 update` 更新桌面应用”。
- **安装平台细节**：计划未含 Intel Mac 无独立 CLI、Nix 需 flakes + Nix 2.30+、NixOS 随 Nix 更新、`npx t3@latest` 仅最新稳定版（需 Node.js）等限制；README 若列这些渠道须补注或链接上游安装文档。Windows `irm | iex` 是上游官方安装命令，但会执行远程脚本，引用即可。
- **排障错误文案**：README 现有 `:208` 的 `"Orchestration protocol v2 is not supported"` 非插件实际字符串；实际为 `本地 T3 Code 服务不支持 Orchestrator 协议 v2。`（`src/t3/discovery.ts:294-295`；UI 直接显示 `error.message`）与 `本地服务需要支持 T3 Orchestrator v2。`（`src/t3/connection.ts:49`）。建议排障行用描述性表述或引用真实文案。
- **归属/商标**：上游 README Trademarks 段声明 MIT 只覆盖源码，不授权 T3 Code 名称/logo；T3-Codian 文档应明确非官方、与 T3 Tools 无关联，避免暗示 “official”。
- **未执行的验证**：安装脚本、`t3 up`、`t3 service install`、`t3 update`、桌面 GUI 的 Welcome/Providers/About 点击、Agent 实际登录均未执行；这些只能标 [文档描述]。

## 关键结论

- 上游安装渠道、包管理器命令、`t3`/`t3 serve`/`t3 up`/`t3 service install`/`t3 update` 与 Agent 登录命令与计划一致；可直接引用上游 install.md（v0.1.17 与 main 一致）。
- 协议 v2 在稳定版 `v0.1.17` 与最新 nightly `v0.1.18-nightly.20261220.6504` 的 `packages/contracts/src/environment.ts:15` 均为 `2`，本机 `0.1.18-nightly.20261219.6491` 的 `/.well-known/t3/environment` 返回 `2`；但稳定版运行时未实测，不可写最低版本号。
- `t3 status --json` 只反映后台服务与远程访问设置，不测试连接、不显示协议/Agent；协议自检必须查 `server-runtime.json` 的 `origin` 并请求 `/.well-known/t3/environment`。
- 计划里的自检片段需加固（dev 路径回退、缺文件报错、绝对路径校验）；§4 的 PowerShell（PS 5.1/7）与 POSIX 片段均已本机验证。
- 不要混淆 `t3 auth`（无头部署本地鉴权控制面）与 Agent 登录；桌面端 `t3` 命令在 **Settings → About → t3 command**（`cli-command` 设置项）。

## 建议进入 BACKLOG

| ID | 任务 | U | I | E | F | D | M | R | Priority | 理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-056 | 确认 T3 Code 协议 v2 最低兼容版本并在隔离环境实测稳定版 `v0.1.17` | 4 | 4 | 0.9 | 5 | 2 | 1 | 2 | **14.40** | 填补“最低版本未知、稳定版未实测”空白，避免 README/Issue 模板过度承诺 |
| BL-057 | 对齐排障文案与平台 caveat（实际中文错误串、Intel Mac/Nix、`t3 update` 范围） | 3 | 3 | 0.95 | 5 | 1 | 1 | 1 | **14.25** | 小改动避免用户按错误文案/不适用渠道排障 |

## 待验证问题

1. 稳定版 `v0.1.17` 运行时端到端（discovery、配对、RPC）是否与插件兼容？协议 v2 首次引入的上游版本及最低支持版本是多少（文档未写）？
2. 桌面 GUI 的 Welcome 页、Settings → Providers、Settings → About → t3 command 实际文案与可见性仅由文档/源码确认，未在本轮点击验证。
3. Windows 下 `T3CODE_CHANNEL=nightly` 的 PowerShell 等价写法上游未明示（[推测] `$env:T3CODE_CHANNEL='nightly'`），README 若要写需再核实。
4. 其他机器上桌面 `.cmd` 启动器设置的自定义 `T3CODE_HOME` 与插件/自检片段解析是否总是一致（本机恰好一致）。
