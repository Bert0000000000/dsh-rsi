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
  assert.equal(typeof defaults.cooldownMs, 'number')
  const custom = normalizeAutoConfig({ enabled: false, minEvidence: 2, maxEvidence: 99, minConfidence: 2 })
  assert.equal(custom.enabled, false)
  assert.equal(custom.minEvidence, 2)
  assert.ok(custom.maxEvidence <= 50)
  assert.ok(custom.minConfidence <= 1)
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

test('未达阈值不调用模型；成功后仅生成待确认候选，不直接写教训库', async () => {
  const cwd = workspace()
  let calls = 0
  let result = await runAutoLessons(cwd, { config: normalizeAutoConfig(), evidence: evidence.slice(0, 2), callModel: async () => { calls += 1; return '[]' }, now: () => NOW })
  assert.equal(result.status, 'waiting')
  assert.equal(calls, 0)
  result = await runAutoLessons(cwd, { config: normalizeAutoConfig(), evidence, callModel: async () => { calls += 1; return reply(evidence.map(evidenceId)) }, now: () => NOW })
  assert.equal(result.status, 'completed')
  assert.equal(result.added, 1)
  assert.equal(calls, 1)
  const summary = autoSummary(cwd)
  assert.equal(summary.available, true)
  assert.equal(summary.counts.pending, 1)
  assert.equal(fs.existsSync(lessonsFile(cwd)), false)
  assert.equal(summary.candidates[0].status, 'pending')
  assert.equal(summary.candidates[0].evidence.length, 3)
  // 冷却期不重复调用
  let again = await runAutoLessons(cwd, { config: normalizeAutoConfig(), evidence, callModel: async () => { calls += 1; return '[]' }, now: () => NOW })
  assert.equal(again.status, 'cooldown')
  assert.equal(calls, 1)
  fs.rmSync(cwd, { recursive: true, force: true })
})

test('失败会记录脱敏后的错误并保留证据等待重试', async () => {
  const cwd = workspace()
  await assert.rejects(
    runAutoLessons(cwd, { config: normalizeAutoConfig(), evidence, callModel: async () => { throw new Error('provider failed api_key=sk-1234567890abcdefghijklmnop') }, now: () => NOW }),
    /自动提炼失败/,
  )
  const summary = autoSummary(cwd)
  assert.equal(summary.lastError.includes('sk-1234567890'), false)
  assert.equal(summary.consecutiveFailures, 1)
  assert.equal(summary.counts.pending, 0)
  const retry = await runAutoLessons(cwd, { config: normalizeAutoConfig(), evidence, callModel: async () => reply(evidence.map(evidenceId)), now: () => '2026-12-21T02:10:00.000Z' })
  assert.equal(retry.status, 'completed')
  fs.rmSync(cwd, { recursive: true, force: true })
})

test('确认后才写入教训库，撤回可移除自动条目且重复决定被拒绝', async () => {
  const cwd = workspace()
  fs.writeFileSync(lessonsFile(cwd), '# Harness 教训库\n\n## manual-existing · workspace\n\n已有教训\n')
  await runAutoLessons(cwd, { config: normalizeAutoConfig(), evidence, callModel: async () => reply(evidence.map(evidenceId)), now: () => NOW })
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
