import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  normalizeAutoConfig,
  evidenceId,
  pendingEvidence,
  parseCandidateResponse,
  buildReviewPrompt,
  parseReviewDecisions,
  runAutoLessons,
  decideCandidate,
  undoApprovedCandidate,
  autoSummary,
  lessonsFile,
} from '../lib/lessons-auto.js'

function workspace() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'rsi-auto-'))
  fs.mkdirSync(path.join(cwd, '.rsi', 'memory'), { recursive: true })
  return cwd
}

const evidence = [
  { ts: '2026-12-21T01:00:00.000Z', source: 'rsi-propose', tool: 'rsi-plan', error: 'AssertionError: expected 1 but got 2' },
  { ts: '2026-12-21T01:01:00.000Z', source: 'rsi-adopt', tool: 'rsi-adopt', error: 'smoke failed after refactor' },
  { ts: '2026-12-21T01:02:00.000Z', source: 'feedback', tool: 'bash', feedback: '不要吞掉原始错误' },
]
const NOW = '2026-12-21T02:00:00.000Z'
const reply = (ids) => JSON.stringify([{ title: '保留原始报错', tag: 'error-handling', trigger: '包装失败结果时', action: '保留原始错误并补充上下文', reason: '证据显示错误被摘要替代后难以定位', evidenceRefs: ids, confidence: 0.9 }])

test('自动提炼配置有安全默认值与边界', () => {
  const defaults = normalizeAutoConfig()
  assert.equal(defaults.enabled, true)
  assert.equal(defaults.minEvidence, 3)
  assert.equal(defaults.reviewMode, 'agent')
  assert.equal(typeof defaults.cooldownMs, 'number')
  const custom = normalizeAutoConfig({ enabled: false, minEvidence: 2, maxEvidence: 99, minConfidence: 2 })
  assert.equal(custom.enabled, false)
  assert.equal(custom.minEvidence, 2)
  assert.ok(custom.maxEvidence <= 50)
  assert.ok(custom.minConfidence <= 1)
  assert.equal(normalizeAutoConfig({ reviewMode: 'manual' }).reviewMode, 'manual')
  assert.equal(normalizeAutoConfig({ reviewMode: 'yolo' }).reviewMode, 'agent')
})

test('证据待处理判断去重且忽略空内容', () => {
  const first = pendingEvidence(evidence, [])
  assert.equal(first.length, 3)
  const seen = first.map((item) => item.id)
  assert.equal(pendingEvidence(evidence, seen).length, 0)
  assert.equal(pendingEvidence([{ ts: 'x', source: 's', error: '   ' }], []).length, 0)
  assert.equal(evidenceId(evidence[0]).startsWith('ev-'), true)
})

test('模型候选必须引用真实证据并满足置信度', () => {
  const ids = evidence.map(evidenceId)
  assert.equal(parseCandidateResponse(reply([ids[0]]), { validIds: ids }).length, 1)
  assert.equal(parseCandidateResponse(reply(['ev-not-real']), { validIds: ids }).length, 0)
  assert.throws(() => parseCandidateResponse('这不是 JSON', { validIds: ids }), /没有 JSON 数组/)
  const low = JSON.parse(reply([ids[0]]))
  low[0].confidence = 0.1
  assert.equal(parseCandidateResponse(JSON.stringify(low), { validIds: ids }).length, 0)
})

test('未达阈值不调用模型；manual 模式仅生成待确认候选，不直接写教训库', async () => {
  const cwd = workspace()
  const manual = normalizeAutoConfig({ reviewMode: 'manual' })
  let calls = 0
  let result = await runAutoLessons(cwd, { config: manual, evidence: evidence.slice(0, 2), callModel: async () => { calls += 1; return '[]' }, now: () => NOW })
  assert.equal(result.status, 'waiting')
  assert.equal(calls, 0)
  result = await runAutoLessons(cwd, { config: manual, evidence, callModel: async () => { calls += 1; return reply(evidence.map(evidenceId)) }, now: () => NOW })
  assert.equal(result.status, 'completed')
  assert.equal(result.added, 1)
  assert.equal(result.reviewMode, 'manual')
  assert.equal(calls, 1)
  const summary = autoSummary(cwd)
  assert.equal(summary.available, true)
  assert.equal(summary.counts.pending, 1)
  assert.equal(fs.existsSync(lessonsFile(cwd)), false)
  assert.equal(summary.candidates[0].status, 'pending')
  assert.equal(summary.candidates[0].evidence.length, 3)
  // 冷却期不重复调用
  let again = await runAutoLessons(cwd, { config: manual, evidence, callModel: async () => { calls += 1; return '[]' }, now: () => NOW })
  assert.equal(again.status, 'cooldown')
  assert.equal(calls, 1)
  fs.rmSync(cwd, { recursive: true, force: true })
})

test('失败会记录脱敏后的错误并保留证据等待重试', async () => {
  const cwd = workspace()
  const manual = normalizeAutoConfig({ reviewMode: 'manual' })
  await assert.rejects(
    runAutoLessons(cwd, { config: manual, evidence, callModel: async () => { throw new Error('provider failed api_key=sk-1234567890abcdefghijklmnop') }, now: () => NOW }),
    /自动提炼失败/,
  )
  const summary = autoSummary(cwd)
  assert.equal(summary.lastError.includes('sk-1234567890'), false)
  assert.equal(summary.consecutiveFailures, 1)
  assert.equal(summary.counts.pending, 0)
  const retry = await runAutoLessons(cwd, { config: manual, evidence, callModel: async () => reply(evidence.map(evidenceId)), now: () => '2026-12-21T02:10:00.000Z' })
  assert.equal(retry.status, 'completed')
  fs.rmSync(cwd, { recursive: true, force: true })
})

test('确认后才写入教训库，撤回可移除自动条目且重复决定被拒绝', async () => {
  const cwd = workspace()
  const manual = normalizeAutoConfig({ reviewMode: 'manual' })
  fs.writeFileSync(lessonsFile(cwd), '# Harness 教训库\n\n## manual-existing · workspace\n\n已有教训\n')
  await runAutoLessons(cwd, { config: manual, evidence, callModel: async () => reply(evidence.map(evidenceId)), now: () => NOW })
  const id = autoSummary(cwd).candidates[0].id
  assert.equal(decideCandidate(cwd, id, 'approve', { now: NOW }).status, 'approved')
  let text = fs.readFileSync(lessonsFile(cwd), 'utf8')
  assert.match(text, /manual-existing/)
  assert.match(text, /auto-error-handling/)
  assert.match(text, /保留原始报错/)
  assert.equal(autoSummary(cwd).counts.approved, 1)
  assert.throws(() => decideCandidate(cwd, id, 'reject'), /不能重复决定/)
  let undone = undoApprovedCandidate(cwd, id, { now: NOW })
  assert.equal(undone.status, 'withdrawn')
  text = fs.readFileSync(lessonsFile(cwd), 'utf8')
  assert.match(text, /manual-existing/)
  assert.doesNotMatch(text, /auto-error-handling/)
  fs.rmSync(cwd, { recursive: true, force: true })
})

test('审阅裁决只接受明确 approve/reject，缺失项保守拒绝', () => {
  const parsed = parseReviewDecisions('```json\n{"decisions":[{"id":"lc-aaaaaaaaaa","decision":"approve","reason":"跨工具重复出现，动作具体"},{"id":"lc-bbbbbbbbbb","decision":"maybe","reason":"不清楚"},{"id":"lc-unknown000","decision":"approve","reason":"伪造 id"}]}\n```', { validCandidateIds: ['lc-aaaaaaaaaa', 'lc-bbbbbbbbbb', 'lc-cccccccccc'] })
  assert.equal(parsed.get('lc-aaaaaaaaaa').decision, 'approve')
  assert.equal(parsed.get('lc-bbbbbbbbbb').decision, 'reject')
  assert.equal(parsed.get('lc-cccccccccc').decision, 'reject')
  assert.equal(parsed.has('lc-unknown000'), false)
  assert.throws(() => parseReviewDecisions('不是 JSON', { validCandidateIds: ['lc-aaaaaaaaaa'] }), /没有 JSON 对象/)
  assert.throws(() => parseReviewDecisions('[]', { validCandidateIds: ['lc-aaaaaaaaaa'] }), /没有 JSON 对象/)
})

test('自主审阅提示独立提供证据与标准，不继承“值得入库”的结论', () => {
  const ids = evidence.map(evidenceId)
  const prompt = buildReviewPrompt({ existing: ['已有标题'], candidates: [{ id: 'lc-aaaaaaaaaa', title: '具体动作', trigger: '重复触发', action: '先校验再调用', reason: '推断原因', confidence: 0.8, evidence: [{ id: ids[0], source: 'tool-error', tool: 'x', ts: NOW, excerpt: '报错内容' }] }] })
  assert.match(prompt.system, /独立自主审阅者/)
  assert.match(prompt.system, /默认拒绝/)
  assert.match(prompt.system, /恰好覆盖输入的每条候选一次/)
  assert.match(prompt.user, /已有标题/)
  assert.match(prompt.user, /lc-aaaaaaaaaa/)
  assert.match(prompt.user, /报错内容/)
})

test('默认自主模式经第二轮审阅后才入库：有证据的具体教训自动批准，较弱候选自动拒绝', async () => {
  const cwd = workspace()
  const ids = evidence.map(evidenceId)
  const extraction = JSON.stringify([
    { title: '保留原始报错', tag: 'error-handling', trigger: '包装失败结果时', action: '保留原始错误并补充上下文', reason: '证据显示错误被摘要替代后难以定位', evidenceRefs: ids, confidence: 0.9 },
    { title: '不要忽略偶发报错', tag: 'generic', trigger: '看到报错时', action: '小心一点', reason: '仅有一次提示', evidenceRefs: [ids[0]], confidence: 0.85 },
  ])
  const calls = []
  const result = await runAutoLessons(cwd, {
    evidence,
    now: () => NOW,
    callModel: async ({ system, user }) => {
      calls.push(system)
      if (system.includes('独立自主审阅者')) {
        const candidateIds = [...user.matchAll(/\[(lc-[a-f0-9]{10})\]/g)].map((match) => match[1])
        assert.equal(candidateIds.length, 2)
        return '```json\n' + JSON.stringify({ decisions: [
          { id: candidateIds[0], decision: 'approve', reason: '可执行且引用三次真实失败证据' },
          { id: candidateIds[1], decision: 'reject', reason: '泛泛提醒且只来自一次偶发提示' },
        ] }) + '\n```'
      }
      return extraction
    },
  })
  assert.equal(calls.length, 2)
  assert.match(calls[0], /教训提炼器/)
  assert.match(calls[1], /独立自主审阅者/)
  assert.equal(result.status, 'completed')
  assert.equal(result.reviewMode, 'agent')
  assert.equal(result.added, 2)
  assert.equal(result.approved, 1)
  assert.equal(result.rejected, 1)
  const summary = autoSummary(cwd)
  assert.deepEqual(summary.counts, { pending: 0, approved: 1, rejected: 1, withdrawn: 0 })
  const approved = summary.candidates.find((item) => item.status === 'approved')
  const rejected = summary.candidates.find((item) => item.status === 'rejected')
  assert.equal(approved.title, '保留原始报错')
  assert.equal(approved.decidedBy, 'agent')
  assert.match(approved.decisionNote, /三次真实失败证据/)
  assert.equal(rejected.decidedBy, 'agent')
  assert.match(rejected.decisionNote, /泛泛提醒/)
  const text = fs.readFileSync(lessonsFile(cwd), 'utf8')
  assert.match(text, /auto-error-handling/)
  assert.match(text, /保留原始报错/)
  assert.doesNotMatch(text, /不要忽略偶发报错|小心一点/)
  fs.rmSync(cwd, { recursive: true, force: true })
})

test('审阅调用失败或格式错误时不入库、不消费证据，重试可恢复', async () => {
  const cwd = workspace()
  await assert.rejects(
    runAutoLessons(cwd, { evidence, now: () => NOW, callModel: async ({ system }) => system.includes('独立自主审阅者') ? 'this is not json' : reply(evidence.map(evidenceId)) }),
    /自动提炼失败：审阅响应中没有 JSON 对象/,
  )
  assert.equal(fs.existsSync(lessonsFile(cwd)), false)
  let summary = autoSummary(cwd)
  assert.equal(summary.counts.pending, 0)
  assert.equal(summary.consecutiveFailures, 1)
  const retry = await runAutoLessons(cwd, {
    evidence,
    now: () => '2026-12-21T02:10:00.000Z',
    callModel: async ({ system, user }) => {
      if (!system.includes('独立自主审阅者')) return reply(evidence.map(evidenceId))
      const id = user.match(/\[(lc-[a-f0-9]{10})\]/)[1]
      return JSON.stringify({ decisions: [{ id, decision: 'approve', reason: '失败重试后审批' }] })
    },
  })
  assert.equal(retry.status, 'completed')
  assert.equal(retry.approved, 1)
  summary = autoSummary(cwd)
  assert.equal(summary.counts.approved, 1)
  assert.equal(summary.consecutiveFailures, 0)
  fs.rmSync(cwd, { recursive: true, force: true })
})

test('自主批准后仍可按 RSI 托管条目撤回，且不会误删手工教训', async () => {
  const cwd = workspace()
  fs.writeFileSync(lessonsFile(cwd), '# Harness 教训库\n\n## manual-existing · workspace\n\n已有教训\n')
  const result = await runAutoLessons(cwd, {
    evidence,
    now: () => NOW,
    callModel: async ({ system, user }) => {
      if (!system.includes('独立自主审阅者')) return reply(evidence.map(evidenceId))
      const id = user.match(/\[(lc-[a-f0-9]{10})\]/)[1]
      return JSON.stringify({ decisions: [{ id, decision: 'approve', reason: '可复现且具体' }] })
    },
  })
  assert.equal(result.approved, 1)
  const id = autoSummary(cwd).candidates[0].id
  const undone = undoApprovedCandidate(cwd, id, { now: '2026-12-21T02:05:00.000Z' })
  assert.equal(undone.status, 'withdrawn')
  const text = fs.readFileSync(lessonsFile(cwd), 'utf8')
  assert.match(text, /manual-existing/)
  assert.doesNotMatch(text, /auto-error-handling/)
  assert.equal(autoSummary(cwd).counts.withdrawn, 1)
  fs.rmSync(cwd, { recursive: true, force: true })
})

function seedPending(cwd, count, { prefix = '旧候选', seen = [] } = {}) {
  const candidates = Array.from({ length: count }, (_, index) => ({
    id: 'lc-' + (0xabc000 + index).toString(16).padStart(10, '0'),
    title: prefix + index,
    tag: 'legacy-' + index,
    trigger: '历史失败再次出现时 ' + index,
    action: '执行已验证的具体恢复动作 ' + index,
    reason: '旧证据显示同类失败反复出现 ' + index,
    confidence: 0.8,
    evidenceRefs: ['ev-legacy-' + index],
    evidence: [{ id: 'ev-legacy-' + index, ts: '2026-12-20T01:00:00.000Z', source: 'rsi-run', tool: 'bash', excerpt: '真实失败摘要 ' + index }],
    status: 'pending',
    createdAt: new Date(Date.parse('2026-12-20T01:00:00.000Z') + index * 1000).toISOString(),
    updatedAt: '2026-12-20T01:00:00.000Z',
  }))
  const state = {
    version: 1, seenEvidence: seen, candidates, runs: [],
    lastAttemptAt: '2026-12-21T01:00:00.000Z', lastSuccessAt: null, lastError: null, consecutiveFailures: 0,
  }
  fs.mkdirSync(path.join(cwd, '.rsi', 'state'), { recursive: true })
  fs.writeFileSync(path.join(cwd, '.rsi', 'state', 'lessons-auto.json'), JSON.stringify(state, null, 2))
  return candidates
}

const reviewIds = (user) => [...user.matchAll(/\[(lc-[a-f0-9]{10})\]/g)].map((match) => match[1])
const reviewReply = (ids, pick = () => true) => JSON.stringify({ decisions: ids.map((id, index) => ({ id, decision: pick(id, index) ? 'approve' : 'reject', reason: pick(id, index) ? '证据具体且动作可复用' : '重复、泛化或证据不足，保守拒绝' })) })

test('Agent 模式无新证据也会分批复审全部历史 pending；manual 模式保持不动', async () => {
  const manualDir = workspace()
  seedPending(manualDir, 3)
  let calls = 0
  const manualResult = await runAutoLessons(manualDir, { config: { reviewMode: 'manual' }, evidence: evidence.slice(0, 2), callModel: async () => { calls += 1; return '[]' }, now: () => '2026-12-21T02:10:00.000Z' })
  assert.equal(manualResult.status, 'waiting')
  assert.equal(calls, 0)
  assert.equal(autoSummary(manualDir).counts.pending, 3)
  fs.rmSync(manualDir, { recursive: true, force: true })

  const cwd = workspace()
  const legacy = seedPending(cwd, 13)
  const seenBefore = ['ev-already-seen']
  const statePath = path.join(cwd, '.rsi', 'state', 'lessons-auto.json')
  const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  saved.seenEvidence = seenBefore
  fs.writeFileSync(statePath, JSON.stringify(saved, null, 2))
  const requests = []
  const result = await runAutoLessons(cwd, {
    evidence: evidence.slice(0, 2), // 不足以触发新的提炼，但仍应清理积压
    now: () => '2026-12-21T02:10:00.000Z',
    callModel: async ({ system, user }) => {
      assert.match(system, /独立自主审阅者/)
      const ids = reviewIds(user)
      requests.push(ids)
      assert.ok(ids.length <= 12, '单次审阅批次不得超过 reviewBatchSize')
      const pick = (_id, index) => index % 2 === 0
      return reviewReply(ids, pick)
    },
  })
  assert.equal(requests.length, 2, '13 条旧候选应按默认 12 条/批分两批审阅')
  assert.deepEqual(requests.map((ids) => ids.length), [12, 1])
  assert.equal(result.status, 'completed')
  assert.equal(result.added, 0)
  assert.equal(result.evidenceCount, 0)
  assert.equal(result.backlog.reviewed, 13)
  assert.equal(result.backlog.approved, 7)
  assert.equal(result.backlog.rejected, 6)
  assert.equal(result.backlog.remaining, 0)
  const summary = autoSummary(cwd)
  assert.deepEqual(summary.counts, { pending: 0, approved: 7, rejected: 6, withdrawn: 0 })
  assert.ok(summary.candidates.every((candidate) => candidate.decidedBy === 'agent' && candidate.decisionNote.length > 0))
  assert.deepEqual(JSON.parse(fs.readFileSync(statePath, 'utf8')).seenEvidence, seenBefore, '复审积压不得把任何证据标为已消费')
  assert.equal(JSON.parse(fs.readFileSync(statePath, 'utf8')).runs.at(-1).backlogReviewed, 13)
  assert.equal(summary.lastRun.backlogReviewed, 13)
  assert.equal(summary.lastRun.backlogApproved, 7)
  const text = fs.readFileSync(lessonsFile(cwd), 'utf8')
  for (const c of legacy.filter((item) => Number.parseInt(item.id.slice(-3), 16) % 2 === 0)) assert.match(text, new RegExp(c.title))
  for (const c of legacy.filter((item) => Number.parseInt(item.id.slice(-3), 16) % 2 === 1)) assert.doesNotMatch(text, new RegExp(c.title + '(?!\\d)'))
  fs.rmSync(cwd, { recursive: true, force: true })
})

test('历史候选与已入库自动教训标题相同时不调用模型，直接以 Agent 理由拒绝', async () => {
  const cwd = workspace()
  fs.writeFileSync(lessonsFile(cwd), '# Harness 教训库\n\n## 2026-12-20T00:00:00.000Z · auto-error\n\n- 自动提炼（已确认入库）：保留原始报错\n- 触发条件：包装失败结果时\n')
  seedPending(cwd, 1, { prefix: '保留原始报错' })
  // 让历史候选标题与已入库标题完全相同
  const statePath = path.join(cwd, '.rsi', 'state', 'lessons-auto.json')
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  state.candidates[0].title = '保留原始报错'
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2))
  let calls = 0
  const result = await runAutoLessons(cwd, { evidence: [], now: () => '2026-12-21T02:10:00.000Z', callModel: async () => { calls += 1; return '{}' } })
  assert.equal(calls, 0)
  assert.equal(result.status, 'completed')
  assert.equal(result.backlog.approved, 0)
  assert.equal(result.backlog.rejected, 1)
  const summary = autoSummary(cwd)
  assert.equal(summary.counts.pending, 0)
  assert.equal(summary.counts.rejected, 1)
  assert.match(summary.candidates[0].decisionNote, /重复/)
  assert.equal(summary.candidates[0].decidedBy, 'agent')
  assert.equal((fs.readFileSync(lessonsFile(cwd), 'utf8').match(/保留原始报错/g) || []).length, 1)
  fs.rmSync(cwd, { recursive: true, force: true })
})

test('积压复审中途失败保留已落盘批次和剩余 pending，冷却后可继续且不重复入库', async () => {
  const cwd = workspace()
  seedPending(cwd, 15)
  let batch = 0
  await assert.rejects(runAutoLessons(cwd, {
    evidence: [], now: () => '2026-12-21T02:10:00.000Z',
    callModel: async ({ user }) => {
      batch += 1
      if (batch === 2) throw new Error('provider temporarily unavailable')
      return reviewReply(reviewIds(user))
    },
  }), /自动复审历史候选失败/)
  let summary = autoSummary(cwd)
  assert.deepEqual(summary.counts, { pending: 3, approved: 12, rejected: 0, withdrawn: 0 })
  assert.match(summary.lastError, /temporarily unavailable/)
  assert.equal(summary.consecutiveFailures, 1)
  const firstText = fs.readFileSync(lessonsFile(cwd), 'utf8')
  assert.equal((firstText.match(/^## /gm) || []).length, 12)
  // 冷却期内不重试
  const cooling = await runAutoLessons(cwd, { evidence: [], now: () => '2026-12-21T02:11:00.000Z', callModel: async () => { throw new Error('should not be called') } })
  assert.equal(cooling.status, 'cooldown')
  let remainingBatches = 0
  const retried = await runAutoLessons(cwd, {
    evidence: [], now: () => '2026-12-21T02:16:00.000Z',
    callModel: async ({ user }) => { remainingBatches += 1; return reviewReply(reviewIds(user)) },
  })
  assert.equal(retried.status, 'completed')
  assert.equal(remainingBatches, 1)
  assert.equal(retried.backlog.reviewed, 3)
  summary = autoSummary(cwd)
  assert.deepEqual(summary.counts, { pending: 0, approved: 15, rejected: 0, withdrawn: 0 })
  assert.equal(summary.consecutiveFailures, 0)
  assert.equal(summary.lastError, '')
  const finalText = fs.readFileSync(lessonsFile(cwd), 'utf8')
  assert.equal((finalText.match(/^## /gm) || []).length, 15)
  const titleLines = finalText.split(/\r?\n/).filter((line) => line.startsWith('- 自动提炼（已确认入库）：'))
  for (const candidate of summary.candidates) assert.equal(titleLines.filter((line) => line.endsWith('：' + candidate.title)).length, 1, '每条应恰好入库一次')
  fs.rmSync(cwd, { recursive: true, force: true })
})

test('新证据完成提取与审阅后继续清偿旧 pending，并汇总两阶段批准数', async () => {
  const cwd = workspace()
  seedPending(cwd, 1)
  const result = await runAutoLessons(cwd, {
    evidence, now: () => NOW,
    callModel: async ({ system, user }) => system.includes('独立自主审阅者') ? reviewReply(reviewIds(user)) : reply(evidence.map(evidenceId)),
  })
  assert.equal(result.status, 'completed')
  assert.equal(result.added, 1)
  assert.equal(result.approved, 2)
  assert.equal(result.rejected, 0)
  assert.equal(result.backlog.reviewed, 1)
  const summary = autoSummary(cwd)
  assert.deepEqual(summary.counts, { pending: 0, approved: 2, rejected: 0, withdrawn: 0 })
  const persisted = JSON.parse(fs.readFileSync(path.join(cwd, '.rsi', 'state', 'lessons-auto.json'), 'utf8'))
  assert.equal(persisted.runs.at(-1).approved, 1)
  assert.equal(persisted.runs.at(-1).backlogApproved, 1)
  assert.match(fs.readFileSync(lessonsFile(cwd), 'utf8'), /保留原始报错/)
  assert.match(fs.readFileSync(lessonsFile(cwd), 'utf8'), /旧候选0/)
  fs.rmSync(cwd, { recursive: true, force: true })
})
