# ADR-0010: 坚持 T3 Code 作为 Agent 后端，插件专注 Obsidian 适配层与远程/后台服务接入方向

## 状态
**Superseded by ADR-0012（保留事实依据与远程安全约束）**

## 日期
2026-12-20

## 背景

有用户提出：插件当前硬依赖本机 T3 Code，能否不依赖？如果不依赖，同一台电脑是否要重复配置；换一台没有 T3 Code 的电脑是否就无法使用？

2026-12-20 用户进一步明确方向：**尽可能使用 T3 Code，不自研直连 Agent 后端；插件主要做 T3 Code 到 Obsidian 的适配层**。要求复核 T3 Code 是否支持提供 server 能力，并包装到 Obsidian 中使用。

## 事实依据

- 插件是纯客户端，不内置 Agent 运行时或模型凭据：RPC 连接本机回环或显式远程 T3 Code，CLI 只用于本机发现与短期鉴权（`src/t3/discovery.ts`、`README.md` Requirements、`docs/PRD.md` 决策 2）。
- 本机 T3 Code `v0.1.18-nightly.20261219.6491` 实测与上游源码复核（详见 `docs/autonomous-dev/research/2026-12-20/21-t3-server-capabilities.md`）：
  - T3 Code 是 MIT 开源、Orchestration Protocol v2 的 HTTP + WebSocket 服务器；提供 `t3 serve`（前台/终端）、后台服务（`t3 service install` / `t3 up`）、LAN/tailnet（`--lan`/`--host`）、Tailscale Serve HTTPS（`--tailscale-serve`）、`t3 pair` 一次性配对码（默认 TTL 5 分钟，可限 scope）、`/oauth/token`（RFC 8693 token exchange，只能收窄 scope）、websocket ticket 等能力。
  - T3 Connect 是 T3 账号（Clerk）+ relay + `cloudflared` 隧道的官方云功能，仅面向官方客户端，无第三方客户端接入契约；不建议插件原生嵌入。
  - 插件现有 `/oauth/token` 配对码兑换与 `wsTicket`/`/ws?orchestrationProtocol=2` 流程可复用；当前差距主要是只允许回环、远程鉴权/续期、远程项目绑定与安全披露。
- 跨机边界：插件运行在 Obsidian 所在机器，跨机时 T3 Agent 的 shell/文件工具只能访问主机文件系统；本地 Vault 只能以 Context Pack 文本发送，`t3c-edit` 提案仍在本地 Diff 审批后写入。该限制必须在产品或文档中明确说明，不能暗示跨机 Agent 能直接读写本地 Vault。

## 决策

1. **产品定位**：持续以 T3 Code 作为唯一 Agent 后端，不做直连 Agent（Claude Agent SDK / Codex app-server / ACP 等）后端，也不做内置 API Key/托管服务的独立客户端；插件专注 Obsidian 原生知识工作与 T3 Code 能力之间的适配。
2. **连接模式**：
   - 默认保持本机回环（`127.0.0.1` / `localhost` / `[::1]`）与现有自动发现。RPC 是唯一聊天通道，CLI 只做发现与短期鉴权。
   - 规划“显式远程模式”（方案 A）：用户显式输入/粘贴 `https://` T3 origin 或配对 URL/配对码；先探测 `/.well-known/t3/environment` 校验协议 v2 与固定 `environmentId`，再用 `/oauth/token` 收窄到 `orchestration:read orchestration:operate` 兑换令牌（仅内存）；WS 走 `wss://.../ws` + 5 分钟 `wsTicket`；非回环强制 HTTPS/WSS，拒绝明文 HTTP 降级与 URL 内嵌凭据。
   - 远程模式下禁用本机 `t3` CLI 会话签发与任何 CLI 聊天路径；必须显式使用 `projectId` 绑定，不把本机 Vault 绝对路径/`cwd` 发送给远程，也不拿本机 `VaultSafetyGuard` 对远程 `workspaceRoot` 做重叠判断。
   - 不原生嵌入 T3 Connect（Clerk 登录、relay、设备审批 UI）；对使用 T3 Connect 的用户说明其属官方客户端路径。
3. **后台服务与服务检测**：插件只做只读检测（`t3 status --json`、`server-runtime.json` 的 `serviceManaged`/`connectTunnel` 等），向用户展示服务状态与可复制命令（`t3 up --lan`、`t3 service install`、`t3 pair` 等）；**不自动**执行 `t3 up/connect/service install/update`，不修改防火墙/Tailscale 配置。
4. **不采纳的方向**：自研直连 Agent 后端（Claudian 式）、完全独立客户端（内置 SDK + API Key/托管）、原生 T3 Connect 客户端。理由与对比见 `research/2026-12-20/21-t3-server-capabilities.md` §5 与 `docs/autonomous-dev/DECISIONS.md` D-006。

## 影响与推论

- 保持与 T3 Code 上游协议兼容、零运行时依赖与 288 KiB 包体门禁；不引入新运行时依赖。
- 远程模式必须先做双机/Tailscale 隔离 spike（BACKLOG R1/BL-050），验证 Obsidian Electron 渲染层对 `https://*.ts.net`/wss 的 CORS、证书与混合内容行为后再定实现范围。
- 非回环远程连接的 README/设置披露与安全文案随实现同步更新；默认回环行为与现有安全承诺不变。
- 远程连接不改变“跨机 Agent 不能直接访问本机 Vault”的事实；插件需在设置/文档中明示，推荐需要 Agent 直接读写笔记的用户把 T3 Code 与 Obsidian 放在同一台机器，或自行承担同步副本的风险。
- 后续工作：BL-050（双机/Tailscale spike）、BL-051（只读服务状态检测与引导）、BL-052（远程连接 MVP）、BL-053（DPoP 续期硬化，可选）。RPC-only 收敛已由 ADR-0012 记录，旧的 CLI fallback 设计仅保留为历史记录。

## 相关 Issue / 文档

- `docs/autonomous-dev/research/2026-12-20/21-t3-server-capabilities.md`
- `docs/autonomous-dev/DECISIONS.md` D-006
- `docs/adr/0003-rpc-first-cli-fallback.md`、`docs/adr/0006-native-tool-bridge-blocker.md`
