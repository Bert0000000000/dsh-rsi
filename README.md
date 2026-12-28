# dsh-rsi

DeepSeek Harness 的 RSI（Recursive Self-Improvement）工具包：把 Harness² 的 Propose–Probe–Compose 循环固化为 12 个全局工具，补齐「失败证据自动收集 → 反思任务卡 → 巡检摘要 → 提案审核 → 采纳（冒烟 + 回滚）→ 教训沉淀」闭环。左侧栏只有一个**「RSI 改进」**入口，以铺满主面板宽度的响应式工作台统一展示全局实验总览、跨工作区账本、实时经验教训，以及本机 OpenViking 服务、分类记忆与抽取任务；工作区与账本数据、OpenViking 面板均支持手动刷新。支持 DSH 0.3 系列与 0.4 系列：兼容 0.4 将工作区主目录移入默认 Environment（`workspace.path` → `environments.mainDirectory(defaultEnvironmentId)`）的模型变化。工作区写入限制在 `.rsi` 目录（以及 adopt 允许的 harness 文件）内。

## 工具

| 工具 | 作用 |
| --- | --- |
| `rsi-plan` | 创建一轮实验：统一任务 T + 候选 harness 变体（可给 `edits` 按 8 组件合成），可配 `repeats`（默认 3）、`mode`（parallel/sequential）、`budget`、`minPassRate`、`parent`；落盘任务/评分表/变体文件并返回每个 probe 的启动指令（模型用 subagent 工具执行） |
| `rsi-run` | 实验状态机（只读）：按变体 × 重复扫描 probe 产出（`done/partial/empty`），报告 `repeats/mode/budget/parent/children/archived/meta`，对缺失的 `(variant, repeat)` 重放启动指令 |
| `rsi-collect` | 按 rubric 逐次评分并按重复聚合（均值/标准差/passRate），生成 report.md/report.json（含 `repeats/minPassRate/failedVariants/rubricHashVerified`）。评分表只读 `rubric.json` 并与创建时的 sha256 比对 |
| `rsi-compare` | 对比式探测：对同一实验两个变体的第 k 次产出做目录级 diff（only-a/only-b/changed/same），写 `compare/<a>__vs__<b>/r<k>/compare.{md,json}`；可回写 `judge{winner,reason,confidence}` |
| `rsi-archive` | 实验归档：`archive`（移到 `.rsi/runs/_archive/<ts>-<runId>` 并标记）、`restore`、`list`（同时给出 parent→children 血缘） |
| `rsi-audit` | probe 写隔离审计：扫描实验 `createdAt` 之后工作区内（`.rsi` 之外）被写入的文件，暴露越界写 |
| `rsi-adopt` | 采纳 harness 改动：**必须传 `proposalId` 且提案为 `approved`**。workspace 模式（AGENTS.md / .agents/**/SKILL.md / `.rsi/**` 排除 bundles|evidence|state|proposals|backups）先备份、后写入，再跑冒烟（可选 `smoke{command,timeoutMs}` + js/json/非空检查），失败自动回滚；preset-bundle 模式落盘 cordis.patch.yml 到 `.rsi/presets/` 并返回 plugin_manager 安装指令 |
| `rsi-status` | 查看实验、教训条目/行数、备份、preset bundles、提案库分布、反思卡/巡检摘要数量、最近反思与摘要时间、状态文件错误（`stateError`） |
| `rsi-evidence` | 读取自动收集的失败证据（列文件 / 按文件读最近记录） |
| `rsi-propose` | 基于证据起草提案写入 `.rsi/proposals/<ts>-<slug>.md` 并登记 `index.json`（`draft`）；`basedOnEvidence` 为空直接拒绝 |
| `rsi-review` | 审核提案：`list` / `approve` / `reject`，改状态并同步改写提案 md 的状态行 |
| `rsi-lesson` | 教训库：`add` 追加（正文去重）、`list` 读取最近条目、`candidates` 查看自动候选；Agent 可用 `approve` / `reject` 写明理由自主裁决，`undo` 撤回自动受管条目；`rsi-adopt` 采纳时也会自动追加 |

## 实验生命周期（B 批）

```
rsi-plan  →  variants/<n>-<label>/{harness.md,edits.json}
             probes/<n>-<label>/r<k>/         （repeats>1 时；旧实验无 r<k> 按单次兼容）
rsi-run   →  逐 (variant, repeat) 看 done/partial/empty，给出补跑指令
rsi-collect → 逐次评分 → 变体聚合（executed/passRate/mean/stdev）→ report.md/json
rsi-compare → 两变体同一 k 的产出 diff + 可选裁判结论
rsi-archive → .rsi/runs/_archive/<ts>-<runId>，索引保留 parent/children 血缘
```

- 聚合判定：**执行齐全部重复** 且 `passRate ≥ minPassRate`（默认 1）且 **均值 ≥ passScore**；缺跑的重复按 0 分计入 passRate，任一次有机器项失败即该次未通过。
- `budget` 默认 24，`variants × repeats > budget` 时 `rsi-plan` 直接拒绝；`config.json` 记录 `repeats/minPassRate/mode/budget/parent/rubricRuleVersion/meta`（node/platform/arch/gitHead/cwd/createdAt）。
- `variants[].edits` 只能改 8 个组件之一：`system-prompt`、`guardrails`、`memory`、`skills`、`tool-guidance`、`scripts`、`subagents`、`plugins`；不给 `edits` 时回落到整份 `harness` 文本。
- 运行索引 `.rsi/runs/index.json`（原子写，坏 JSON 转 `.corrupt-<stamp>.bak` 并保留原文件）。

## 自动闭环（Tier 3 + Tier 4）

```
tools/result(isError)           ┐
agent/error                     ├→ .rsi/evidence/<session>.jsonl（先脱敏再落盘）
session/event（差评 message-put）┘        │
                                          │ 每轮 turn/end（session/event）
                              ▼
                新增证据 ≥ 3 且距上次 ≥ 5 分钟
                              │
                              ▼
             .rsi/inbox/reflect-<ts>.md（反思任务卡）
                              │  未消化反思卡 ≥ 3 张
                              ▼
             .rsi/inbox/digest-<ts>.md（巡检摘要：来源/工具排名/待审提案）
                              │
                              ▼
  rsi-evidence → rsi-propose(draft) → rsi-review approve
                              → rsi-adopt(proposalId) → applied → rsi-lesson 沉淀
```

- 差评证据经 `session/event` 观察 `feedback/message-put`：DSH 0.3.x 已移除旧的 `feedback/committed` 事件，只记录 `rating === 'negative'` 的提交，过赞与 `feedback/message-delete` 不入证据库。
- 水位与冷却记在 `.rsi/state/reflection.json`：反思按会话隔离，摘要用已消化清单（`digestConsumed[]`）判定未消化卡片。状态文件损坏会转存 `.corrupt-<stamp>.json` 并在 `rsi-status` 的 `stateError` 中告警。
- 证据写入前经 `redactSecrets` 脱敏（OpenAI/AWS/GitHub/Slack 令牌、JWT、`Bearer` 头、`api_key|token|secret|password` 赋值），再按 500 字符截断；证据文件超 200 行或 200KB 时轮转 `.1.jsonl`。
- 反思卡与巡检摘要只做提示与证据摘要，不自动改任何 harness 文件；采纳必须经过 `rsi-review approve` + `rsi-adopt`。
- 总览与账本面板保持只读，提案审核与采纳仍在对话里用 `rsi-review` / `rsi-adopt` 完成；自动教训面板的批准/拒绝/撤回只作用于模型提炼的经验条目，不是 harness 改动采纳。

## 自动教训提炼与 Agent 自主审阅（1.13.0，默认）

除了上面的确定性反思，RSI 会像记忆插件一样用大模型自动「总结经验」，但把最终裁决也交给 Agent：每当 RSI 宿主就绪、以及每个回合结束，会扫描已登记工作区的 `.rsi/evidence/*.jsonl`；同一工作区新增至少 3 条未消化失败证据、距上次尝试至少 5 分钟（或手动点「立即提炼」）时，依次做两次独立短调用：

1. **提炼**：用 DSH 当前默认模型从失败证据生成候选经验（标题、标签、触发条件、建议动作、原因、自评置信度、证据引用）。
2. **审阅**：把候选与原始证据交给另一个独立调用，提示词不继承提炼器的「值得入库」结论；按可复现、动作具体、证据充分、非泛泛建议等标准逐条明确 `approve` 或 `reject`，并给出决策理由。只有明确批准且通过校验的候选才自动追加受管条目 `## <时间> · auto-<tag>` 到 `.rsi/memory/harness-lessons.md`，同时记录 `decidedBy: agent`、`decisionNote` 和证据引用。

自动流程默认开启，不再要求用户逐条确认：`lessonsAuto.reviewMode` 默认为 `agent`；需要人工把关时可显式设为 `manual`，此时只生成待确认候选，在面板点「确认入库」或「忽略」。两种模式下均保留可追溯与纠错：候选与拒绝记录保存在 `.rsi/state/lessons-auto.json`，在「RSI 改进 → 经验教训 → 自动教训提炼」可看到已入库/已拒绝、Agent 决策理由与证据；已入库的自动条目可点「撤回」或让 Agent 用 `rsi-lesson action=undo`（只删除仍与状态一致的自动受管块，不动手工教训）。

安全边界：模型引用必须是本批真实证据，候选会脱敏、去重、校验置信度；审阅模型或提炼模型超时/输出不合法时不入库、不消费证据，冷却后重试。自动入库的是**操作经验**，自评置信度不是验证结论；`rsi-adopt` 的机器评分、冒烟与回滚仍是 harness/技能/配置改动的唯一采纳门禁，自动教训流程不会直接改这些文件。可传入 `lessonsAuto.enabled: false` 关闭；独立调用会产生 Token 消耗，若当前没有默认模型则记录错误，不写入候选。

历史积压也由 Agent 自主清偿：升级前 `manual` 模式留下的 pending 不会永久等待用户确认。在 `agent` 模式下，即使没有新的失败证据，后台也会按 `lessonsAuto.reviewBatchSize`（默认 12、范围 4–20）分批复审全部 pending；较新的候选优先，每批完成后立即落盘并刷新教训库。与已入库教训标题重复的旧候选不调用模型，直接以可审计理由拒绝。模型审阅失败时已落盘批次保留、未处理项继续 pending，在冷却窗口后自动重试；复审不会把任何证据标记为已消费，也不改变 `manual` 模式的人工待确认行为。面板同时展示 `backlogReviewed`、批准/拒绝批次数和剩余量。

## 全局总览与跨工作区经验账本

安装后左侧栏只有一个「RSI 改进」入口：主页面顶部的「实验总览」读取所有已注册工作区的 `.rsi`，合并实验、证据、教训与提案，可按工作区筛选并点开记录查看详情；下方继续展示实时经验教训、OpenViking 记忆与工具速查。该总览只读，不会修改 harness。

- **手动同步**：账本页「同步账本」把所有工作区的教训/提案汇总到 `~/.dsh/rsi`（`ledger.json`、`lessons.md`）。
- **自动同步**：`rsi-lesson` 或 `rsi-adopt` 成功后，Host 自动把当前工作区的经验并入账本；无需再点同步。
- **跨工作区复用**：账本只提供证据索引，不会自动改任何文件；`rsi-adopt` 仍要求 approved 提案和冒烟检查。
- **失败证据**：`tools/result` 失败、`agent/error`、差评反馈继续写入各工作区 `.rsi/evidence`；账本按 `sources` 记录来源工作区。

> 账本是 profile 级（`~/.dsh/rsi`），不是某次会话的私有数据；所有工作区共享同一份经验索引。

## rubric 机器评分项

| kind | 语义 |
| --- | --- |
| `file-exists` | probe 目录内 path 文件存在且非空（0 字节 / 只有空白判失败） |
| `line-count` | 文件行数在 min~max 区间 |
| `regex-all-lines` | 所有行匹配 pattern 正则 |
| `regex-last-line` | 最后一行匹配 pattern 正则 |
| `contains` | 文件内容包含 pattern 子串 |
| `command` | 在 probe 目录执行 `run` 命令，退出码等于 `expectExit`（默认 0），可选 `pattern` 匹配 stdout+stderr；超时上限 60s |
| `manual` | 人工评审（ok=null，collect 汇总进「待人工评审」清单） |

`passScore` 为加权及格分（必须是 > 0 的有限数字）；每次得分 = Σ(通过项 × weight)。判定规则：**任一次中任一机器评分项失败即判该次未通过**，变体还需执行齐重复次数、`passRate ≥ minPassRate`、均值 ≥ `passScore`；顶层 `passed` 要求所有变体都通过。`manual` 项不进分母。变体目录以 `variants/` 为准，缺对应 `probes/` 目录记 0 分。

正则安全（C5）：`pattern` 长度 ≤ 1000、输入 ≤ 512KB，拒绝嵌套量词与反向引用，`vm` 内带 250ms 超时执行，防 ReDoS。

## 典型一轮 P-P-C

1. `rsi-plan`：task=T，variants=[基线, 候选 edits A]，repeats=3，rubric=机器可判项（含必要时 `command`）。
2. 模型按 instructions 用 subagent 为每个 `(变体, 第 k 次)` 启动**全新**子代理，任务文本完全一致，只有 harness 约束不同；probe 只能写自己的 `probes/<n>-<label>/r<k>/`。
3. `rsi-run`：查看谁还空着，按指令补跑；`rsi-audit` 检查有没有越界写。
4. `rsi-collect`：得到逐次分数与聚合判定。
5. `rsi-compare`：对关键差异做行为对比，必要时让裁判子代理给 `judge`。
6. 有稳定差异 → `rsi-propose` → `rsi-review approve` → `rsi-adopt`（冒烟通过才落教训、标 applied）→ `rsi-lesson`；无差异 → 不采纳，把结论记进 harness-lessons.md。
7. 收尾 `rsi-archive` 归档老实验。

## 单测

```bash
node --test "test/*.test.mjs"
```

- `test/integration.test.mjs` 用 fake ctx 注册全部 12 工具，覆盖 plan→重复→collect、compare+judge、预算/非法 edits 拒绝、archive/restore、audit、adopt 冒烟回滚与门禁、证据脱敏与 `feedback/message-put` 差评采集，以及只读教训 API 的登记工作区过滤与同源校验、OpenViking 只读接口、自动教训 API 的同源 JSON 校验与动作分发、Agent 用 `rsi-lesson candidates/approve/reject/undo` 自主检视与裁决、webServer 晚于 RSI 就绪时的延迟注册和纯 CLI 场景；`test/lessons-auto.test.mjs` 覆盖阈值/冷却/模型失败重试、引用与置信度校验、默认两阶段自主审阅（明确批准才入库、较弱项自动拒绝）、审阅失败/格式错误不消费证据、默认不落 pending/人工模式兼容、历史 pending 无新证据时的分批自主复审、重复标题直拒、批次失败保留进度与冷却后继续、新证据处理后续审旧队列、批准入库与撤回。
- `test/overview.test.mjs` 覆盖跨工作区聚合：合并 evidence/lessons、给条目打 workspace 标签、排除没有 `.rsi` 的候选；`test/overview-server.test.mjs` 覆盖 Host 路由注册：prefix/path/auth，空 ctx 的安全跳过，以及 DSH 0.4 `workspaceRegistry` 通过默认 Environment 解析目录；`test/integration.test.mjs` 还覆盖 0.4 无 `workspace.path` 的教训库读取与客户端 `workspaces`/`environments` 快照映射；`test/auto-sync.test.mjs` 覆盖 `rsi-lesson` 成功后自动合并到跨工作区账本。
- `test/openviking.test.mjs` 覆盖只读快照聚合、凭证不泄露与请求失败降级；`test/client.test.mjs` 校验只注册一个侧栏入口与一个主页面、全局总览嵌入主页面且旧独立入口已移除、主页面版本、12 工具速查、真实教训加载/刷新/失败/空状态、手动模式待确认按钮与默认 Agent 模式的已入库/已拒绝理由和撤回展示、OpenViking 面板加载/筛选/刷新/失败状态和独立滚动容器布局。
- 代码按职责拆在 `lib/`：`fsx`（文件与哈希、原子写）、`schema`（参数编译）、`text`、`redact`、`regex-safe`、`rubric`（评分与聚合）、`compose`（组件合成）、`compare`（目录 diff）、`runs`（run 目录与索引）、`audit`（写隔离扫描）、`overview`（跨工作区聚合与账本）、`overview-server`（总览 Host 路由）、`openviking`（只读快照聚合）。不引入任何 npm 依赖。

## 约束

- 所有工具都要求显式传 `cwd`（工作区绝对路径）；文件写入通过路径前缀 + realpath 校验限制在 cwd 内。
- `.rsi` 目录位置固定（不可通过插件 config 配置，本版本未导出 Config）；自动提炼可通过传给插件 `apply` 的 `lessonsAuto` 配置覆盖默认阈值/开关。
- `rsi-propose` / `rsi-adopt` 红线：证据为空时拒绝；workspace 模式只允许写 AGENTS.md、`.agents/**/SKILL.md`、`.rsi/` 下非 bundles|evidence|state|proposals|backups 的路径；路径含 `..`、绝对路径或经符号链接逃逸一律拒绝。
- 工具 `parameters` 在 `apply()` 内统一走 `compileParameters` 编译：作者侧 DSL（属性级 `required: true`）必须转成模型端合法 JSON Schema，否则非 PTC 模式下整批工具定义会被 provider 拒绝。

## 目录布局

```
.rsi/
  runs/<runId>/
    task.md             # 统一任务 T
    rubric.json         # 评分表（passScore/minPassRate + items）
    config.json         # 实验元信息（repeats/mode/budget/parent/meta…）
    variants/<n>-<label>/harness.md   # 各候选 harness
    variants/<n>-<label>/edits.json   # 组件级改动（若给了 edits）
    probes/<n>-<label>/r<k>/          # 第 k 次 probe 产出（result.txt / report.md 视为完成）
    compare/<a>__vs__<b>/r<k>/        # rsi-compare 的 diff 与裁判结论
    report.md / report.json           # rsi-collect 汇总（逐次表 + 聚合判定）
  runs/index.json              # 运行索引与血缘（parent/children/archived）
  runs/_archive/<ts>-<runId>/  # rsi-archive 归档目录
  memory/harness-lessons.md    # 教训记忆（rsi-adopt / rsi-lesson 追加）
  backups/<ts>/                # workspace 模式改动前的备份
  presets/<name>/              # preset-bundle 模式产物（package.json + cordis.patch.yml + README.md）
  evidence/<sessionId>.jsonl   # 自动失败证据（已脱敏；超限轮转 .1.jsonl）
  proposals/<ts>-<slug>.md     # rsi-propose 提案正文
  proposals/index.json         # 提案库与生命周期（draft/approved/rejected/applied）
  inbox/reflect-<ts>.md        # 自动反思任务卡
  inbox/digest-<ts>.md         # 自动巡检摘要（多卡聚合）
  state/reflection.json        # 反思（按会话）/摘要水位与已消化清单
```

## 安装

三种方式任选：

1. **profile link（本地开发）**：把本仓库路径加进 `~/.dsh/profiles/<name>/package.json` 的 `dependencies`（`"dsh-rsi": "link:D:/path/to/DSH-RSI"`），并在 `dsh.profile.bundles` 末尾追加 `"dsh-rsi"`，然后重启 DSH。
2. **插件管理器**：DSH 侧边栏「插件」→ 右上「+ 添加插件」→ 输入本仓库路径或 npm 包名安装，然后在「已安装插件」里确认 `dsh-rsi` 为「运行中」。

3. **市场 tarball（v1.5.0 起）**：
   ```bash
   dsh plugin --profile web add -w "https://github.com/Bert0000000000/dsh-rsi/releases/download/v1.5.0/dsh-rsi-1.5.0.tgz"
   ```

安装后 12 个 `rsi-*` 工具出现在模型工具集中（PTC 模式下以程序内 SDK 声明出现）。客户端只提供一个菜单入口和一张统一主页面。主页面取消 `1160px` 居中限宽，使用页面全部可用宽度：顶部是全宽标题与分区快捷导航；实验总览独占整行并给详情区分配更多宽度；其下的实时经验教训与 OpenViking 记忆等宽并排成数据双栏，两栏列表各自限制在 `clamp(300px, 52vh, 560px)` 高度内滚动，避免记忆较多的长列表把页面无限拉长、留下大片空白；OpenViking 卡片最小宽度降至 `240px`，在 1600px 等中等宽度桌面上右栏仍能排成两列紧凑卡片；自改进闭环与快速开始按 `1.42fr / 0.88fr` 并排成指引双栏，工具速查固定双栏；宽度不足 `1380px` / `1100px` / `900px` 时逐级折叠为单列，窄屏下仅收紧间距、不放大字号：

- **左侧一级菜单「RSI 改进」**：图标 + 菜单行，点击进入主页面。顶部内嵌的「实验总览」聚合所有工作区的实验、证据、提案、教训和账本，可按工作区筛选并查看记录详情；账本页可手动同步，`rsi-lesson` / `rsi-adopt` 成功后也会自动同步到 `~/.dsh/rsi`。其下「经验教训」实时读取已登记工作区的 `.rsi/memory/harness-lessons.md`（按项目分组显示标签、时间与正文，支持手动刷新）；「OpenViking 记忆」只读展示本机服务健康与就绪检查、版本/身份/地址、按分类筛选的记忆卡片（标题、路径、摘要、更新时间）和最近任务状态计数，支持手动刷新与加载/错误/不可用状态；下方保留自改进闭环、12 个工具速查与可直接对 Agent 说的示例指令。只读接口 `GET /rsi/api/lessons` 与 `GET /rsi/api/openviking` 均要求已认证且同源的 `x-rsi-client: 1` 请求：前者只枚举 `workspaceRegistry` 中登记的工作区，不接受任意文件路径；后者服务端读取本机 OpenViking 配置并访问 `/health`、`/ready`、个人记忆目录与 `/api/v1/tasks`，API Key 仅用于服务端请求，绝不下发到浏览器。远端 v1.5.0 的 `/rsi-overview/api/overview` 与 `/rsi-overview/api/sync` 保留供内嵌总览使用。
- **会话侧栏「RSI 改进」section**：当前会话的实验、证据、提案与采纳审核速查。两处均为操作指引，实时数据以对话中的 `rsi-*` 工具返回和当前工作区 `.rsi/` 文件为准。

## 调研

Harness² 的方法、社区 `dsh-harness2` 在 DSH 里的调用链、成本与可借鉴点，见 [docs/harness2.md](docs/harness2.md)。

## 版本

- 1.13.0：补齐历史候选的自动清偿：`reviewPendingBacklog()` 在 Agent 模式下按新到旧、每批最多 12 条独立审阅全部 pending，逐批落盘、可中断续跑；与已入库 title 重复的旧候选直接可审计拒绝；无新证据时仍会触发，不消耗 `seenEvidence`；新证据成功处理后也会继续复审旧候选并汇总结果。补齐 `reviewBatchSize` 配置（4–20），教训库去重识别自动条目正文标题；新增 4 个回归测试覆盖批处理、手动模式隔离、重复、失败恢复和两阶段联动，版本号 1.13.0。
- 1.12.0：自动教训提炼默认进入 **Agent 自主审阅**模式：提炼后追加独立的审阅调用，逐条明确批准或拒绝并记录 `decidedBy: agent` 与 `decisionNote`，通过者自动写入教训库（仍为可撤回的自动受管条目），拒绝项保留可审计记录；`reviewMode: manual` 保留人工确认兼容。新增 `rsi-lesson candidates/approve/reject/undo` 工具动作供 Agent 检视与纠错；教训 UI 展示 Agent 自主模式、决策理由、已拒绝/已撤回，并保留撤回能力；补两阶段审阅、失败不消费证据、工具联动与 UI 回归测试，版本号 1.12.0。
- 1.11.0：适配 DSH 0.4.0-rc.1 的工作区目录模型。服务端教训读取与跨工作区总览不再假设 `workspace.path` 存在，而是优先兼容旧路径，再从 `workspaceRegistry.environments.mainDirectory(defaultEnvironmentId)` 解析默认 Environment 的主目录；客户端教训面板从 `workspaces` 的 `defaultEnvironmentId` 与 `environments` 快照的 `resources[0].path` 映射出工作区目录；`engines.dsh` 扩为 `>=0.3.0-rc.2 <0.5.0-0`。保留 0.3 旧字段回退，新增 DSH 0.4 兼容回归测试，版本号 1.11.0。
- 1.10.0：新增基于当前默认模型与真实失败证据的自动教训提炼器；自动提炼只生成待确认候选，支持在 RSI 页面确认入库、忽略、撤回与立即提炼，保留证据引用、脱敏、阈值/冷却与模型失败重试；补自动提炼单测与同源动作 API 测试，版本号 1.10.0。
- 1.9.0：全宽重设计「RSI 改进」主页面，去掉 `1160px` 居中内容列；顶部增加分区快捷按钮与通栏底板，实验总览保留固定高度但收窄列表列上限，把加宽的横向空间让给详情；经验教训与 OpenViking 记忆等宽并排为数据双栏，各自限制高度并在栏内滚动，记忆卡片采用 `240px` 最小宽度以在中宽桌面保持两列，自改进闭环与快速开始并排为非对称指引双栏，工具速查固定双栏；在 1380px / 1100px / 900px / 760px 断点折叠，保持所有原有功能和独立滚动；补全宽 CSS、分栏结构、受限滚动与导航回归测试，版本号 1.9.0。
- 1.8.0：合并两个冗余侧栏菜单：移除独立「RSI 总览」注册，将其实验总览与账本嵌入唯一入口「RSI 改进」主页面，保留全局总览的筛选/详情/同步、实时经验教训、OpenViking 只读面板和会话侧栏；补单入口与嵌入布局回归测试。
- 1.7.0：合并远端 v1.5.0 的「RSI 总览」与跨工作区经验账本，同时保留本分支的「RSI 改进」主页面、实时经验教训和只读 OpenViking 面板；两个侧栏入口和两项只读 API 可同时使用。OpenViking 面板新增 `lib/openviking.js` 聚合本机服务健康/就绪检查、个人记忆目录分类与摘要、最近抽取任务计数；新增同源只读接口 `GET /rsi/api/openviking`，凭证由服务端从 `OPENVIKING_URL`/`OPENVIKING_API_KEY` 或 `~/.openviking/ovcli.conf` 解析且永不下发到客户端；网络失败返回可解释的 503，任务接口异常时记忆面板仍可用；补接口安全、配置解析、降级与客户端加载/筛选/刷新/错误状态测试。
- 1.6.2：修复 DSH 更新后左侧「RSI 改进」报「读取教训库失败 HTTP 404」：HTTP 只读接口原先在 `apply()` 时只查询一次 `webServer`，当它比 RSI 晚就绪时会被静默跳过；改用 Cordis 子插件 `ctx.inject(['webServer'], …)` 等 HTTP 服务就绪后再注册 `/rsi/api`，并用子作用域的 `effect` 管理路由释放。12 个工具仍独立注册，纯 CLI 无 webServer 时不受影响；补延迟注册与纯 CLI 回归测试（35 项）。
- 1.6.1：修复左侧菜单主页面无法滚动：`rsi-page` 改为占满主面板高度（`height:100%; min-height:0`）的独立纵向滚动容器（`overflow-y:auto`、`overscroll-behavior:contain`、`scrollbar-gutter:stable`），内容移入 `rsi-page-inner` 居中列，滚动条贴在主面板边缘；补布局单测。
- 1.6.0：左侧菜单主页面新增「经验教训」实时面板：经 Host 只读接口读取所有已登记工作区的 `.rsi/memory/harness-lessons.md`，按项目分组展示标签/时间/正文，支持加载、刷新、错误与空状态，顶部徽标显示教训总数；接口要求认证 + 同源标记并拒绝任意路径；补客户端异步渲染与 API 安全单测。
- 1.5.0：远端主线新增全局「RSI 总览」和 `~/.dsh/rsi` 跨工作区经验账本，支持手动与自动同步；本分支同期新增「RSI 改进」一级菜单、实时经验教训入口，二者已在 1.7.0 合并。
- 1.4.2：适配 DSH 0.3.0-rc.2（`engines.dsh` 改为 `^0.3.0-rc.2`）；差评证据改由 `session/event` 的 `feedback/message-put` 采集（替代已移除的 `feedback/committed`）；客户端 section 注册补上必填的 `name`；补集成与客户端单测。
- 1.4.1：修复 `rsi-compare` 省略 `judge` 时返回 `judge:null` 违反自身 `output.schema`（运行时输出校验报 `value.judge must be an object`）；集成测试的 `call()` 现在按每个工具的 `output.schema` 校验返回值，防同类回归。
- 1.4.0（B + C 批）：重复采样与统计判定（`repeats`/`minPassRate`/均值与标准差、缺跑记 0）；对比式探测 `rsi-compare`（目录 diff + judge）；组件级编辑合成（8 组件 `edits`）；`command` 评分项；预算校验与 `mode`（parallel/sequential）+ `meta` 复现元数据；`rsi-archive` 归档与 parent/children 血缘索引；采纳冒烟校验与自动回滚（C1）；写隔离审计 `rsi-audit`（C2）；证据脱敏（C3）；`stamp()` 毫秒（C4）；ReDoS 防护（C5）；`lib/` 拆分 + `node --test` 28 项单测（C6）。
- 1.3.0（A 批修复）：采纳门禁（`rsi-adopt` 必须带 approved 提案、`applied` 只能来自 `approved`、失败回滚）；采纳白名单 fail-closed；证据修复（读宿主 `exec.arguments`、只采差评反馈、按会话落库）；评分表完整性（sha256 比对、删除 `rubric` 覆盖参数）；评分语义（空文件失败、manual 不进分母、任一失败即未通过）；状态隔离（按会话水位、已消化清单、坏状态转存、证据轮转、原子写 + `.bak`）。
- 1.2.0：新增 `rsi-run`（实验状态机）、`rsi-lesson`（教训库）、turn/end 自动巡检摘要、`rsi-status` 增补 `digests`/`lessonEntries`/`lastDigestAt`。
- 1.1.0：新增提案库与生命周期、`rsi-review`、turn/end 自动反思卡、`rsi-adopt --proposalId`；修复 parameters 未经编译导致的非法 JSON Schema。
