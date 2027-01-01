# Obsidian 日常使用第二轮问题台账

基线 `b6a960f`。各条目关联实际失败、修复和回归用例。计数规则和模块范围见[实施计划](../superpowers/plans/2026-12-31-obsidian-iteration-100.md)。

### 连续四轮实测

在 Obsidian 1.16.2 专用测试库通过侧栏新建会话，选择 `commandcode/deepseek/deepseek-v4.1-flash`（High），每轮要求仅读取当轮输入。用户消息历史与检查器的来源数相符。四次回答均符合合成资料的预期。该样本衡量上下文选择与回答一致性，KV Cache 命中率需要服务端计数。

| 场景 | 预期来源 | 观察到的回答 |
| --- | --- | --- |
| 选中周会第 6 行「周五前确认发货日期。」 | 1 段选区，10 字 | 周五 |
| 暂停自动引用，追问有无新来源 | 0 | 无 |
| 取消选区后启用关系模式 | 周会路径与华东计划正文，47 字 | 订单甲，周四 |
| 在检查器移除关联项目 | 1 条周会路径 | 来源数1，未附带订单正文。 |

### 写周会纪要时核对项目资料

本组均在 `tests/sidebar-view.test.ts` 先失败，修复后与控制器共 180 项通过。最后一列为可搜索的测试标题片段。实机使用专用测试库的合成笔记。

| ID | 用户在做什么 | 原有阻碍 → 修复结果 | 证据 |
| --- | --- | --- | --- |
| R2-001 | 写「请对照：@春季」 | 全角标点后没有候选 → 识别中文输入边界并保留前文 | mentions after Chinese punctuation |
| R2-002 | 搜索 Project Alpha | 第一个空格关闭列表 → 能输入多词文件名 | completes a file name |
| R2-003 | 在提到春季计划的周会中找春季计划 | 当前笔记的正文命中压过精确文件名 → 按检索相关度排序 | ranks an exact project name |
| R2-004 | 在同名项目中用方向键选第二项 | 正文异步返回重排后回车引用另一篇 → 按路径和锚点保留选择 | keeps the keyboard choice |
| R2-005 | 从列表首项上移到末尾 | 选中行位于滚动框外 → 高亮跟随滚动 | reveals the highlighted mention |
| R2-006 | 搜索中用 Shift 加方向键选中草稿 | 列表拦截文本选择 → 修饰键交给输入框 | lets the composer select lines |
| R2-007 | 候选文件在选择前被移动 | 选择无响应且一直展示旧文件 → 刷新列表、提示重选并保留草稿 | refreshes a deleted choice |
| R2-008 | 移除选区后在原位置选中等长的新日期 | 旧排除规则误伤新内容 → 对照范围和正文 | restores a dismissed selection |
| R2-009 | 挂载初稿后改名为定稿，或移除引用块 | 失效锚点仍可发送 → 用索引校验，恢复后重新可用 | blocks stale anchors |

### 采纳回复，回到原文继续写

`tests/sidebar-view.test.ts` 和 `tests/styles.test.ts` 的这 16 项分两轮先失败，修复后与编辑测试合计 238 项通过。Obsidian 1.16.2 的 300 px 侧栏内，长预览曾将列表压至 6 px，修复后同一内容为 266 px。实机在 Properties、代码块和双链内各拦截一次，正文插入后编辑器获得焦点并可撤销。

| ID | 用户在做什么 | 原有阻碍 → 修复结果 | 证据 |
| --- | --- | --- | --- |
| R2-010 | 在源码模式的属性区采纳回复 | 回复被写进 YAML → 提示把光标移到正文 | avoids inserting a reply into Properties |
| R2-011 | 在技术笔记的代码示例中采纳总结 | 回复成为代码或查询的一部分 → 识别围栏边界，支持不同长度 | avoids inserting a reply into 代码块 |
| R2-012 | 在项目双链中插入回答 | 破坏目标路径 → 保护链接目的地 | avoids inserting a reply into 链接 |
| R2-013 | 将结论写入折起的多行注释 | 插入成功但阅读时看不到 → 识别隐藏区并提示 | avoids inserting a reply into 注释 |
| R2-014 | 打开回复后切到阅读视图 | 仍能改写不可见的编辑器 → 要求在编辑模式定位 | prevents writing into a hidden editor |
| R2-015 | 在聊天气泡插入后立即撤销 | 焦点留在按钮 → 插入后返回正文以便继续写或撤销 | undo works immediately |
| R2-016 | 从笔记呼出历史后按 Esc | 焦点错到提问框 → 回原编辑器 | after cancelling the history command |
| R2-017 | 先下移再改关键词，按回车采纳 | 沿用上轮行号，插入靠后的结果 → 从新结果首项开始 | best remaining history match |
| R2-018 | 用中文输入法输入搜索条件 | 取消组词时整个选择器被关掉 → 组合期间留给输入法处理 | IME cancel composition |
| R2-019 | 断线时查询历史 | 读取失败却声称项目里没有回复 → 区分失败、部分成功和空结果 | failed history read |
| R2-020 | 在窄栏中查找长报告 | 长回复挤没结果列表 → 列表与预览独立滚动 | reserves selectable history rows |
| R2-021 | 在历史面板中反向 Tab | 焦点跳到面板下面的笔记按钮 → 在面板首尾循环 | inside the history dialog |
| R2-022 | 点击候选后用方向键继续浏览 | 行按钮占据焦点，键盘失效 → 恢复搜索框导航 | after clicking a reply |
| R2-023 | 读完长回复中段切到下一条 | 继承上一条的滚动位置，跳过开头 → 新预览从顶部开始 | beginning of the next history reply |
| R2-024 | 输入 @ 时通过命令搜索历史 | 引用浮层盖在历史结果上 → 切换工具时收起候选并保留草稿 | cover the history command |
| R2-025 | 等待读取历史时切到另一篇笔记 | 过期面板在新笔记上抢焦点 → 展示前核对原文件和编辑器 | late history dialog |

### 固定会议资料、预检关联内容并选择工作流程

`tests/sidebar-view.test.ts` 新增 13 项先失败，修复后与上下文控制器共 208 项通过。专用库复现过移除项目路径后出现 47 字关联正文，以及重复点选技能丢失用户补充。

| ID | 用户在做什么 | 原有阻碍 → 修复结果 | 证据 |
| --- | --- | --- | --- |
| R2-026 | 移除相关项目的显式引用 | 同一篇自动以全文回流 → 从托盘和检查器移除都会同时排除自动检索，发送载荷无正文 | never expands a removed explicit reference |
| R2-027 | 把周会固定到本会话继续看项目 | 固定时自动退回当前模式 → 继续用固定的周会扩展关系 | Related mode together when pinning |
| R2-028 | 固定周会后打开不相干笔记预检 | 按新打开笔记预估，漏报额外来源 → 基于固定来源预检 | pinned graph for the two-hop cost |
| R2-029 | 已显式挂载二跳的日期笔记 | 预检将路径引用当作新增正文 → 排除已有引用，按实际候选数估算 | explicitly attached notes out |
| R2-030 | 打开空白页时尝试二跳 | 跳过确认并对下一篇笔记生效 → 提示先定位来源 | before opening a source note |
| R2-031 | 确认弹窗期间切到别的笔记 | 旧确认授权新来源读取 → 提交前重验来源和版本 | discards the two-hop confirmation |
| R2-032 | 核对生效的扩展范围 | 二跳生效但模式仍显示一跳 → 同步实际深度及快照 | displays the approved depth |
| R2-033 | 清空研究资料再开始新主题 | 仍以二跳加载且未重做预检 → 清空时复位到一跳 | after clearing an expanded research context |
| R2-034 | 用屏幕阅读器移除同一篇的某一节 | 多个按钮只读出相同文件名 → 标明标题或块号 | accessible removal controls |
| R2-035 | 补充要求后再次点同一技能 | 模板覆盖已写的要求 → 已添加的模板保留用户修改 | choosing the same skill a second time |
| R2-036 | 为包含代码的草稿添加技能 | 首行缩进及结尾空格被裁掉 → 按原文追加模板 | indentation of pasted code |
| R2-037 | 给已完成会话固定来源后离开 | 未发送新消息就没有持久绑定 → 右键固定立即记住原会话及笔记 | saves a pin on an existing conversation |
| R2-038 | 调出笔记菜单后工作区换页 | 菜单操作作用到后来打开的笔记 → 校验菜单打开时的目标 | rejects a stale note menu |

### 审阅编辑、同步属性和补充会议结论

`tests/editing.test.ts` 和 `tests/edit-review-modal.test.ts` 新增 15 项先失败，修复后 65 项通过。第 5 轮 DeepSeek 实机回复包含更新属性和补写决议两项。对同一份回复，旧包仅显示 1 项，新增内容位于「后续工作」下方。`60D936BC761E1960` 显示 2 项，实测写入中文属性和带空格的属性成功，重开审阅后在正确章节补写期限。

| ID | 用户在做什么 | 原有阻碍 → 修复结果 | 证据 |
| --- | --- | --- | --- |
| R2-039 | 按回复替换已选中的交付日期 | 选区与提案原文不同仍会用新选区准备审批 → 校验可见选区与原文 | different selected words |
| R2-040 | 审批中转到阅读视图 | 替换仍作用于隐藏选区 → 在实际写入前核对编辑状态 | after the reader leaves editing mode |
| R2-041 | 查看包含隐藏示例的回答 | 被注释的提案也出现在审批中 → 屏蔽隐藏的提案围栏 | hidden Markdown comment |
| R2-042 | 让助手创建可阅读的笔记 | 非 Markdown 文件也能进入笔记创建审批 → 校验笔记后缀 | target that Obsidian would not open |
| R2-043 | 更新「负责人」和 review stage | 属性名被过滤，整项审批消失 → 支持汉字和多词属性名 | Chinese and multiword property names |
| R2-044 | 同时更新状态和参与人 | 复杂参与人列表被丢弃，仅部分属性进入审批 → 遇到无法表达的字段就拒绝整项 | declines a partial property edit |
| R2-045 | 核对一项状态变更 | 无关私有字段铺满差异 → 差异仅展示变化，冲突校验仍覆盖全部属性 | previews only changed Properties |
| R2-046 | 审阅职位字段 position 时他人同步修改 | 用户属性被当成元数据忽略 → 校验实际的职位值 | protects a real position field |
| R2-047 | 从有语法示例的索引页创建笔记 | 行内代码中的示例被当成有效双链 → 在正文追加可导航链接 | only existing wikilink is inline code |
| R2-048 | 从已经有别名链接的周会创建新笔记 | 给同一目标再追加一条链接 → 按目标和扩展名识别已有别名链接 | existing aliased note link |
| R2-049 | 从末尾有未闭合代码块的技术笔记补链 | 新链接落入围栏，阅读时不可用 → 创建前提示补齐来源笔记 | unfinished end of a technical note |
| R2-050 | 把期限补到带下划线式标题的前一节 | 内容落入后续章节 → 识别 Setext 标题层级与边界 | above the next Setext heading |
| R2-051 | 审批写入时同步移动文件 | 修改落在已移走的笔记 → 写入回调内再次验证路径 | moves the file during the write |
| R2-052 | 离线时展开长差异，恢复后接受 | 展开后审批永久锁定 → 重连后可重试，离线仍拦截写入 | expanding offline and reconnecting |
| R2-053 | 写入失败后重试成功 | 成功状态继承红色失败标记 → 重试或拒绝时清除失效状态 | failure style when a second approval succeeds |

### 从项目资料找来源，理解每个命中

索引、检索、编辑、侧栏、上下文控制器与 Context Pack 共 7 个文件、356 项通过。两跳预检和正文物化使用相同的候选筛选。显式引用仅提供路径，仍可沿它查找下游资料。显示属性匹配值只发生在本地候选列表。

| ID | 用户在做什么 | 原有阻碍 → 修复结果 | 证据 |
| --- | --- | --- | --- |
| R2-054 | 从周会寻找嵌入的计划块 | 索引漏掉嵌入的笔记 → 采集 embeds，展示块锚点证据 | indexes embedded notes and anchored embeds |
| R2-055 | 移除作为中转的项目笔记 | 仍经被移除的项目带入日期，预检也多报一篇 → 从图中排除该路径，预检与载荷一致 | excludes a dismissed bridge |
| R2-056 | 反查哪些文档引用了指定章节或块 | 带锚点的 link 和 backlink 查询无结果 → 同时按目标、类型和锚点筛选 | requested heading or block anchor |
| R2-057 | 查看标题 Issue #42 的关联路径 | 第二个井号截断证据 → 保留完整标题 | preserves hash characters |
| R2-058 | 选择文档中重复出现的同名小节 | 重复候选导致排序失真 → 同一标题只展示和计分一次 | counts repeated headings once |
| R2-059 | 查找确切的标题或项目代号 | 包含关键词的旧项目与准确命中同分 → 优先完整匹配 | ranks exact heading and Property matches |
| R2-060 | 同一个词既是项目又是合作方 | 候选只显示「属性」，无法分辨依据 → 在本地显示命中键值，发送时只保留原有来源说明 | shows the matching Property in the local picker |
| R2-061 | 跨系统同步笔记后用重音字符查找 | 视觉相同的组合字符匹配失败 → 统一规范化搜索并保持摘录边界 | matches canonically equivalent Unicode |
| R2-062 | 用不同的双链别名表示同一项目 | 项目属性按显示名分裂 → 用 Obsidian 解析出的真实目标关联 | relates linked project Properties |
| R2-063 | 附件原路径被同名目录占用 | 仍显示可用且允许发送 → 固定、引用、检索和编辑共用笔记校验，标记失效并阻止发送 | folder replacing an attached note |

### 复制和查找回复时保持 Markdown 语义

DeepSeek 负责的 Markdown 与历史回复回归先失败 11 项，修复后 `tests/markdown.test.ts` 与 `tests/history-replies.test.ts` 共 40 项通过。所有输入都来自合成回复，渲染仍经过原生 MarkdownRenderer 和 DOM 二次加固。

| ID | 用户在做什么 | 原有阻碍 → 修复结果 | 证据 |
| --- | --- | --- | --- |
| R2-064 | 点击回复里的 Obsidian 双链和脚注 | 安全层删除所有非 http(s)/mailto 链接 → 保留可用的内部和脚注链接，同时拦截危险 scheme | keeps renderer-generated internal and footnote links |
| R2-065 | 复制带自动链接的回复 | 合法 https 和 mailto 被转义成普通文本 → 保留可点击的安全自动链接 | preserves safe https and mailto autolinks |
| R2-066 | 查看大写语言标记的代码 | ```JSON 被当成危险主动围栏 → 归一为小写 json，不再误报 | normalizes uppercase passive code fence languages |
| R2-067 | 从列表围栏旁阅读回复 | 同级列表项和引用被误当成围栏续行 → 越界内容按正文净化 | sibling list items and blockquotes outside a list-opened fence |
| R2-068 | 阅读跨段落的未闭合行内代码 | 后续列表、图片和标题被代码范围吞掉 → 在 Markdown 块边界结束扫描 | stops inline code spans at Markdown block boundaries |
| R2-069 | 复制带标题的安全链接 | 链接标题被丢弃 → 保留双引号、单引号和括号标题 | preserves safe inline link titles |
| R2-070 | 打开带空格文件名的安全链接 | 尖括号目标被判危险 → 编码空格并保持引用定义可用 | angle-wrapped link destinations containing spaces |
| R2-071 | 在历史回复中查找包含 emoji 的结论 | UTF-16 截断拆开 emoji，字数不准 → 按 Unicode code point 摘录和计数 | Unicode code points without splitting astral characters |
| R2-072 | 从历史中复制一条分段助手回复 | 连续助手段落被拆成多个历史项 → 合并为一个可复制回复 | multi-part assistant reply together in history |
| R2-073 | 用全角或组合字符筛历史 | CAFÉ、全角 API 和 NFD 文本匹配失败 → 统一 NFKC 检索 | Unicode normalization forms and full-width input |

### 切换会话和重载后保留工作现场

DeepSeek 负责的会话状态、快照与知识绑定回归先失败 10 项，去重后保留 9 项，三套件共 55 项通过，侧栏与控制器相邻回归 208 项通过。

| ID | 用户在做什么 | 原有阻碍 → 修复结果 | 证据 |
| --- | --- | --- | --- |
| R2-074 | 在两个历史会话之间切换 | 当前笔记和关系模式串到另一个会话 → 每个线程恢复自己的上下文默认值 | isolates the active-note and Related mode |
| R2-075 | A 会话开启二跳后切到 B | 二跳深度在标签间串用 → 随线程暂存和恢复 | keeps two-hop Related expansion with the session |
| R2-076 | A 排除一篇 Related 笔记后切到 B | 排除列表影响其他会话 → 按线程隔离排除集合 | keeps excluded Related notes isolated |
| R2-077 | 只固定笔记还没有输入草稿就访问历史 | 固定关系被历史切换清掉 → 纯上下文状态也进入暂存 | preserves a pinned note across a history visit |
| R2-078 | 重载插件后寻找“返回暂存草稿” | 返回入口消失 → 快照持久化入口和标题 | restores the parked-draft Return banner |
| R2-079 | 重载后返回带引用和知识绑定的草稿 | 只恢复文字，引用、关系和绑定丢失 → 暂存完整上下文状态 | round-trips a parked draft with its context and knowledge binding |
| R2-080 | 暂存草稿超过保留上限 | 保留较早草稿而丢掉最新工作 → 从尾部保留最新项 | keeps the newest parked drafts |
| R2-081 | 笔记 Properties 使用 Project 或 T3_Project | 大小写不同导致项目会话无法绑定 → 保持字段优先级并忽略大小写 | recognizes project frontmatter keys regardless of casing |
| R2-082 | 对知识会话继续追问并重新绑定笔记 | 会话标题被最新问题覆盖 → 常规重链保留原任务标题 | keeps the original task title when a follow-up re-links |

### 连接设置和首次配对的用户流程

DeepSeek 负责的设置与首次连接回归先失败 11 项，修复后 settings、settings-tab、smoke、input 四套件 41 项通过。未触碰正式连接配置。

| ID | 用户在做什么 | 原有阻碍 → 修复结果 | 证据 |
| --- | --- | --- | --- |
| R2-083 | 远程配对失败后点击保存 | 表单回写旧的空地址，刚采用的服务器被清掉 → 失败后保留采用的 origin | keeps the adopted remote origin in the form after a failed pairing |
| R2-084 | 配对前先改默认模型 | 成功配对重建表单，未保存模型修改消失 → 只同步服务地址字段 | keeps unrelated unsaved settings edits |
| R2-085 | 表单里输入新服务地址再粘贴一次性码 | 配对仍使用旧设置地址 → 纯配对码先采用当前表单地址 | pairs a one-time code against the server address entered |
| R2-086 | 清空默认 Provider 或模型后保存 | 页面提示成功，实际回退或保存非法值 → 保存前明确校验并阻止写入 | rejects an empty or malformed default provider and model |
| R2-087 | 编辑本地模型预设时写错一行 | 非法行被静默丢弃 → 报告全部错误行的 1-based 行号 | rejects malformed local model preset lines with their line numbers |
| R2-088 | 保存带空格和尾部斜杠的服务地址 | 实际持久化值已规范化但输入框仍显示旧文本 → 回填真实值 | shows the normalized values that were actually saved |
| R2-089 | 保存模型时同时采用配对 origin | 排队的模型修改被旧设置快照覆盖 → 在保存队列中合并最新设置 | keeps a queued settings change when pairing adopts a server origin |
| R2-090 | 切换配对服务器时已有未发送草稿 | 旧服务器键下草稿没有落盘 → 采用新 origin 前先捕获所有打开视图快照 | flushes the open view snapshot under the previous server |
| R2-091 | 使用 vendor/model@版本号 | 合法模型标识被设置层拒绝 → 统一字符规则允许 @ | accepts provider-owned model identifiers that contain an at-sign |

### 长对话运行、审批和回滚时保持用户看到的状态

DeepSeek 负责的运行投影回归先失败 10 项，修复后 protocol、store、transcript 定向 74 项通过。第 8 项合并了同一 file-change 场景中的风险分类和文件 Diff 丢失，避免重复计数。

| ID | 用户在做什么 | 原有阻碍 → 修复结果 | 证据 |
| --- | --- | --- | --- |
| R2-092 | 运行中查看待处理请求数量 | 没有 status 字段的真实 pending 摘要没有计数 → 按未明确完成处理，显式 resolved/cancelled 仍排除 | counts a real pending runtime request summary |
| R2-093 | 重载或从 bounded snapshot 恢复长对话 | shell 状态、最后完成时间和未读标记回到默认值 → 从有限投影重建 | hydrates shell status, latest run completion, and unread state |
| R2-094 | 同时有排队和运行中的任务 | held 或较早任务被误选成当前运行 → 忽略 queueHeld，按最高活动序号选择 | selects the latest unheld and highest-ordinal active run |
| R2-095 | 运行中再排队一条消息 | 排队任务抢占当前运行，旧运行完成又清掉最新状态 → active 和 latest 分开归约 | keeps the running run active while a queued run is created |
| R2-096 | 运行期间改线程标题 | thread 元数据事件把运行态重置为空闲 → 合并元数据后重推导运行字段 | keeps derived running status and latest run |
| R2-097 | 回滚一次运行后查看消息和用量 | 撤销的消息、步骤和压缩用量仍显示 → 过滤 rolled_back 投影并重算用量 | hides undone messages and uses the previous compaction |
| R2-098 | 审批文件变更 | 文件变更缺少写入风险、文件名和 Diff 关联 → 归一为 write/high 并展示文件摘要、Diff 和关联步骤 | projects the changed file and diff into a file-change step and pending approval |
| R2-099 | 等待用户输入或不可恢复请求 | 所有 pending request 都被渲染成可操作审批 → 只展示可恢复项，仍准确统计用户输入等待 | does not expose pending user-input or non-resumable requests as actionable approvals |
| R2-100 | 查看 Provider 失败或系统提示的展开详情 | 详情为空，用户只能看到无意义的步骤标题 → 投影 failure.message 和 system notice message | projects provider failure and system notice text |

### 100 项闭环后的顺序审批硬化

这项硬化不改变 R2-001 至 R2-100 的计数。它来自最终真机复核中的一个顺序操作场景，先在 `tests/edit-review-modal.test.ts` 复现失败，再通过写入代次和刷新门禁修复。全量测试 1123 项通过。

| ID | 用户在做什么 | 原有阻碍 → 修复结果 | 证据 |
| --- | --- | --- | --- |
| R2-hardening-01 | 同一篇笔记有两张编辑卡，先接受第一张再接受第二张 | 第二张卡先进入必然失败的写入流程，用户才看到 revision 错误 → 按目标笔记和回链来源记录写入代次，点击前要求刷新最新 Diff | sequential same-note approval guard |

### 100 项闭环后的失效弹窗整体反馈硬化

这项硬化不改变 R2-001 至 R2-100 的计数。真实 Obsidian 复核中，标签或会话失效后只有触发检查的卡片变灰，弹窗内其他卡片仍显示可操作。实现改为登记整个弹窗的 proposal controls 和状态节点，任一 stale 原因出现时锁存失效原因，统一禁用接受、拒绝、刷新和长 Diff 展开，并保留已写入或已拒绝卡片的终态。新增多卡片回归测试，覆盖迟到刷新结果和上下文恢复都不能重新启用控件的路径。

| ID | 用户在做什么 | 原有阻碍 → 修复结果 | 证据 |
| --- | --- | --- | --- |
| R2-hardening-02 | 审阅多项编辑时标签或会话失效 | 只有当前卡片被禁用，其他卡片仍显示接受、拒绝或刷新 → 整个审阅弹窗统一显示失效原因并禁用所有 proposal controls | `tests/edit-review-modal.test.ts` 两卡片 stale 回归；Obsidian 1.16.2 隔离测试库加载 `main.js` 285,469 B，SHA-256 `7742C2DD353206BB1EB068242B63A316C322C1A790D385E672AF58ACF4114BA4` |

### 2027-01-01　从历史回复回到当前审批

R2-hardening-03 补验 R2-092、R2-097 至 R2-100。用 Vitest 的 JSON 报告核对 R2-001 至 R2-100 的证据列，100 个编号分别命中 100 个不同的通过用例。以下操作归入这批场景。

| 用户操作 | 验收结果 | 复核入口 |
| --- | --- | --- |
| 看完历史回复，按 Esc 回到笔记 | 临时读取完成即释放详情。最后一个监听者离开、服务端结束订阅或重连尚未同步时，旧审批无法提交 | `tests/rpc-backend.test.ts` 中的 `R2 approval badges in thread history` 和 `delayed HTTP snapshot after` |
| 回滚后重命名会话，再从右键菜单置顶 | 两种事件顺序都清除撤回的待处理标记，保留新标题。另一会话更新时，当前菜单继续生效 | `keeps the newer title`、`removes a withdrawn waiting row`、`does not invalidate an open pin menu` |
| 在启动和刷新过程中处理新审批，再用右键菜单置顶 | 迟到的查询不能覆盖新徽标。同样内容再次推送时，已打开的菜单可用。目标变化后旧操作被拒绝 | `R2 retains a live approval`、`returns the live history`、`keeps a pin action usable` |
| 同一会话发起下一项审批 | 区分同一运行的新请求、被回滚的排队任务和仍在等待的请求。旧协议在后续改名时也不会恢复已撤销的摘要 | `tests/protocol-v2.test.ts` 中的 `legacy approval`、`withdrawn legacy summary` |
| 核对文件修改，再切到另一标签 | 从当前请求和关联步骤重建差异，保留已输入的反馈。旧控件失效，迟到回执不会把原卡片带到新标签 | `R2 updates the diff`、`R2 keeps a file approval`、`tests/sidebar-view.test.ts` 中的 `R2 approval cards across file changes and tabs` |
| 周会、月会两篇笔记同时有修改 | 按 T3 CodexAdapter 提供的强原生标识匹配不同节点上的工具与审批。指定步骤尚未收到时，不借用其他笔记，文件读取和权限请求也不会显示上一条命令 | `pairs separate Codex tool`、`waits for the named change`、`ignores a conflicting tool`、`separate from earlier commands` |
| 在另一处处理其中一项审批后回到 Obsidian | 空摘要按序号撤销，旧版已处理或已取消摘要按请求 ID 撤销。迟到的 HTTP 或 WebSocket 快照无法重新启用旧操作，同轮其他请求仍可提交 | `only withdraws requests older`、`legacy summary across a delayed snapshot`、`approval out of a delayed HTTP resync` |
| 历史菜单打开时另一条会话更新 | 保留原行或管理按钮的焦点，第一次 Esc 只关闭菜单，第二次回到历史入口 | `returns to the history row`、`while another thread changes under the open menu` |
| 在窄栏查看一项新增、删除或修改 | 操作和路径完全相同时合并中英文摘要，保留行数和额外授权范围。点击才读取文件差异，过期结果丢弃，失败可重试 | `shows the absolute path once`、`reads a projected file only once`、`discards delayed approval text` |
| 展开多条工具输出，边看回复边复制 | 步骤和审批区分别滚动，回复更新时保留工具正文的选区与滚动位置。步骤标题、提示及正文都脱敏 | `keeps four expanded tools`、`preserves selected tool output`、`redacts the approval step label` |

在 Obsidian 1.16.2 专用库中用 agent-browser 执行「插入历史回复」。最初有 6 个会话，5 个标签中 4 个绑定会话。修复前后均显示 15 条候选，按 Esc 后额外保留的已同步详情从 2 份降到 0 份。完成两次审批后关闭测试标签，此时共 7 个会话、17 条候选，打开和退出选择器时都只保留原先的 4 份详情。

通过右键和 Shift+F10 打开 Obsidian 原生菜单，均可使用置顶、稍后处理、标记完成和切换已读状态。键盘打开菜单后按方向键，用本地 Store 临时更新另一行来触发列表重绘。修复前焦点落在页面主体，按 Esc 会跳到编辑器。修复后重建行仍持有焦点，第一次 Esc 留在当前行，第二次返回历史入口。测试结束后还原列表。

#### DeepSeek 实际审批

在本机 T3 Code 的同一条 `commandcode/deepseek/deepseek-v4.1-flash` 会话中，显式上下文模式只发送当轮合成指令，附加来源为 0，权限为需要审批。两次均要求通过一次 `apply_patch` 新增测试笔记，然后在侧栏查看差异并拒绝。两次请求 ID 不同，回执均为 `resolved/decline`，文件步骤及审批步骤均为 `cancelled`，两份文件均未创建。

| 实测构建 SHA-256 前缀 | 300 像素侧栏中的观察 |
| --- | --- |
| `66AC8F41` | 工具和审批的节点 ID 不同，强原生标识相同。收到的摘要省略正文，点击后读取到 7 行、412 字符的差异。重放该摘要时路径显示了两次，卡片内容高达 299 像素，预览按钮和拒绝按钮都在首屏之外。 |
| `4A5DE9F3` | 重放第一份摘要时，折叠区内容高度为 198 像素。第二次真实请求只出现一次新路径，高风险提示、预览和拒绝按钮均可见。差异共 7 行、403 字符，展开自动滚入视野，鼠标拖选正文 6 字成功。折叠并拒绝后，徽标从 1 回到 0。 |

#### 受控事件回归

在同一插件实例中用受控 RPC 事件重放有界快照和单条差异更新。按本机 T3 Code 的 CodexAdapter 构造工具与审批的节点 ID 不同、强 `nativeItemRef` 相同的事件。修复前文件名和差异都缺失，原按钮仍触发 1 次模拟提交。修复后显示「周会.md」和「周五」，更新后仅显示「下周一」，旧按钮触发 0 次模拟提交。回滚后卡片消失。省略原生标识的兼容场景也通过。

在最终构建重放带增删行数的摘要，标题显示「修改 周会.md · +1 · -1」，路径仅出现一次。差异预读 0 次，连续两次点击只触发 1 次读取。旧版本响应被丢弃，读取失败后可重试，长差异以纯文本显示并脱敏、截断，折叠后重新展开复用已有内容。展开 4 条工具输出后仍可滚到审批按钮。选中步骤正文后追加回复，选区仍在，滚动位置保持 80 像素。

另用侧栏夹具验证拒绝理由保留、标题和无障碍名称脱敏、当前按钮单击触发 1 次模拟提交。受控事件使用本地计数器接收审批，结束后恢复原会话数据。
