# 22 — BL-050 双机远程连接 Spike：Tailscale Serve + 配对码 + WSS 实测

- 日期：2026-12-20 · 分支：`feat/autonomous-dev` · 证据等级：**[亲自验证]** / [源码确认] / [文档描述] / [推测]
- 范围：验证 ADR-0010 方案 A 的跨机链路（descriptor → `/oauth/token` 收窄 scope → `/api/auth/session` → `/api/auth/websocket-ticket/rpc` → `wss /ws`），不改插件代码；不在报告、日志或仓库中记录任何配对码、token、ticket、私有主机名或 Tailscale IP。

## 1. 环境

- T3 主机：本机 Windows（T3 `0.1.18-nightly.20261219.6491`，desktop-managed local server，Loopback `127.0.0.1:3773`；`t3 status --json`：`connect.enabled=true`、`lan.enabled=false`、`service.installed=false`）。Tailscale 已在线；本机已有另一条 `tailscale serve` 映射（8443 → 本地 2283 服务，与本 spike 无关）。
- 第二台机器：用户提供的 Ubuntu 机器（SSH 可达，Tailscale 客户端在线，有 `curl`/`python3`，未安装 `t3`）。

## 2. 网络拓扑发现（重要）

- 两台机器**不在同一 tailnet**：T3 主机与 Ubuntu 机属于不同 Tailscale 账号/尾网；T3 主机 `tailscale status` 虽列出 Ubuntu 节点（共享节点形式），但双向 tailnet 连通性实测失败：
  - Ubuntu 侧无法解析 T3 主机的 MagicDNS 名称（`getent hosts` 失败、`tailscale ip -4 <host>` 报告 no such host）；
  - Ubuntu 侧连接 T3 主机的 Tailscale IP:端口失败（unreachable）；
  - T3 主机 `tailscale ping --timeout 3s <ubuntu-tailscale-ip>` 超时。
- 因此**直接经 tailnet 访问**在本 spike 环境中不可行，需要用户在 Tailscale 管理端把两台设备放到同一 tailnet（或双向共享/ACL 放通 + MagicDNS 可用）。
- 变通验证路径：T3 主机可 SSH 到 Ubuntu 机（公网地址），于是用一次性 SSH 反向隧道把 Ubuntu 侧一个本地端口转发到 T3 主机的 Tailscale Serve 监听地址，Ubuntu 侧 Python 客户端以正确的 SNI/Host（T3 主机的 `<host>.<tailnet>.ts.net`）建立 TLS 连接并校验证书；这样验证了**跨机 TLS/协议/鉴权/WebSocket**全链路，但未验证真实 tailnet 路由与 MagicDNS（见 §6 缺口）。

## 3. 主机侧操作与清理

1. 备份 `tailscale serve status --json`。
2. 执行 `t3 pair --tailscale --tailscale-serve-port 10000 --ttl 5m --label T3-Codian-spike --scope orchestration:read --scope orchestration:operate`：
   - 退出码 0；输出 12 位一次性配对码、配对 URL（`https://<host>.<tailnet>.ts.net:10000/pair#token=<redacted>`）、App link 与 5 分钟有效期；
   - 提示 Tailscale Serve 新增 `https://<host>.<tailnet>.ts.net:10000/` → 本机 T3 server 的映射，并跨重启持久化；
   - 现有 8443 → 本地 2283 的映射未被改动（使用独立端口 10000）。
3. 清理：`tailscale serve --https=10000 off` 成功移除该映射；清理后 `tailscale serve status --json` 与操作前**逐字节一致**（仅剩原 8443 映射）。
4. 会话清理：`t3 auth session list --json` 显示新会话 `label="T3-Codian-spike"`（`method=bearer-access-token`、`subject=one-time-token`、有效期 30 天）；执行 `t3 auth session revoke <session-id>` 后复查该会话消失，其余会话（T3 Connect / T3 Code Desktop / t3 pair）未动；`t3 auth pairing list --json` 为空。
5. 所有包含配对码/脚本的临时文件均在 `.autonomous-dev/`（gitignored）并在清理阶段删除。

## 4. 远端（Ubuntu）实测结果（经 SSH 隧道 + 正确 SNI/Host + 系统 CA 校验）

| 步骤 | 结果 | 耗时 |
| --- | --- | --- |
| `GET /.well-known/t3/environment` | 200；`orchestrationProtocolVersion=2`；`serverVersion=0.1.18-nightly.20261219.6491`；`environmentId` 前缀与主机一致；label 与主机环境标签一致 | 111 ms |
| `POST /oauth/token`（`grant_type=urn:ietf:params:oauth:grant-type:token-exchange`，`subject_token=<code>`，`subject_token_type=urn:t3:params:oauth:token-type:environment-bootstrap`，`requested_token_type=urn:ietf:params:oauth:token-type:access_token`，`scope="orchestration:read orchestration:operate"`，`client_label=T3-Codian-spike`） | 200；`token_type=Bearer`；返回 `scope` 恰为 `orchestration:read orchestration:operate`（收窄成功）；`expires_in=2591999`（约 30 天）；`access_token` 长度 336；响应键 `access_token/expires_in/issued_token_type/scope/token_type` | 236 ms |
| `GET /api/auth/session`（Bearer） | 200；`authenticated=true`；`scopes=[orchestration:read, orchestration:operate]` | 169 ms |
| `POST /api/auth/websocket-ticket/rpc`（Bearer） | 200；`ticket` 长度 208；响应键 `expiresAt/ticket` | 168 ms |
| `wss /ws?orchestrationProtocol=2&wsTicket=<ticket>`（TLS SNI=tailnet 主机名，Host 含端口） | `HTTP/1.1 101 Switching Protocols`；TLSv1.3 | 208 ms |

- 未在远端执行真实对话轮次（spike 只验证接入与鉴权/传输链路；Ubuntu 机未登录任何 Agent，T3 主机侧保持现有配置不变）。
- 未测试错误路径（过期/已用配对码、错误 scope、错误 environmentId、证书不匹配）——列入 BL-052 的验收用例。

## 5. 对 BL-052（远程连接 MVP）的直接结论

1. **协议与插件现有配对流程兼容**：插件 `pairWithCode()` 的 token-exchange 请求体与本次实测一致；远端 HTTPS 下同样返回 `Bearer` + 收窄后的 `orchestration:read orchestration:operate`；wsTicket 与 `wss /ws?orchestrationProtocol=2` 升级成功（TLSv1.3）。插件只需把 origin 校验从“仅回环”扩展为“回环 或 显式 https 远端”，并保证 `wss`/禁止明文 HTTP 降级。
2. **Tailscale 前提**：`t3 pair --tailscale` 产出的配对 URL 使用 MagicDNS 主机名；客户端必须在能解析该名称且 ACL 放通的同一 tailnet（或双向共享）内。跨 tailnet 仅“单向共享可见”不够；远程模式的错误提示应能区分 DNS 解析失败、TLS/证书错误、连通失败并给出排查建议（同 tailnet/共享、MagicDNS、端口）。
3. **凭据生命周期**：Bearer 会话约 30 天且不自动续期、仅内存保存；重启 Obsidian 后需要重新配对（或后续 BL-053 的 DPoP 1h 令牌 + 自动续期）。`client_label` 会出现在主机会话列表，插件已有 `client_label: 'T3-Codian'`，便于用户审计/撤销；插件应提示远程会话的撤销入口（主机 `t3 auth session list/revoke`）。
4. **跨机文件系统边界不变**：主机侧 Agent 只能访问主机文件系统；本机 Vault 仅通过 Context Pack 文本发送、经本地审批的 `t3c-edit` 回写。
5. **连接模式**：远程模式下不得调用本机 `t3` CLI 签发会话，也不得降级 CLI；`projectId` 必须显式配置；不得把本机项目绝对路径作为 `cwd` 发给远端。

## 6. 未验证 / 缺口

1. 真实同 tailnet + MagicDNS 直连路径（本环境两机分属不同 tailnet，只有 SSH 隧道验证）。
2. Obsidian Electron 渲染层对远端 `https://<host>.<tailnet>.ts.net` / `wss://` 的 CORS、混合内容与系统证书信任（需 BL-052 实现后在隔离 Vault 实测）。
3. 远端错误路径（过期/重放配对码、scope 不足、environmentId 变化、服务端 4xx/5xx）与重连恢复。
4. T3 Connect 官方隧道 host + 配对码的只读可行性（未测试；ADR-0010 不原生接入）。
5. DPoP 令牌（`accessTokenRenewal`）在插件 WebCrypto 环境下的实现（BL-053）。

## 7. 建议

- 关闭 BL-050（spike 完成，结论与限制已记录）；下一步按 BL-052 拆分实现：
  1. `origin` 校验：回环或显式 `https://` 远端（拒绝明文 `http://` 非回环、禁止 URL 内嵌凭据、`redirect:'error'`）；
  2. 设置页/配对入口支持粘贴 `t3 pair` 配对 URL / `t3code://pair?pairingUrl=...` / 12 位码；
  3. 远程会话只走配对码兑换与 wsTicket，不调用本机 CLI、不启用 CLI 降级；显式 `projectId`、禁发本机路径；
  4. 错误分类与跨机边界提示；
  5. 单测覆盖上述路径 + 隔离 Vault 实测 Obsidian。
- 用户侧为获得真正 tailnet 直连：把两台设备加入同一 tailnet 或对 SUN 做双向共享并确认 MagicDNS；否则可继续用 SSH 隧道/其他反向代理作为临时方案。
