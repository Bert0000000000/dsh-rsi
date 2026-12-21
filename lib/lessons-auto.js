/**
 * RSI 自动教训提炼：只把失败证据转成「待确认候选」，不直接改 harness 文件。
 * 确认后才追加到工作区 .rsi/memory/harness-lessons.md；状态保存在
 * .rsi/state/lessons-auto.json，损坏时拒绝覆盖以保留现场。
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
  }
  return blocks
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

/** 生成候选并写状态；模型调用通过 callModel 依赖注入。 */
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
  if (fresh.length < config.minEvidence) return { status: 'waiting', pending: fresh.length, required: config.minEvidence }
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
    state.candidates.push(...added)
    state.seenEvidence = [...new Set([...(state.seenEvidence || []), ...fresh.map((x) => x.id)])]
    state.lastSuccessAt = now
    state.lastError = null
    state.consecutiveFailures = 0
    state.runs.push({ at: now, status: 'completed', evidenceCount: fresh.length, added: added.length })
    saveAutoState(cwd, state)
    return { status: 'completed', evidenceCount: fresh.length, added: added.length, candidates: added.map((x) => ({ id: x.id, title: x.title, status: x.status })) }
  } catch (error) {
    const message = redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 500)
    state.lastError = message
    state.consecutiveFailures = Number(state.consecutiveFailures || 0) + 1
    state.runs.push({ at: now, status: 'failed', evidenceCount: fresh.length, error: message })
    try { saveAutoState(cwd, state) } catch { /* 保留原始运行错误 */ }
    throw new Error('自动提炼失败：' + message)
  }
}

/** pending → approved/rejected；approved 写教训库，rejected 仅忽略。 */
export function decideCandidate(cwd, id, decision, { note = '', now = isoNow() } = {}) {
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
    decidedAt: candidate.decidedAt || '', decisionNote: candidate.decisionNote || '', model: candidate.source?.model || '',
  }
}

export function autoSummary(cwd) {
  try {
    const state = loadAutoState(cwd)
    const counts = { pending: 0, approved: 0, rejected: 0, withdrawn: 0 }
    for (const c of state.candidates) if (c.status in counts) counts[c.status] += 1
    return {
      available: true, error: '', counts, lastAttemptAt: state.lastAttemptAt || '', lastSuccessAt: state.lastSuccessAt || '',
      lastError: state.lastError || '', consecutiveFailures: Number(state.consecutiveFailures) || 0,
      candidates: state.candidates.slice(-80).reverse().map(publicCandidate),
    }
  } catch (error) {
    return { available: false, error: error instanceof Error ? error.message : String(error), counts: { pending: 0, approved: 0, rejected: 0, withdrawn: 0 }, candidates: [] }
  }
}
