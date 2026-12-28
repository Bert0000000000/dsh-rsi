import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply, createRsiApiResource } from '../index.js'
import { runAutoLessons, normalizeAutoConfig, autoSummary, evidenceId } from '../lib/lessons-auto.js'

function workspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'rsi-it-'))
}

function makeCtx(overrides = {}) {
  const tools = new Map()
  const handlers = new Map()
  const ctx = {
    tools: { register(tool) { tools.set(tool.name, tool) } },
    on(name, fn) { handlers.set(name, fn) },
    sessions: { get() { return null } },
    workingDirectory: { get() { return null } },
    inject(names, callback) {
      if (!names.every((name) => typeof ctx.get === 'function' && ctx.get(name))) return
      return callback(ctx)
    },
    ...overrides,
  }
  apply(ctx)
  return { tools, handlers }
}

/** 按工具声明的 output.schema 校验输出：运行时执行器会做同样的事，
 *  这里提前拦截「返回 null 但 schema 声明 object」这类自相矛盾。 */
function assertOutput(schema, value, where) {
  if (value === undefined) return
  if (value === null) {
    assert.ok(schema && schema.nullable === true, where + ' 不能为 null')
    return
  }
  if (!schema || !schema.type) return
  if (schema.type === 'object') {
    assert.ok(typeof value === 'object' && !Array.isArray(value), where + ' 应为 object')
    const props = schema.properties || {}
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) assert.ok(key in props, where + '.' + key + ' 未在 output.schema 中声明')
    }
    for (const [key, prop] of Object.entries(props)) if (key in value) assertOutput(prop, value[key], where + '.' + key)
    return
  }
  if (schema.type === 'array') {
    assert.ok(Array.isArray(value), where + ' 应为 array')
    if (schema.items) value.forEach((item, index) => assertOutput(schema.items, item, where + '[' + index + ']'))
    return
  }
  if (schema.type === 'string') return assert.equal(typeof value, 'string', where + ' 应为 string')
  if (schema.type === 'number') return assert.equal(typeof value, 'number', where + ' 应为 number')
  if (schema.type === 'boolean') return assert.equal(typeof value, 'boolean', where + ' 应为 boolean')
}

async function call(tools, name, args) {
  const tool = tools.get(name)
  assert.ok(tool, '工具未注册：' + name)
  const value = await tool.execute(args)
  assertOutput(tool.output && tool.output.schema, value, name)
  return value
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

test('12 个工具全部注册且参数是合法 JSON Schema', () => {
  const { tools } = makeCtx()
  const names = [...tools.keys()].sort()
  assert.deepEqual(names, ['rsi-adopt', 'rsi-archive', 'rsi-audit', 'rsi-collect', 'rsi-compare', 'rsi-evidence', 'rsi-lesson', 'rsi-plan', 'rsi-propose', 'rsi-review', 'rsi-run', 'rsi-status'].sort())
  for (const [name, tool] of tools) {
    assert.equal(tool.parameters.type, 'object', name)
    assert.ok(tool.parameters.properties, name)
    const text = JSON.stringify(tool.parameters)
    assert.ok(!text.includes('"required":true'), name + ' 残留属性级 required')
    if (tool.parameters.required) {
      assert.ok(Array.isArray(tool.parameters.required), name + ' required 必须是数组')
      for (const key of tool.parameters.required) assert.ok(key in tool.parameters.properties, name + ' required 键必须存在属性')
    }
  }
})

test('plan → 重复执行 → collect 全链路（含 command 评分项）', async () => {
  const cwd = workspace()
  const { tools } = makeCtx()
  const plan = await call(tools, 'rsi-plan', {
    cwd,
    runId: 'it-run',
    task: '写 result.txt 内容为 done',
    repeats: 2,
    budget: 10,
    variants: [
      { label: 'base', harness: '无附加规则' },
      { label: 'cand', edits: [{ component: 'memory', change: '先记事实再动手' }] },
    ],
    rubric: {
      passScore: 2,
      minPassRate: 1,
      items: [
        { id: 'content', kind: 'contains', path: 'result.txt', pattern: 'done', weight: 2 },
        { id: 'node', kind: 'command', run: 'node --version', pattern: 'v\\d+', weight: 1 },
      ],
    },
  })
  assert.equal(plan.repeats, 2)
  assert.equal(plan.totalProbes, 4)
  const runDir = path.join(cwd, '.rsi', 'runs', 'it-run')
  assert.ok(fs.existsSync(path.join(runDir, 'variants', '2-cand', 'edits.json')))
  const config = readJson(path.join(runDir, 'config.json'))
  assert.equal(config.repeats, 2)
  assert.equal(config.mode, 'parallel')
  assert.equal(config.budget, 10)
  assert.equal(config.rubricRuleVersion, 3)
  assert.ok(config.meta && typeof config.meta.node === 'string')
  assert.ok(plan.instructions.includes('第 1/2 次') && plan.instructions.includes('parallel')
    , '指令应包含重复次数与模式')

  const write = (variant, repeat, content) => {
    const dir = path.join(runDir, 'probes', variant, 'r' + repeat)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'result.txt'), content, 'utf8')
  }
  write('1-base', 1, 'done')
  write('1-base', 2, 'done')
  write('2-cand', 1, 'done plus extra')

  const collect = await call(tools, 'rsi-collect', { cwd, runId: 'it-run' })
  assert.equal(collect.repeats, 2)
  assert.equal(collect.hasPassScore, true)
  assert.equal(collect.passed, false)
  assert.deepEqual(collect.failedVariants, ['cand'])
  const baseVariant = collect.variants.find((v) => v.label === 'base')
  assert.equal(baseVariant.executed, 2)
  assert.equal(baseVariant.passed, true)
  assert.equal(baseVariant.passRate, 1)
  const cand = collect.variants.find((v) => v.label === 'cand')
  assert.equal(cand.executed, 1)
  assert.equal(cand.passRate, 0.5)
  assert.equal(cand.passed, false, '重复次数不齐必须失败')
  const report = readJson(path.join(runDir, 'report.json'))
  assert.equal(report.repeats, 2)
  assert.ok(fs.existsSync(path.join(runDir, 'report.md')))

  const run = await call(tools, 'rsi-run', { cwd, runId: 'it-run' })
  assert.ok(run.note.includes('重复 2 次'))
  assert.ok(run.instructions.includes('第 2/2 次'), '缺跑的重复应给出补跑指令')

  const compare = await call(tools, 'rsi-compare', { cwd, runId: 'it-run', a: 'base', b: 'cand', repeat: 1 })
  assert.equal(compare.summary.changed, 1)
  assert.equal('judge' in compare, false, '未给裁判结论时不应返回 judge 键（output.schema 声明为 object）')
  assert.ok(fs.existsSync(compare.comparePath))
  const judged = await call(tools, 'rsi-compare', {
    cwd, runId: 'it-run', a: 'base', b: 'cand', repeat: 1,
    judge: { winner: 'a', reason: 'base 更简洁', confidence: 0.8 },
  })
  assert.equal(judged.judge.winner, 'a')
  const compareJson = readJson(path.join(path.dirname(judged.comparePath), 'compare.json'))
  assert.equal(compareJson.judge.winner, 'a')
})

test('plan 拒绝超预算与非法组件编辑', async () => {
  const cwd = workspace()
  const { tools } = makeCtx()
  await assert.rejects(call(tools, 'rsi-plan', {
    cwd, runId: 'over', task: 't', repeats: 9, budget: 5,
    variants: [{ label: 'a' }, { label: 'b' }],
  }), /预算不足/)
  await assert.rejects(call(tools, 'rsi-plan', {
    cwd, runId: 'bad-edit', task: 't', variants: [{ label: 'a', edits: [{ component: 'nope', change: 'x' }] }],
  }), /未知/)
})

test('archive/restore 与索引血缘', async () => {
  const cwd = workspace()
  const { tools } = makeCtx()
  await call(tools, 'rsi-plan', { cwd, runId: 'parent-run', task: 't', repeats: 1, variants: [{ label: 'a' }], budget: 5 })
  await call(tools, 'rsi-plan', { cwd, runId: 'child-run', task: 't', repeats: 1, parent: 'parent-run', variants: [{ label: 'a' }], budget: 5 })
  const list = await call(tools, 'rsi-archive', { cwd, action: 'list' })
  assert.equal(list.runs.length, 2)
  const archived = await call(tools, 'rsi-archive', { cwd, action: 'archive', runId: 'parent-run' })
  assert.ok(fs.existsSync(archived.path))
  assert.ok(!fs.existsSync(path.join(cwd, '.rsi', 'runs', 'parent-run')))
  const run = await call(tools, 'rsi-run', { cwd, runId: 'child-run' })
  assert.ok(run.runs[0].parent === 'parent-run' || run.runs[0].parent === '')
  const restored = await call(tools, 'rsi-archive', { cwd, action: 'restore', runId: 'parent-run' })
  assert.ok(fs.existsSync(path.join(cwd, '.rsi', 'runs', 'parent-run')))
  assert.ok(restored.path.includes('parent-run'))
})

test('audit 发现 run 目录之外的写入', async () => {
  const cwd = workspace()
  const { tools } = makeCtx()
  await call(tools, 'rsi-plan', { cwd, runId: 'audit-run', task: 't', repeats: 1, variants: [{ label: 'a' }], budget: 5 })
  await new Promise((resolve) => setTimeout(resolve, 20))
  fs.writeFileSync(path.join(cwd, 'outside.md'), '# 越界写入\n', 'utf8')
  const audit = await call(tools, 'rsi-audit', { cwd, runId: 'audit-run' })
  assert.ok(audit.hits.some((hit) => hit.path === 'outside.md'), JSON.stringify(audit.hits))
  assert.equal(audit.hits.every((hit) => !hit.path.startsWith('.rsi/')), true)
})

test('adopt 冒烟失败自动回滚，成功后不可重复采纳', async () => {
  const cwd = workspace()
  const { tools } = makeCtx()
  const proposal = await call(tools, 'rsi-propose', {
    cwd,
    title: '记录失败模式',
    hypothesis: '每次任务前先看教训库',
    changes: [{ file: '.rsi/memory/good.js', description: '加一行', before: '', after: 'export const ok = 1' }],
    basedOnEvidence: 'evidence: tool-error ×3',
  })
  await assert.rejects(call(tools, 'rsi-adopt', {
    cwd, mode: 'workspace', evidence: 'e', proposalId: proposal.proposalId,
    files: [{ path: 'AGENTS.md', content: 'x' }],
  }), /只有 approved/)
  await call(tools, 'rsi-review', { cwd, action: 'approve', proposalId: proposal.proposalId, note: '通过' })
  await assert.rejects(call(tools, 'rsi-adopt', {
    cwd, mode: 'workspace', evidence: 'e', proposalId: proposal.proposalId,
    files: [{ path: '.rsi/bundles/x.js', content: 'x' }],
  }), /白名单/)
  await assert.rejects(call(tools, 'rsi-adopt', {
    cwd, mode: 'workspace', evidence: 'e', proposalId: proposal.proposalId,
    files: [{ path: '.rsi/memory/bad.js', content: 'const x = ;' }],
  }), /冒烟校验失败/)
  assert.equal(fs.existsSync(path.join(cwd, '.rsi', 'memory', 'bad.js')), false, '语法错误文件应被回滚')
  await assert.rejects(call(tools, 'rsi-adopt', {
    cwd, mode: 'workspace', evidence: 'e', proposalId: proposal.proposalId,
    files: [{ path: '.rsi/memory/good.js', content: 'export const ok = 1\n' }],
    smoke: { command: 'node -e "process.exit(1)"' },
  }), /冒烟命令失败/)
  assert.equal(fs.existsSync(path.join(cwd, '.rsi', 'memory', 'good.js')), false)
  const adopted = await call(tools, 'rsi-adopt', {
    cwd, mode: 'workspace', evidence: 'e', proposalId: proposal.proposalId,
    files: [{ path: '.rsi/memory/good.js', content: 'export const ok = 1\n' }],
  })
  assert.ok(adopted.note.includes('冒烟校验'))
  assert.ok(fs.existsSync(path.join(cwd, '.rsi', 'memory', 'good.js')))
  const review = await call(tools, 'rsi-review', { cwd, action: 'list' })
  assert.equal(review.proposals[0].status, 'applied')
  await assert.rejects(call(tools, 'rsi-adopt', {
    cwd, mode: 'workspace', evidence: 'e', proposalId: proposal.proposalId,
    files: [{ path: '.rsi/memory/good.js', content: 'export const ok = 2\n' }],
  }), /只有 approved/)
})

test('证据钩子会脱敏密钥', async () => {
  const cwd = workspace()
  const { handlers } = makeCtx({
    sessions: { get: () => ({ id: 's1' }) },
    workingDirectory: { get: () => cwd },
  })
  const onToolResult = handlers.get('tools/result')
  assert.ok(onToolResult, '缺少 tools/result 钩子')
  onToolResult(
    { agent: { id: 's1' }, name: 'run_code', arguments: { command: 'curl -H "Authorization: Bearer abcdefghijklmnop"' } },
    { isError: true, error: { message: '失败：sk-abcdefghijklmnopqrst' } },
  )
  const dir = path.join(cwd, '.rsi', 'evidence')
  const file = path.join(dir, fs.readdirSync(dir)[0])
  const text = fs.readFileSync(file, 'utf8')
  assert.ok(text.includes('[REDACTED:'), text)
  assert.ok(!text.includes('sk-abcdefghijklmnopqrst'))
  assert.ok(!text.includes('abcdefghijklmnop'))
})

test('feedback 差评经 session/event 进入证据库，过赞与删除不记录', async () => {
  const cwd = workspace()
  const { handlers } = makeCtx({
    sessions: { get: () => ({ id: 's-fb' }) },
    workingDirectory: { get: () => cwd },
  })
  assert.equal(handlers.has('feedback/committed'), false, '0.3.x 已移除 feedback/committed 事件')
  const onSessionEvent = handlers.get('session/event')
  assert.ok(onSessionEvent, '缺少 session/event 钩子')
  const session = { id: 's-fb' }
  onSessionEvent(session, {
    type: 'feedback/message-put',
    data: { sessionId: 's-fb', item: { messageId: 'm1', rating: 'positive', note: '不错' } },
  })
  onSessionEvent(session, {
    type: 'feedback/message-put',
    data: {
      sessionId: 's-fb',
      item: { messageId: 'm2', rating: 'negative', category: 'wrong', note: '错误：sk-abcdefghijklmnopqrst', version: 'v', createdAt: 1, updatedAt: 1 },
    },
  })
  onSessionEvent(session, {
    type: 'feedback/message-delete',
    data: { sessionId: 's-fb', messageId: 'm2' },
  })
  const dir = path.join(cwd, '.rsi', 'evidence')
  assert.deepEqual(fs.readdirSync(dir), ['s-fb.jsonl'])
  const records = fs.readFileSync(path.join(dir, 's-fb.jsonl'), 'utf8').trim().split(/\r?\n/).map((line) => JSON.parse(line))
  assert.equal(records.length, 1)
  assert.equal(records[0].source, 'feedback')
  assert.equal(records[0].rating, 'negative')
  assert.equal(records[0].messageId, 'm2')
  assert.equal(records[0].category, 'wrong')
  assert.ok(records[0].note.includes('[REDACTED:'), records[0].note)
  assert.ok(!records[0].note.includes('sk-abcdefghijklmnopqrst'))
})

test('只读教训 API 仅返回已登记工作区的教训并校验同源来源', async () => {
  const withLessons = workspace()
  const emptyWorkspace = workspace()
  const memory = path.join(withLessons, '.rsi', 'memory')
  fs.mkdirSync(memory, { recursive: true })
  fs.writeFileSync(
    path.join(memory, 'harness-lessons.md'),
    [
      '# Harness 教训库',
      '',
      '## 2026-12-15T13:10:40.028Z · compat',
      '',
      '第一条经验教训',
      '',
      '## 2026-12-15T13:14:52.698Z · startup',
      '',
      '第二条经验教训',
      '',
    ].join('\n'),
    'utf8',
  )

  const registered = []
  makeCtx({
    get(name) {
      if (name === 'webServer') {
        return {
          register(candidate) {
            registered.push(candidate)
            return () => {}
          },
        }
      }
      if (name === 'workspaceRegistry') {
        return {
          list: () => [
            { id: 'w-rsi', title: 'DSH-RSI', path: withLessons },
            { id: 'w-empty', title: '空项目', path: emptyWorkspace },
          ],
        }
      }
      return undefined
    },
    effect(fn) { return fn() },
  })
  assert.equal(registered.length, 2, 'apply 应注册「RSI 改进」与「RSI 总览」两项只读前缀接口')
  const route = registered.find((candidate) => candidate.path === '/rsi/api')
  assert.ok(route, '应注册教训与 OpenViking 共用的只读接口')
  assert.equal(route.kind, 'prefix')
  assert.equal(route.path, '/rsi/api')
  assert.equal(route.auth, 'required')
  assert.equal(typeof route.resource, 'function')

  const call = (url, headers = {}, method = 'GET') => route.resource(
    new Request('http://placeholder' + url, { method, headers }),
  )
  const clientHeaders = { 'x-rsi-client': '1', 'sec-fetch-site': 'same-origin' }

  let response = await call('/rsi/api/lessons')
  assert.equal(response.status, 403, '缺少客户端标记必须拒绝')
  assert.equal((await response.json()).ok, false)

  response = await call('/rsi/api/lessons', { 'x-rsi-client': '1', 'sec-fetch-site': 'cross-site' })
  assert.equal(response.status, 403, '跨站请求必须拒绝')

  response = await call('/rsi/api/lessons', { ...clientHeaders, 'origin': 'http://evil.example' })
  assert.equal(response.status, 403, 'Origin 与 Host 不一致必须拒绝')

  response = await call('/rsi/api/lessons', { ...clientHeaders, 'origin': 'http://127.0.0.1:49862', 'host': '127.0.0.1:49862' })
  assert.equal(response.status, 200, '同源页面请求应成功')
  let payload = await response.json()
  assert.equal(payload.ok, true)
  assert.equal(payload.data.scannedWorkspaces, 2)
  assert.equal(payload.data.workspaceCount, 1, '没有教训库的工作区不应出现在结果中')
  assert.equal(payload.data.totalEntries, 2)
  assert.equal(payload.data.workspaces[0].workspaceId, 'w-rsi')
  assert.equal(payload.data.workspaces[0].title, 'DSH-RSI')
  assert.equal(payload.data.workspaces[0].path, path.resolve(withLessons))
  assert.equal(payload.data.workspaces[0].count, 2)
  assert.deepEqual(payload.data.workspaces[0].entries.map((entry) => entry.tag), ['compat', 'startup'])
  assert.deepEqual(payload.data.workspaces[0].entries.map((entry) => entry.text), ['第一条经验教训', '第二条经验教训'])
  assert.equal(JSON.stringify(payload).includes(emptyWorkspace), false, '不得返回无教训工作区')

  response = await call('/rsi/api/lessons?workspaceId=w-empty', clientHeaders)
  payload = await response.json()
  assert.equal(response.status, 200)
  assert.equal(payload.data.workspaceCount, 0)
  assert.equal(payload.data.totalEntries, 0)

  response = await call('/rsi/api/unknown', clientHeaders)
  assert.equal(response.status, 404)
  response = await call('/rsi/api/lessons', clientHeaders, 'POST')
  assert.equal(response.status, 405)
})

test('webServer 晚于 RSI 插件就绪时仍会注册教训 API，纯 CLI 则只注册工具', () => {
  const cwd = workspace()
  const waiting = []
  const routes = []
  const registered = []
  const { tools } = makeCtx({
    workingDirectory: { get: () => cwd },
    get(name) {
      if (name === 'webServer') return undefined
      return undefined
    },
    inject(names, callback) {
      waiting.push({ names, callback })
    },
  })
  assert.equal(tools.size, 12, 'webServer 缺失时工具仍应正常注册')
  const webWaiting = waiting.filter((item) => item.names.includes('webServer'))
  assert.equal(webWaiting.length, 2, '「RSI 改进」与远端「RSI 总览」各订阅一次 webServer')
  assert.equal(waiting.length, 3, '另外仅订阅一次 llm + agentDefaultModel 用于自动提炼')
  for (const item of waiting) assert.ok(item.names.includes('webServer') || item.names.includes('llm'))
  assert.equal(routes.length, 0)

  // 模拟 DSH 启动完成：webServer 此时才提供，Cordis 会运行子插件回调。
  const webServer = {
    register(candidate) {
      registered.push(candidate)
      routes.push(candidate)
      return () => {
        const index = routes.indexOf(candidate)
        if (index >= 0) routes.splice(index, 1)
      }
    },
  }
  const childScope = {
    webServer,
    get(name) { return name === 'webServer' ? webServer : undefined },
    effect(fn) { return fn() },
  }
  for (const item of webWaiting) item.callback(childScope)
  assert.equal(registered.length, 2, 'webServer 就绪后两个前缀路由都应注册')
  for (const route of registered) {
    assert.equal(route.kind, 'prefix')
    assert.equal(route.auth, 'required')
  }
  assert.deepEqual(registered.map((route) => route.path).sort(), ['/rsi-overview/api', '/rsi/api'])
  const lessonsRoute = registered.find((route) => route.path === '/rsi/api')
  assert.equal(typeof lessonsRoute.resource, 'function')
  assert.equal(typeof registered.find((route) => route.path === '/rsi-overview/api').handler, 'function')
})

test('只读 OpenViking API 使用同源客户端校验并返回快照，失败时返回可解释错误', async () => {
  const snapshot = {
    generatedAt: '2026-12-16T17:20:00.000Z',
    endpoint: 'http://127.0.0.1:1933',
    service: { healthy: true, ready: true, version: 'v0.5.9', userId: 'demo-user', checks: [{ id: 'vectordb', status: 'ok' }] },
    memory: { total: 1, categories: [{ id: 'cases', count: 1 }], entries: [{ path: 'cases/demo.md', title: 'demo', category: 'cases', preview: '演示摘要' }], truncated: false },
    tasks: { available: true, total: 1, counts: { running: 1 } },
  }
  const route = createRsiApiResource({}, { loadOpenViking: async () => snapshot })
  const clientHeaders = { 'x-rsi-client': '1', 'sec-fetch-site': 'same-origin' }
  const call = (url, headers = {}, method = 'GET') => route(new Request('http://placeholder' + url, { method, headers }))

  let response = await call('/rsi/api/openviking')
  assert.equal(response.status, 403, '缺少客户端标记必须拒绝')
  response = await call('/rsi/api/openviking', { ...clientHeaders, 'origin': 'http://evil.example' })
  assert.equal(response.status, 403, '跨站 Origin 必须拒绝')
  response = await call('/rsi/api/openviking', clientHeaders, 'POST')
  assert.equal(response.status, 405)
  response = await call('/rsi/api/openviking', { ...clientHeaders, 'origin': 'http://127.0.0.1:49187', 'host': '127.0.0.1:49187' })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.deepEqual(await response.json(), { ok: true, data: snapshot })

  const failing = createRsiApiResource({}, { loadOpenViking: async () => { throw new Error('无法连接 OpenViking：connect ECONNREFUSED') } })
  response = await failing(new Request('http://placeholder/rsi/api/openviking', { headers: clientHeaders }))
  assert.equal(response.status, 503)
  const payload = await response.json()
  assert.equal(payload.ok, false)
  assert.match(payload.error, /^读取 OpenViking 数据失败：无法连接 OpenViking/)
})

test('自动教训 API 仅接受同源 JSON 的批准/忽略/撤回/立即提炼动作', async () => {
  const cwd = workspace()
  fs.mkdirSync(path.join(cwd, '.rsi', 'memory'), { recursive: true })
  let runs = 0
  const services = {
    workingDirectory: { get: () => cwd, defaultDirectory: cwd },
    workspaceRegistry: { list: () => [{ id: 'w-auto', title: '自动提炼测试', path: cwd }] },
  }
  const ctx = { ...services, get(name) { return services[name] } }
  const route = createRsiApiResource(ctx, { runAuto: async (target) => { runs += 1; assert.equal(target, path.resolve(cwd)); return { status: 'completed', added: 1 } }, loadOpenViking: async () => ({}) })
  const clientHeaders = { 'x-rsi-client': '1', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }
  const call = (method, body, headers = clientHeaders) => route(new Request('http://placeholder/rsi/api/lessons-auto', { method, headers, body }))

  let response = await route(new Request('http://placeholder/rsi/api/lessons', { headers: { 'x-rsi-client': '1', 'sec-fetch-site': 'same-origin' } }))
  assert.equal(response.status, 200)
  let payload = await response.json()
  assert.equal(payload.ok, true)
  assert.equal(payload.data.auto.length, 1)
  assert.equal(payload.data.auto[0].id, 'w-auto')
  assert.equal(payload.data.auto[0].available, true)

  response = await call('POST', JSON.stringify({ workspaceId: 'w-auto', action: 'run' }), { 'x-rsi-client': '1', 'sec-fetch-site': 'same-origin', 'content-type': 'text/plain' })
  assert.equal(response.status, 415)
  response = await call('POST', JSON.stringify({ workspaceId: 'w-auto', action: 'run' }), { 'x-rsi-client': '1', 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' })
  assert.equal(response.status, 403)
  response = await call('POST', JSON.stringify({ workspaceId: 'w-auto', action: 'run' }))
  assert.equal(response.status, 200)
  assert.equal(runs, 1)
  payload = await response.json()
  assert.equal(payload.ok, true)
  assert.equal(payload.data.result.added, 1)

  response = await call('POST', JSON.stringify({ workspaceId: 'w-auto', action: 'approve', id: 'lc-not-found' }))
  assert.equal(response.status, 400)
  assert.equal((await response.json()).ok, false)
  response = await call('POST', JSON.stringify({ workspaceId: 'w-auto', action: 'delete-everything' }))
  assert.equal(response.status, 400)
  fs.rmSync(cwd, { recursive: true, force: true })
})

test('DSH 0.4 工作区无 path 时通过默认环境解析教训目录，失效环境不影响其他工作区', async () => {
  const root = workspace()
  const withLessons = path.join(root, 'environment-project')
  const missing = path.join(root, 'missing-environment-project')
  fs.mkdirSync(path.join(withLessons, '.rsi', 'memory'), { recursive: true })
  fs.mkdirSync(missing, { recursive: true })
  fs.writeFileSync(path.join(withLessons, '.rsi', 'memory', 'harness-lessons.md'), [
    '# Harness 教训库',
    '',
    '## 2026-12-28T09:00:00.000Z · dsh-0.4',
    '',
    '工作区目录应从默认环境的主目录解析。',
    '',
  ].join('\n'), 'utf8')

  const registered = []
  const registry = {
    list: () => [
      // DSH 0.4 shapes: no `path` on either Workspace or Environment.
      { id: 'w-env', title: '环境项目', defaultEnvironmentId: 'env-main' },
      { id: 'w-missing', title: '失效环境', defaultEnvironmentId: 'env-missing' },
    ],
    environments: {
      mainDirectory(id) {
        if (id === 'env-main') return withLessons
        throw new Error('environment unavailable')
      },
    },
  }
  try {
    makeCtx({
      get(name) {
        if (name === 'webServer') {
          return { register(candidate) { registered.push(candidate); return () => {} } }
        }
        if (name === 'workspaceRegistry') return registry
        return undefined
      },
      effect(fn) { return fn() },
    })
    const route = registered.find((candidate) => candidate.path === '/rsi/api')
    assert.ok(route)
    const headers = { 'x-rsi-client': '1', 'sec-fetch-site': 'same-origin' }
    const response = await route.resource(new Request('http://placeholder/rsi/api/lessons', { headers }))
    assert.equal(response.status, 200)
    const payload = await response.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.data.scannedWorkspaces, 1, '只有能解析到目录的工作区才计入扫描')
    assert.equal(payload.data.workspaceCount, 1, '失效环境不应导致其他环境的教训丢失')
    assert.equal(payload.data.totalEntries, 1)
    assert.equal(payload.data.workspaces[0].workspaceId, 'w-env')
    assert.equal(payload.data.workspaces[0].path, path.resolve(withLessons))
    assert.equal(payload.data.workspaces[0].entries[0].tag, 'dsh-0.4')
    const autoGroup = payload.data.auto.find((item) => item.id === 'w-env')
    assert.ok(autoGroup, '自动教训面板也应拿到同一环境目录')
    assert.equal(autoGroup.path, path.resolve(withLessons))
    assert.equal(payload.data.auto.some((item) => item.id === 'w-missing'), false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('rsi-lesson 让 agent 自主检视、批准、拒绝与撤回自动候选', async () => {
  const cwd = workspace()
  const evidence = ['tool-error', 'tool-error', 'feedback'].map((source, index) => ({
    ts: `2026-12-21T02:0${index}:00.000Z`,
    source,
    tool: 'test',
    error: `真实失败证据 ${index + 1}`,
    severity: 1,
  }))
  const ids = evidence.map(evidenceId)
  const reply = (firstTitle) => JSON.stringify([
    { title: '保留原始报错上下文', tag: 'error-handling', trigger: '包装失败结果时', action: '保留原始错误并补充上下文', reason: '多次失败提示被摘要隐藏', evidenceRefs: ids, confidence: 0.9 },
    { title: firstTitle, tag: 'retry-policy', trigger: '上游持续失败时', action: '停止重复提交并报告原因', reason: '重复证据表明失败未改变', evidenceRefs: ids, confidence: 0.8 },
  ])
  try {
    await runAutoLessons(cwd, {
      config: normalizeAutoConfig({ reviewMode: 'manual' }),
      evidence,
      now: () => '2026-12-21T02:00:00.000Z',
      callModel: async () => reply('泛泛重试'),
    })
    const { tools } = makeCtx()
    try {
      await call(tools, 'rsi-lesson', { cwd, action: 'approve', id: 'lc-does-not-exist', note: '不存在' })
      assert.fail('不存在的候选必须报错')
    } catch (error) {
      assert.match(String(error.message || error), /找不到候选教训/)
    }
    const listed = await call(tools, 'rsi-lesson', { cwd, action: 'candidates', status: 'pending' })
    assert.equal(listed.added, false)
    assert.equal(listed.total, 2)
    assert.equal(listed.entries.length, 2)
    assert.ok(listed.entries.every((item) => item.status === 'pending' && item.decidedBy === ''))
    const approvedTarget = listed.entries.find((item) => item.title.includes('保留原始报错上下文'))
    const rejectedTarget = listed.entries.find((item) => item.title.includes('泛泛重试'))
    assert.ok(approvedTarget && rejectedTarget)
    const approved = await call(tools, 'rsi-lesson', { cwd, action: 'approve', id: approvedTarget.id, note: '三次证据支持，动作具体可执行' })
    assert.equal(approved.added, true)
    assert.equal(approved.entries[0].status, 'approved')
    assert.equal(approved.entries[0].decidedBy, 'agent')
    assert.match(approved.note, /已由 agent 自主批准并写入教训库/)
    const rejected = await call(tools, 'rsi-lesson', { cwd, action: 'reject', id: rejectedTarget.id, note: '与已有重试策略重复且未提出新动作' })
    assert.equal(rejected.added, false)
    assert.equal(rejected.entries[0].status, 'rejected')
    assert.equal(rejected.entries[0].decidedBy, 'agent')
    let summary = autoSummary(cwd)
    assert.deepEqual(summary.counts, { pending: 0, approved: 1, rejected: 1, withdrawn: 0 })
    const lessonText = fs.readFileSync(path.join(cwd, '.rsi', 'memory', 'harness-lessons.md'), 'utf8')
    assert.match(lessonText, /保留原始报错上下文/)
    assert.doesNotMatch(lessonText, /泛泛重试/)
    const undone = await call(tools, 'rsi-lesson', { cwd, action: 'undo', id: approvedTarget.id })
    assert.equal(undone.entries[0].status, 'withdrawn')
    summary = autoSummary(cwd)
    assert.deepEqual(summary.counts, { pending: 0, approved: 0, rejected: 1, withdrawn: 1 })
    assert.doesNotMatch(fs.readFileSync(path.join(cwd, '.rsi', 'memory', 'harness-lessons.md'), 'utf8'), /保留原始报错上下文/)
    const all = await call(tools, 'rsi-lesson', { cwd, action: 'candidates', status: 'all' })
    assert.equal(all.total, 2)
    assert.equal(all.entries.length, 2)
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true })
  }
})
