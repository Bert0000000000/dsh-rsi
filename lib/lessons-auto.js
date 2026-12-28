/**
 * RSI 自动教训提炼与自主审阅：先由提炼器把失败证据转成候选，再由独立的
 * 审阅调用逐条裁决。默认 reviewMode=agent，通过者直接追加到工作区的
 * .rsi/memory/harness-lessons.md，拒绝者只留在可审计队列，均可追溯/撤回。
 * reviewMode=manual 保留旧的人工确认模式；状态损坏时拒绝覆盖以保留现场。
 */
import fs from 'node:fs'
import path from 'node:path'
import { isoNow, sha256, slug, writeFileAtomic, writeFileSafe, readFileOrNull, pathExists } from './fsx.js'
import { redactSecrets, truncateEvidence } from './redact.js'

export const AUTO_STATE_REL = '.rsi/state/lessons-auto.json'
export const LESSONS_REL = '.rsi/memory/harness-lessons.md'
export const AUTO_DEFAULTS = Object.freeze({
  enabled: true,
  provider: '',
  model: '',
  minEvidence: 3,
  maxEvidence: 24,
  cooldownMs: 5 * 60 * 1000,
  timeoutMs: 90 * 1000,
  maxTokens: 4096,
  temperature: 0.1,
  minConfidence: 0.6,
  reviewMode: 'agent',
  reviewBatchSize: 12,
})

export function normalizeAutoConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const num = (key, min, max) => {
    const n = Number(input[key])
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : AUTO_DEFAULTS[key]
  }
  return {
    enabled: input.enabled !== false,
    provider: typeof input.provider === 'string' ? input.provider.trim() : '',
    model: typeof input.model === 'string' ? input.model.trim() : '',
    minEvidence: Math.floor(num('minEvidence', 1, 100)),
    maxEvidence: Math.floor(num('maxEvidence', 1, 50)),
    cooldownMs: Math.floor(num('cooldownMs', 0, 24 * 60 * 60 * 1000)),
    timeoutMs: Math.floor(num('timeoutMs', 5000, 5 * 60 * 1000)),
    maxTokens: Math.floor(num('maxTokens', 256, 8000)),
    temperature: num('temperature', 0, 1),
    minConfidence: num('minConfidence', 0.5, 1),
    reviewMode: input.reviewMode === 'manual' ? 'manual' : 'agent',
    reviewBatchSize: Math.floor(num('reviewBatchSize', 4, 20)),
  }
}

export function emptyAutoState() {
  return { version: 1, seenEvidence: [], candidates: [], runs: [], lastAttemptAt: null, lastSuccessAt: null, lastError: null, consecutiveFailures: 0 }
}

export function stateFile(cwd) { return path.join(cwd, AUTO_STATE_REL) }
export function lessonsFile(cwd) { return path.join(cwd, LESSONS_REL) }

export function loadAutoState(cwd) {
  const file = stateFile(cwd)
  if (!pathExists(file)) return emptyAutoState()
  let parsed
  try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) {
    throw new Error('自动教训状态损坏（' + file + '）：' + (error instanceof Error ? error.message : String(error)) + '；原文件已保留，未覆盖')
  }
  if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.candidates) || !Array.isArray(parsed.runs)) {
    throw new Error('自动教训状态结构非法（' + file + '）；原文件已保留，未覆盖')
  }
  return {
    ...emptyAutoState(), ...parsed,
    seenEvidence: Array.isArray(parsed.seenEvidence) ? parsed.seenEvidence : [],
    candidates: parsed.candidates.filter((item) => item && typeof item === 'object' && typeof item.id === 'string'),
  }
}

export function saveAutoState(cwd, state) {
  const clip = {
    ...state,
    seenEvidence: (state.seenEvidence || []).slice(-500),
    candidates: (state.candidates || []).slice(-200),
    runs: (state.runs || []).slice(-20),
  }
  writeFileAtomic(cwd, AUTO_STATE_REL, JSON.stringify(clip, null, 2) + '\n')
  return clip
}

/** 从已脱敏证据记录生成稳定 id；相同记录多次读取不会重复送模型。 */
export function evidenceId(record) {
  const basis = [record.ts, record.source, record.tool || '', record.error || record.note || record.feedback || ''].join('|')
  return 'ev-' + sha256(basis).slice(0, 12)
}

export function evidenceText(record) {
  return redactSecrets(String(record.error || record.note || record.feedback || '')).replace(/\s+/g, ' ').trim()
}

export function pendingEvidence(records, seen) {
  const consumed = new Set(Array.isArray(seen) ? seen : [])
  const out = []
  const ids = new Set()
  for (const rec of Array.isArray(records) ? records : []) {
    if (!rec || typeof rec !== 'object') continue
    if (!evidenceText(rec)) continue
    const id = evidenceId(rec)
    if (consumed.has(id) || ids.has(id)) continue
    ids.add(id)
    out.push({ id, record: rec })
  }
  return out
}

export function existingLessonBlocks(text) {
  const blocks = []
  for (const line of String(text || '').split(/\r?\n/)) {
    if (/^##\s+/.test(line)) blocks.push(line.replace(/^##\s+/, '').trim())
    else {
      const autoTitle = line.match(/^- 自动提炼（(?:已确认入库|待确认入库)）：(.+)$/)
      if (autoTitle) blocks.push(autoTitle[1].trim())
    }
  }
  return blocks
}

function normalizedTitle(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase()
}

export function buildLessonPrompt({ existing, evidence }) {
  const system = [
    '你是 RSI（Recursive Self-Improvement）的教训提炼器。根据已脱敏的失败证据，提炼可复用的、与 harness 工作方式有关的候选教训。',
    '只输出 JSON 数组，不要 Markdown、不要解释。每项结构：',
    '{"title":"短标题","tag":"小写英文或短中文标签","trigger":"可识别的触发条件/失败模式","action":"下次应采取的具体动作或候选 harness 改动","reason":"因果解释与推断依据","evidenceRefs":["ev-id"],"confidence":0.0}',
    '硬性规则：只依据输入证据，不编造事实、文件、数字或测试结果；推断必须在 reason 中说明是推断；evidenceRefs 必须引用输入中真实存在的 id。',
    '不要输出泛泛而谈的“要小心/多测试”；不要把临时环境故障当永久教训；不要重复已有教训。没有值得沉淀的教训时只输出 []。',
    '这些是候选，不是已验证结论：不能声称某个改动已提升通过率。最多输出 3 条、宁缺毋滥；每条控制在短句长度（title ≤ 30 字、trigger ≤ 60 字、action ≤ 160 字、reason ≤ 200 字），使用简体中文，确保 JSON 完整闭合。',
  ].join('\n')
  const user = '已有教训（仅用于去重）：\n' + (existing.length ? existing.slice(-20).map((b) => '- ' + b.replace(/\s+/g, ' ').slice(0, 260)).join('\n') : '（暂无）')
    + '\n\n本次新增的失败证据：\n' + evidence.map(({ id, record }) => {
      const label = [record.source || 'unknown', record.tool || '', record.ts || ''].filter(Boolean).join(' / ')
      return '[' + id + '] ' + label + '\n' + evidenceText(record).slice(0, 650)
    }).join('\n\n')
  return { system, user }
}

/**
 * 第二遍审阅是独立的对抗性判断：提炼器负责多提候选，审阅者负责把门。
 * 与提炼器共享输入证据但不继承其“值得入库”的结论，避免候选未经复核直接生效。
 */
export function buildReviewPrompt({ existing, candidates }) {
  const system = [
    '你是 RSI（Recursive Self-Improvement）的独立自主审阅者，对每条候选教训拥有最终入库决定权；不需要也不应该询问用户。',
    '提炼器希望尽量提出候选，你的职责是保守把关。默认拒绝；只批准同时满足以下条件的候选：',
    '1. 证据直接支持：是反复出现的可识别模式或高代价、可泛化的确定性错误，不是一次偶发噪声或模型臆测；',
    '2. 可执行且泛化：给出具体触发条件、可执行动作或边界，能在以后同类任务中改变行为，而不是“要小心/多测试/先检查”这类空话；',
    '3. 持久且不重复：在跨会话、跨任务仍有价值，不是当前会话临时状态；与已有教训或本批其他候选重复时，只保留最清晰、最可执行的一条，拒绝其余；',
    '4. 不夸大：不要把推断说成事实，不要声称已验证通过率提升，不要从单次故障推出永久结论。对于重复出现的鉴权、配额、网络失败，可以提炼识别不可重试错误、停止重试或熔断的可复用规则，但不能编造供应商行为。',
    '5. 优先级：真实工具/接口契约错误、可预防的高频操作失误、导致重大损失且已有明确防护动作的故障优先；泛泛的工程常识、重复表述、证据过弱或仅在单一偶发事件中成立的建议应拒绝。',
    '候选的 confidence 只是提炼器自评，不是证据；evidenceRefs 的数量和摘要内容才是依据。若证据摘要不足以支持动作，拒绝。',
    '使用简体中文写 reason，说明批准或拒绝的具体理由（≤160字），不得包含任何密钥。',
    '只输出一个 JSON 对象，不要 Markdown 或额外解释。格式：',
    '{"decisions":[{"id":"lc-xxxxxxxxxx","decision":"approve","reason":"具体理由"},{"id":"lc-yyyyyyyyyy","decision":"reject","reason":"具体理由"}]}',
    'decisions 必须恰好覆盖输入的每条候选一次；decision 只能是 approve 或 reject。不要输出其他文本。',
  ].join('\n')
  const existingText = existing.length
    ? existing.slice(-30).map((title) => '- ' + String(title).replace(/\s+/g, ' ').slice(0, 180)).join('\n')
    : '（暂无）'
  const candidateText = candidates.map((c) => {
    const evidence = (c.evidence || []).map((ev) => '  - [' + ev.id + '] ' + [ev.source, ev.tool, ev.ts].filter(Boolean).join(' / ') + '：' + String(ev.excerpt || '').replace(/\s+/g, ' ').slice(0, 420)).join('\n')
    return '[' + c.id + '] ' + c.title + '\n触发条件：' + c.trigger + '\n建议动作：' + c.action + '\n原因：' + c.reason + '\n置信度自评：' + c.confidence + '\n引用证据：\n' + (evidence || '  （无）')
  }).join('\n\n')
  const user = '已有教训标题（用于去重，不能重复已有条目）：\n' + existingText + '\n\n待审候选（逐条裁决）：\n' + candidateText
  return { system, user }
}

/** 严格解析审阅 JSON；缺失或不合法的候选按保守策略拒绝，绝不默认放行。 */
export function parseReviewDecisions(text, { validCandidateIds = [] } = {}) {
  let raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) {
    const head = raw.replace(/\s+/g, ' ').slice(0, 100)
    throw new Error('审阅响应中没有 JSON 对象' + (head ? '（开头：' + head + '）' : '（响应为空）'))
  }
  let parsed
  try { parsed = JSON.parse(raw.slice(start, end + 1)) } catch (error) { throw new Error('审阅响应不是合法 JSON：' + (error instanceof Error ? error.message : String(error))) }
  const allowed = [...new Set((validCandidateIds || []).map((id) => String(id)))]
  const allowedSet = new Set(allowed)
  const decisions = new Map()
  const list = parsed && Array.isArray(parsed.decisions) ? parsed.decisions : null
  if (!Array.isArray(list)) throw new Error('审阅响应必须包含 decisions 数组')
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const id = String(item.id || '')
    if (!allowedSet.has(id) || decisions.has(id)) continue
    const rawDecision = String(item.decision || '').toLowerCase()
    const decision = ['approve', 'approved'].includes(rawDecision) ? 'approve' : ['reject', 'rejected'].includes(rawDecision) ? 'reject' : ''
    if (!decision) continue
    const reason = redactSecrets(String(item.reason ?? '').replace(/\s+/g, ' ').trim()).slice(0, 300)
    decisions.set(id, { id, decision, reason })
  }
  for (const id of allowed) {
    if (!decisions.has(id)) decisions.set(id, { id, decision: 'reject', reason: '自主审阅未明确批准，按保守策略拒绝（未给出有效决定）' })
  }
  return decisions
}

/** 宽松提取 JSON（兼容 ```json 围栏或前后说明），严格校验字段。 */
export function parseCandidateResponse(text, { validIds, minConfidence = AUTO_DEFAULTS.minConfidence, existing = [] } = {}) {
  let raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')
  if (start < 0 || end <= start) {
    const head = raw.replace(/\s+/g, ' ').slice(0, 120)
    throw new Error('模型响应中没有 JSON 数组' + (head ? '（开头：' + head + '）' : '（响应为空）'))
  }
  raw = raw.slice(start, end + 1)
  let parsed
  try { parsed = JSON.parse(raw) } catch (error) { throw new Error('模型响应不是合法 JSON：' + (error instanceof Error ? error.message : String(error))) }
  if (!Array.isArray(parsed)) throw new Error('模型响应必须是 JSON 数组')
  if (parsed.length > 20) throw new Error('模型返回的候选过多')
  const allowed = new Set(validIds || [])
  const existingText = existing.join('\n').replace(/\s+/g, ' ').toLowerCase()
  const seen = new Set()
  const out = []
  for (const item of parsed) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const clean = (v, max) => redactSecrets(String(v ?? '').replace(/\s+/g, ' ').trim()).slice(0, max)
    const title = clean(item.title, 120)
    const trigger = clean(item.trigger, 300)
    const action = clean(item.action, 700)
    const reason = clean(item.reason, 900)
    const confidence = Number(item.confidence)
    const refs = Array.isArray(item.evidenceRefs) ? [...new Set(item.evidenceRefs.map((x) => String(x ?? '').trim()))].filter((id) => allowed.has(id)) : []
    if (!title || !trigger || !action || !refs.length) continue
    if (!Number.isFinite(confidence) || confidence < minConfidence || confidence > 1) continue
    const fingerprint = (title + '|' + action).toLowerCase().replace(/\s+/g, ' ')
    if (seen.has(fingerprint) || existingText.includes(title.toLowerCase())) continue
    seen.add(fingerprint)
    const tag = slug(String(item.tag || 'auto')) .slice(0, 32) || 'auto'
    out.push({ title, tag, trigger, action, reason: reason || '（模型未给出原因）', confidence: Math.round(confidence * 100) / 100, evidenceRefs: refs })
  }
  return out
}

export function candidateBody(candidate) {
  const pct = Math.round(Number(candidate.confidence || 0) * 100)
  return [
    '- 自动提炼（已确认入库）：' + candidate.title,
    '- 触发条件：' + candidate.trigger,
    '- 建议动作：' + candidate.action,
    '- 原因：' + candidate.reason,
    '- 置信度：' + pct + '%（模型自评，仅作参考）',
    '- 证据引用：' + (candidate.evidenceRefs || []).join('、'),
  ].join('\n')
}

export function summarizeEvidenceRefs(refs, evidenceById) {
  return (refs || []).map((id) => {
    const rec = evidenceById.get(id) || {}
    return { id, ts: String(rec.ts || ''), source: String(rec.source || ''), tool: String(rec.tool || ''), excerpt: evidenceText(rec).slice(0, 260) }
  })
}

/**
 * Agent 自主复审历史待决候选：旧版本 manual 模式留下的 pending 也由同一套
 * 保守标准裁决，而不是永久等待用户。最新候选优先、每批有界；每批完成后
 * 立即落盘，若中途失败，已处理部分保留，未处理项留在 pending 供冷却后重试。
 * 这是可撤回的操作经验入库，不替代 rsi-adopt 的机器评分与冒烟门禁。
 */
export async function reviewPendingBacklog(cwd, { config = AUTO_DEFAULTS, callModel, now = isoNow() } = {}) {
  const cfg = normalizeAutoConfig(config)
  if (cfg.reviewMode !== 'agent') return { reviewed: 0, approved: 0, rejected: 0, batches: 0, remaining: loadAutoState(cwd).candidates.filter((c) => c.status === 'pending').length }
  if (typeof callModel !== 'function') throw new Error('当前宿主未提供可用的 LLM 服务，无法自主复审历史候选')
  let reviewed = 0
  let approved = 0
  let rejected = 0
  let batches = 0
  for (;;) {
    const state = loadAutoState(cwd)
    const pending = state.candidates.map((candidate, index) => ({ candidate, index })).filter(({ candidate }) => candidate.status === 'pending')
    if (!pending.length) break
    // 先处理较新的候选，同批生成的近似重复项更可能一起进入审阅，便于审阅者择优。
    pending.sort((a, b) => String(b.candidate.createdAt || '').localeCompare(String(a.candidate.createdAt || '')) || b.index - a.index)
    const batch = pending.slice(0, cfg.reviewBatchSize).map(({ candidate }) => candidate)
    const lessonsText = readFileOrNull(lessonsFile(cwd)) ?? ''
    const existing = existingLessonBlocks(lessonsText)
    const existingTitles = new Set(existing.map(normalizedTitle))
    const toReview = []
    for (const candidate of batch) {
      if (existingTitles.has(normalizedTitle(candidate.title))) {
        decideCandidate(cwd, candidate.id, 'reject', {
          note: '与已入库教训标题重复；保留已有条目，避免重复沉淀。',
          now, actor: 'agent',
        })
        reviewed += 1
        rejected += 1
      } else {
        toReview.push(candidate)
      }
    }
    if (toReview.length) {
      const raw = await callModel({ ...buildReviewPrompt({ existing, candidates: toReview }), config: cfg })
      const decisions = parseReviewDecisions(raw, { validCandidateIds: toReview.map((item) => item.id) })
      for (const candidate of toReview) {
        const decision = decisions.get(candidate.id)
        const approve = Boolean(decision && decision.decision === 'approve')
        decideCandidate(cwd, candidate.id, approve ? 'approve' : 'reject', {
          note: (decision && decision.reason) || (approve ? '自主审阅通过：证据充分且动作具体' : '自主审阅未明确批准，按保守策略拒绝'),
          now, actor: 'agent',
        })
        reviewed += 1
        if (approve) approved += 1
        else rejected += 1
      }
    }
    batches += 1
  }
  return { reviewed, approved, rejected, batches, remaining: loadAutoState(cwd).candidates.filter((c) => c.status === 'pending').length }
}

/** 生成候选并裁决入库；模型调用通过 callModel 依赖注入。 */
export async function runAutoLessons(cwd, deps = {}) {
  const config = normalizeAutoConfig(deps.config)
  if (!config.enabled) return { status: 'disabled' }
  const callModel = deps.callModel
  const now = typeof deps.now === 'function' ? deps.now() : isoNow()
  const state = loadAutoState(cwd)
  const lastAttempt = state.lastAttemptAt ? Date.parse(state.lastAttemptAt) : NaN
  const nowMs = Date.parse(now)
  if (Number.isFinite(lastAttempt) && Number.isFinite(nowMs) && nowMs - lastAttempt < config.cooldownMs && !deps.force) {
    return { status: 'cooldown', nextAttemptAt: new Date(lastAttempt + config.cooldownMs).toISOString() }
  }
  const allEvidence = deps.evidence || []
  const fresh = pendingEvidence(allEvidence, state.seenEvidence).slice(0, config.maxEvidence)
  const backlogPending = config.reviewMode === 'agent' ? state.candidates.filter((item) => item.status === 'pending').length : 0
  if (fresh.length < config.minEvidence) {
    if (!backlogPending) return { status: 'waiting', pending: fresh.length, required: config.minEvidence }
    // 没有足够的新失败证据时，仍然让 Agent 复审积压的旧候选；这不伪造新证据，
    // 不修改 seenEvidence，也不消耗任何提取预算。
    if (typeof callModel !== 'function') throw new Error('当前宿主未提供可用的 LLM 服务')
    state.lastAttemptAt = now
    try {
      const backlog = await reviewPendingBacklog(cwd, { config, callModel, now })
      const latest = loadAutoState(cwd)
      latest.lastAttemptAt = now
      latest.lastSuccessAt = now
      latest.lastError = null
      latest.consecutiveFailures = 0
      latest.runs.push({ at: now, status: 'completed', evidenceCount: 0, added: 0, reviewMode: config.reviewMode, approved: backlog.approved, rejected: backlog.rejected, backlogReviewed: backlog.reviewed, backlogApproved: backlog.approved, backlogRejected: backlog.rejected, backlogBatches: backlog.batches, backlogRemaining: backlog.remaining })
      saveAutoState(cwd, latest)
      return { status: 'completed', evidenceCount: 0, added: 0, reviewMode: config.reviewMode, approved: backlog.approved, rejected: backlog.rejected, backlog }
    } catch (error) {
      const message = redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 500)
      const latest = loadAutoState(cwd)
      latest.lastAttemptAt = now
      latest.lastError = message
      latest.consecutiveFailures = Number(latest.consecutiveFailures || 0) + 1
      latest.runs.push({ at: now, status: 'failed', evidenceCount: 0, phase: 'backlog-review', error: message })
      try { saveAutoState(cwd, latest) } catch { /* 保留原始审阅错误 */ }
      throw new Error('自动复审历史候选失败：' + message)
    }
  }
  if (typeof callModel !== 'function') throw new Error('当前宿主未提供可用的 LLM 服务')
  const existing = existingLessonBlocks(readFileOrNull(lessonsFile(cwd)) ?? '')
  const prompt = buildLessonPrompt({ existing, evidence: fresh })
  state.lastAttemptAt = now
  try {
    const raw = await callModel({ ...prompt, config })
    const parsed = parseCandidateResponse(raw, { validIds: fresh.map((x) => x.id), minConfidence: config.minConfidence, existing })
    const evidenceById = new Map(fresh.map((x) => [x.id, x.record]))
    const pendingTitles = new Set(state.candidates.filter((x) => x.status === 'pending').map((x) => String(x.title).toLowerCase()))
    const added = []
    for (const item of parsed) {
      if (pendingTitles.has(item.title.toLowerCase())) continue
      pendingTitles.add(item.title.toLowerCase())
      const id = 'lc-' + sha256(item.title + '|' + item.action + '|' + now).slice(0, 10)
      added.push({
        ...item, id, status: 'pending', createdAt: now, updatedAt: now,
        source: { provider: deps.provider || '', model: deps.model || '' },
        evidence: summarizeEvidenceRefs(item.evidenceRefs, evidenceById),
      })
    }
    // 自主模式：独立第二遍审阅在当前调用内完成；审阅失败时不消费证据、
    // 不落候选，整次运行标记失败，冷却后可重试。manual 模式仍待人工决定。
    let decisions = new Map()
    if (config.reviewMode === 'agent' && added.length) {
      const reviewRaw = await callModel({ ...buildReviewPrompt({ existing, candidates: added }), config })
      decisions = parseReviewDecisions(reviewRaw, { validCandidateIds: added.map((item) => item.id) })
    }
    let existingLessons = readFileOrNull(lessonsFile(cwd)) ?? ''
    let approved = 0
    let rejected = 0
    for (const candidate of added) {
      if (config.reviewMode !== 'agent') continue
      const decision = decisions.get(candidate.id)
      candidate.decidedAt = now
      candidate.decidedBy = 'agent'
      candidate.updatedAt = now
      if (decision && decision.decision === 'approve') {
        candidate.status = 'approved'
        candidate.lessonTs = now
        candidate.decisionNote = decision.reason || '自主审阅通过'
        const block = '## ' + now + ' · auto-' + (candidate.tag || 'auto') + '\n\n' + candidateBody(candidate) + '\n'
        existingLessons = (existingLessons.trim() ? existingLessons.replace(/\n+$/, '\n') + '\n' : '# Harness 教训库\n\n') + block
        approved += 1
      } else {
        candidate.status = 'rejected'
        candidate.decisionNote = (decision && decision.reason) || '自主审阅未明确批准，按保守策略拒绝'
        rejected += 1
      }
    }
    if (approved > 0) writeFileSafe(cwd, LESSONS_REL, existingLessons)
    state.candidates.push(...added)
    state.seenEvidence = [...new Set([...(state.seenEvidence || []), ...fresh.map((x) => x.id)])]
    state.lastSuccessAt = now
    state.lastError = null
    state.consecutiveFailures = 0
    state.runs.push({ at: now, status: 'completed', evidenceCount: fresh.length, added: added.length, reviewMode: config.reviewMode, approved, rejected })
    saveAutoState(cwd, state)
    const result = { status: 'completed', evidenceCount: fresh.length, added: added.length, reviewMode: config.reviewMode, approved, rejected, candidates: added.map((x) => ({ id: x.id, title: x.title, status: x.status, decidedBy: x.decidedBy || '', decisionNote: x.decisionNote || '' })) }
    // 新批次处理完后继续清偿旧 pending；失败不回滚已成功的新批次，
    // 只记录错误和已审数量，让下一轮继续从 pending 恢复。
    if (config.reviewMode === 'agent' && state.candidates.some((item) => item.status === 'pending')) {
      try {
        const backlog = await reviewPendingBacklog(cwd, { config, callModel, now })
        result.backlog = backlog
        result.approved += backlog.approved
        result.rejected += backlog.rejected
        const latest = loadAutoState(cwd)
        latest.lastSuccessAt = now
        latest.lastError = null
        latest.consecutiveFailures = 0
        const lastRun = latest.runs[latest.runs.length - 1]
        if (lastRun && lastRun.at === now && lastRun.status === 'completed') {
          lastRun.backlogReviewed = backlog.reviewed
          lastRun.backlogApproved = backlog.approved
          lastRun.backlogRejected = backlog.rejected
          lastRun.backlogBatches = backlog.batches
          lastRun.backlogRemaining = backlog.remaining
        }
        saveAutoState(cwd, latest)
      } catch (error) {
        const message = redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 500)
        const latest = loadAutoState(cwd)
        latest.lastError = message
        latest.consecutiveFailures = Number(latest.consecutiveFailures || 0) + 1
        latest.runs.push({ at: now, status: 'failed', evidenceCount: 0, phase: 'backlog-review', error: message })
        try { saveAutoState(cwd, latest) } catch { /* 保留原始审阅错误 */ }
        result.backlogError = message
      }
    }
    return result
  } catch (error) {
    const message = redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 500)
    state.lastError = message
    state.consecutiveFailures = Number(state.consecutiveFailures || 0) + 1
    state.runs.push({ at: now, status: 'failed', evidenceCount: fresh.length, error: message })
    try { saveAutoState(cwd, state) } catch { /* 保留原始运行错误 */ }
    throw new Error('自动提炼失败：' + message)
  }
}

/** pending → approved/rejected；approved 写教训库，rejected 仅忽略。agent 与人工都走同一可撤回路径。 */
export function decideCandidate(cwd, id, decision, { note = '', now = isoNow(), actor = 'manual' } = {}) {
  if (!['approve', 'reject'].includes(decision)) throw new Error('decision 必须是 approve 或 reject')
  const state = loadAutoState(cwd)
  const candidate = state.candidates.find((x) => x.id === String(id || ''))
  if (!candidate) throw new Error('找不到候选教训：' + String(id || ''))
  if (candidate.status !== 'pending') throw new Error('该候选已处理（当前状态：' + candidate.status + '），不能重复决定')
  if (decision === 'approve') {
    const block = '## ' + now + ' · auto-' + (candidate.tag || 'auto') + '\n\n' + candidateBody(candidate) + '\n'
    const existing = readFileOrNull(lessonsFile(cwd)) ?? ''
    const header = existing.trim() ? '' : '# Harness 教训库\n\n'
    writeFileSafe(cwd, LESSONS_REL, (existing ? existing.replace(/\n+$/, '\n') + '\n' : header) + block)
    candidate.status = 'approved'
    candidate.lessonTs = now
  } else {
    candidate.status = 'rejected'
  }
  candidate.decisionNote = redactSecrets(String(note || '').replace(/\s+/g, ' ').trim()).slice(0, 300)
  candidate.decidedBy = actor === 'agent' ? 'agent' : 'manual'
  candidate.updatedAt = now
  candidate.decidedAt = now
  return saveAutoState(cwd, state).candidates.find((x) => x.id === candidate.id)
}

/** 已确认入库的候选可撤回：仅当教训库仍含该时间戳的受管条目时删除整块。 */
export function undoApprovedCandidate(cwd, id, { now = isoNow() } = {}) {
  const state = loadAutoState(cwd)
  const candidate = state.candidates.find((x) => x.id === String(id || ''))
  if (!candidate) throw new Error('找不到候选教训：' + String(id || ''))
  if (candidate.status !== 'approved' || !candidate.lessonTs) throw new Error('只有已确认入库的候选可以撤回')
  const heading = '## ' + candidate.lessonTs + ' · auto-' + (candidate.tag || 'auto')
  const existing = readFileOrNull(lessonsFile(cwd)) ?? ''
  const lines = existing.split(/\r?\n/)
  const start = lines.findIndex((line) => line.trim() === heading)
  if (start < 0) throw new Error('教训库中已找不到该自动条目（可能已被手工编辑），未做删除')
  let end = start + 1
  while (end < lines.length && !/^##\s+/.test(lines[end])) end += 1
  const next = [...lines.slice(0, start), ...lines.slice(end)].join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
  writeFileAtomic(cwd, LESSONS_REL, next)
  candidate.status = 'withdrawn'
  candidate.updatedAt = now
  candidate.withdrawnAt = now
  return saveAutoState(cwd, state).candidates.find((x) => x.id === candidate.id)
}

export function publicCandidate(candidate) {
  return {
    id: candidate.id, title: candidate.title, tag: candidate.tag, trigger: candidate.trigger, action: candidate.action,
    reason: candidate.reason, confidence: candidate.confidence, evidence: candidate.evidence || [], evidenceRefs: candidate.evidenceRefs || [],
    status: candidate.status, createdAt: candidate.createdAt || '', updatedAt: candidate.updatedAt || '',
    decidedAt: candidate.decidedAt || '', decidedBy: candidate.decidedBy || '', decisionNote: candidate.decisionNote || '', model: candidate.source?.model || '',
  }
}

export function autoSummary(cwd, reviewMode = 'agent') {
  try {
    const state = loadAutoState(cwd)
    const effectiveReviewMode = reviewMode === 'manual' ? 'manual' : 'agent'
    const counts = { pending: 0, approved: 0, rejected: 0, withdrawn: 0 }
    for (const c of state.candidates) if (c.status in counts) counts[c.status] += 1
    const run = state.runs.length ? state.runs[state.runs.length - 1] : null
    return {
      available: true, error: '', reviewMode: effectiveReviewMode, counts, lastAttemptAt: state.lastAttemptAt || '', lastSuccessAt: state.lastSuccessAt || '',
      lastError: state.lastError || '', consecutiveFailures: Number(state.consecutiveFailures) || 0,
      lastRun: run ? {
        at: String(run.at || ''), status: String(run.status || ''), evidenceCount: Number(run.evidenceCount) || 0,
        added: Number(run.added) || 0, approved: Number(run.approved) || 0, rejected: Number(run.rejected) || 0,
        backlogReviewed: Number(run.backlogReviewed) || 0, backlogApproved: Number(run.backlogApproved) || 0,
        backlogRejected: Number(run.backlogRejected) || 0, backlogBatches: Number(run.backlogBatches) || 0,
        backlogRemaining: Number(run.backlogRemaining) || 0, phase: String(run.phase || ''),
      } : null,
      candidates: state.candidates.slice(-80).reverse().map(publicCandidate),
    }
  } catch (error) {
    return { available: false, error: error instanceof Error ? error.message : String(error), counts: { pending: 0, approved: 0, rejected: 0, withdrawn: 0 }, candidates: [], lastRun: null }
  }
}
