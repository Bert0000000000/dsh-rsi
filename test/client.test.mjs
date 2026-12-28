import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..')
const clientSource = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

/** 收集桩 createElement 树里的纯文本，用于校验页面文案而不引入浏览器环境。 */
function textOf(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  return textOf(node.children)
}

function findNode(node, predicate) {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findNode(child, predicate)
      if (found) return found
    }
    return null
  }
  if (predicate(node)) return node
  return findNode(node.children, predicate)
}

/** 最小 React hook 测试桩：仅实现 RsiMain 用到的 useState/useEffect/useCallback。 */
function createReactHarness({ overrideState, fetchImpl } = {}) {
  const effects = []
  let state = overrideState
  let initialized = overrideState !== undefined
  const React = {
    Fragment: Symbol.for('react.fragment'),
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    useState(initial) {
      if (!initialized) {
        state = typeof initial === 'function' ? initial() : initial
        initialized = true
      }
      const setState = (next) => { state = typeof next === 'function' ? next(state) : next }
      return [state, setState]
    },
    useEffect(effect) { effects.push(effect) },
    useCallback(fn) { return fn },
  }
  return {
    React,
    effects,
    getState: () => state,
    fetchImpl,
  }
}

function loadClient(harness) {
  let loaded
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(definition) { loaded = definition },
      },
    },
    fetch: (...args) => {
      if (!harness.fetchImpl) throw new Error('测试未配置 fetch')
      return harness.fetchImpl(...args)
    },
  }
  vm.runInNewContext(clientSource, sandbox)
  assert.ok(loaded, 'client.js 应调用 __ModuleLoader__.load')
  assert.equal(loaded.id, 'dsh-rsi')
  const plugin = loaded.factory((id) => {
    assert.equal(id, 'react')
    return harness.React
  })
  return { loaded, plugin }
}

function captureRegistrations(plugin) {
  assert.deepEqual(Array.from(plugin.inject), ['slots'])
  const requested = []
  const registrations = []
  const ctx = {
    slots: {
      inject(key, callback) {
        requested.push(key)
        return callback()
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  // 所有注册都集中在同一个插件内；统一工作台只注册一个侧栏入口和一个主页面。
  const byName = new Map(registrations.map((entry) => {
    const id = entry.options.key ?? entry.options.id ?? ''
    return [entry.options.name + ':' + id, entry]
  }))
  return { requested, registrations, byName }
}

async function waitFor(predicate, label) {
  for (let i = 0; i < 80; i += 1) {
    if (predicate()) return
    await new Promise((resolve) => setImmediate(resolve))
  }
  throw new Error('等待超时：' + label)
}

test('client 注册左侧菜单、主页面与会话面板 section，主页面初始读取教训库', () => {
  const harness = createReactHarness()
  const { plugin } = loadClient(harness)
  const { requested, registrations, byName } = captureRegistrations(plugin)
  assert.deepEqual(
    Array.from(requested),
    ['main', 'sidebar.panellist', 'conversation.session.panel.section'],
  )
  assert.equal(registrations.length, 3, '只注册一个主页面、一个侧栏入口和会话侧栏指引')
  assert.equal(registrations.filter((entry) => entry.options.name === 'sidebar.panellist').length, 1, '左侧栏不应再有第二个 RSI 菜单')
  assert.equal(registrations.filter((entry) => entry.options.name === 'main').length, 1, '只保留一个 RSI 主页面')

  const main = byName.get('main:rsi')
  const sidebar = byName.get('sidebar.panellist:rsi')
  const section = byName.get('conversation.session.panel.section:rsi-review')
  assert.ok(main && sidebar && section)
  assert.equal(byName.has('sidebar.panellist:rsi-overview'), false, '原「RSI 总览」侧栏入口应移除')
  assert.equal(byName.has('main:rsi-overview'), false, '原独立「RSI 总览」主页面应移除')
  assert.equal(typeof plugin.components.RsiOverviewPanel, 'function', '实验总览组件保留并复用到统一主页面')

  // 左侧菜单：图标 + 标签，id 必须与 main.key 一致，DSH 才能选中对应主页面。
  assert.equal(main.options.key, 'rsi')
  assert.equal(sidebar.options.id, 'rsi')
  assert.equal(sidebar.options.id, main.options.key)
  assert.equal(sidebar.options.order, 2)
  assert.equal(sidebar.options.label, 'RSI 改进')
  const icon = sidebar.component({ size: 18, active: true })
  assert.ok(icon, '菜单图标组件应返回可渲染节点')

  // 主页面初始渲染：加载态、标题、版本与全部 12 个工具均可见，且已安排加载教训。
  assert.equal(typeof main.component, 'function')
  const pageText = textOf(main.component({}))
  assert.ok(pageText.includes('RSI 改进'))
  assert.ok(pageText.includes('经验教训'))
  assert.ok(pageText.includes('正在读取经验教训'))
  assert.ok(pageText.includes('运行中'))
  assert.ok(pageText.includes('dsh-rsi ' + pkg.version), '主页面版本徽标应与 package.json 同步')
  for (const name of [
    'rsi-plan', 'rsi-run', 'rsi-collect', 'rsi-compare', 'rsi-audit', 'rsi-archive',
    'rsi-evidence', 'rsi-propose', 'rsi-review', 'rsi-adopt', 'rsi-lesson', 'rsi-status',
  ]) {
    assert.ok(pageText.includes(name), '主页面缺少工具 ' + name)
  }
  assert.equal(harness.effects.length, 1, '主页面应通过 useEffect 安排教训库加载')

  // 会话侧栏 section：保留原有审核指引。
  assert.equal(section.options.name, 'conversation.session.panel.section', 'DSH 0.3.x 要求 register 显式声明 name')
  assert.equal(section.options.id, 'rsi-review')
  assert.equal(section.options.order, 50)
  assert.equal(section.options.label, 'RSI 改进')
  assert.ok(textOf(section.component()).includes('rsi-adopt'))
})

test('主页面从只读接口加载真实教训，渲染条目并支持刷新', async () => {
  const payload = {
    ok: true,
    data: {
      generatedAt: '2026-12-15T14:00:00.000Z',
      scannedWorkspaces: 4,
      workspaceCount: 1,
      totalEntries: 2,
      workspaces: [
        {
          workspaceId: 'w-rsi',
          title: 'DSH-RSI',
          path: 'D:\\Projects\\DSH-RSI',
          count: 2,
          updatedAt: '2026-12-15T13:14:52.698Z',
          truncated: false,
          entries: [
            { ts: '2026-12-15T13:10:40.028Z', tag: 'compat', text: '兼容性教训正文' },
            { ts: '2026-12-15T13:14:52.698Z', tag: 'startup', text: '启动冒烟教训正文' },
          ],
        },
      ],
      auto: [{
        id: 'w-rsi', title: 'DSH-RSI', path: 'D:\\Projects\\DSH-RSI', available: true, reviewMode: 'manual',
        counts: { pending: 1, approved: 0, rejected: 0, withdrawn: 0, total: 1 },
        candidates: [{
          id: 'lc-demo', status: 'pending', title: '调用前核对工具 schema', tag: 'schema', confidence: 0.78,
          trigger: '参数多次被拒', action: '读取 schema 后重试', reason: '同字段重复失败',
          evidence: [{ id: 'ev-demo', source: 'tool', tool: 'demo', ts: '2026-12-21T02:00:00Z', excerpt: '参数缺失示例' }],
        }],
      }],
    },
  }
  const calls = []
  const harness = createReactHarness({
    fetchImpl: async (url, options) => {
      calls.push({ url, options })
      return { ok: true, status: 200, json: async () => payload }
    },
  })
  const { plugin } = loadClient(harness)
  const main = captureRegistrations(plugin).byName.get('main:rsi')

  assert.ok(textOf(main.component({})).includes('正在读取经验教训'))
  harness.effects[0]()
  await waitFor(() => harness.getState().status === 'ready', '教训库加载完成')

  const pageText = textOf(main.component({}))
  assert.ok(pageText.includes('2 条 · 1 个项目'))
  assert.ok(pageText.includes('2 条教训'), '主页面顶部应显示教训数量徽标')
  assert.ok(pageText.includes('DSH-RSI'))
  assert.ok(pageText.includes('D:\\Projects\\DSH-RSI'))
  assert.ok(pageText.includes('compat'))
  assert.ok(pageText.includes('startup'))
  assert.ok(pageText.includes('兼容性教训正文'))
  assert.ok(pageText.includes('启动冒烟教训正文'))

  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, '/rsi/api/lessons')
  assert.equal(calls[0].options.credentials, 'same-origin')
  assert.equal(calls[0].options.headers['x-rsi-client'], '1')

  const refresh = findNode(main.component({}), (node) => node.props && node.props.className === 'rsi-refresh')
  assert.ok(refresh, '应渲染刷新按钮')
  assert.equal(refresh.props.type, 'button')
  assert.equal(refresh.props.disabled, false)
  refresh.props.onClick()
  await waitFor(() => calls.length === 2 && harness.getState().status === 'ready', '刷新完成')
  assert.equal(calls[1].url, '/rsi/api/lessons')

  const autoPlugin = loadClient(createReactHarness()).plugin
  const autoView = autoPlugin.components.RsiAutoLessons({ groups: payload.data.auto, onAction: async () => {} })
  const autoText = textOf(autoView)
  assert.ok(autoText.includes('自动教训提炼'))
  assert.ok(autoText.includes('调用前核对工具 schema'), '自动候选应展示标题')
  assert.ok(autoText.includes('1 条待确认'))
  assert.ok(autoText.includes('读取 schema 后重试'), '自动候选应展示建议动作')
  assert.ok(autoText.includes('模型自评置信度 78%'), '置信度必须标明只是模型自评')
  assert.ok(findNode(autoView, (node) => node.type === 'button' && node.props['aria-label'] === '立即提炼 DSH-RSI'), '应提供按工作区立即提炼的按钮')
  assert.ok(findNode(autoView, (node) => node.type === 'button' && textOf(node).includes('确认入库')), '待确认候选应提供确认按钮')
})

test('自动教训面板在 Agent 模式下展示自主决策、拒绝记录与可撤回入库', () => {
  const plugin = loadClient(createReactHarness()).plugin
  const view = plugin.components.RsiAutoLessons({
    groups: [{
      id: 'w-agent', title: 'DSH-RSI', available: true, reviewMode: 'agent', lastSuccessAt: '2026-12-21T02:00:00.000Z',
      counts: { pending: 0, approved: 1, rejected: 1, withdrawn: 1 },
      lastRun: { status: 'completed', backlogReviewed: 13, backlogApproved: 2, backlogRejected: 11 },
      candidates: [
        { id: 'lc-approved', status: 'approved', title: '失败后保留原始上下文', confidence: 0.9, decidedBy: 'agent', decisionNote: '引用具体且动作可执行', evidence: [] },
        { id: 'lc-rejected', status: 'rejected', title: '泛泛重试', confidence: 0.7, decidedBy: 'agent', decisionNote: '缺少验证性动作', evidence: [] },
        { id: 'lc-withdrawn', status: 'withdrawn', title: '已撤回的经验', confidence: 0.8, decidedBy: 'agent', decisionNote: '证据不足', evidence: [] },
      ],
    }],
  })
  const text = textOf(view)
  assert.ok(text.includes('Agent 自主审阅 · 通过即入库'))
  assert.ok(text.includes('1 条已入库') && text.includes('1 条已拒绝'))
  assert.ok(text.includes('历史复审 13 条（批准 2 / 拒绝 11）'), '应展示历史 pending 的自主复审结果')
  assert.ok(text.includes('Agent 决策：引用具体且动作可执行'), '应展示自主通过的理由')
  assert.ok(text.includes('Agent 决策：缺少验证性动作'), '应展示自主拒绝的理由')
  assert.ok(text.includes('已撤回'))
  assert.equal(findNode(view, (node) => node.type === 'button' && textOf(node).includes('确认入库')), null, 'Agent 自主裁决不留给人工审批')
  assert.ok(findNode(view, (node) => node.type === 'button' && textOf(node).includes('撤回')), '自主入库的教训仍可由用户撤回')
})

test('主页面显示教训库读取失败与空状态提示', () => {
  const errorHarness = createReactHarness({
    overrideState: { status: 'error', groups: [], totalEntries: 0, scannedWorkspaces: 0, generatedAt: '', error: 'HTTP 403' },
  })
  const errorMain = captureRegistrations(loadClient(errorHarness).plugin).byName.get('main:rsi')
  const errorText = textOf(errorMain.component({}))
  assert.ok(errorText.includes('读取教训库失败'))
  assert.ok(errorText.includes('HTTP 403'))

  const emptyHarness = createReactHarness({
    overrideState: { status: 'ready', groups: [], totalEntries: 0, scannedWorkspaces: 3, generatedAt: '', error: '' },
  })
  const emptyMain = captureRegistrations(loadClient(emptyHarness).plugin).byName.get('main:rsi')
  const emptyText = textOf(emptyMain.component({}))
  assert.ok(emptyText.includes('还没有经验教训'))
  assert.ok(emptyText.includes('已检查 3 个项目工作区'))
})

test('主页面以 rsi-page 为独立滚动容器，全宽布局在宽屏分栏展示数据与指引', () => {
  const harness = createReactHarness()
  const { plugin } = loadClient(harness)
  const main = captureRegistrations(plugin).byName.get('main:rsi')
  const tree = main.component({})
  const page = findNode(tree, (node) => node.props && node.props.className === 'rsi-page')
  const style = findNode(tree, (node) => node.type === 'style')
  assert.ok(page, '主页面根容器应使用 rsi-page')
  assert.ok(style, '主页面应注入自己的样式')
  const inner = findNode(page.children, (node) => node.props && node.props.className === 'rsi-page-inner')
  assert.ok(inner, '内容应位于 rsi-page-inner 中，使滚动条贴在主面板边缘')
  assert.equal(page.children.length, 1)
  assert.ok(textOf(inner).includes('RSI 改进'))

  const css = textOf(style)
  assert.match(css, /\.rsi-page\{[^}]*height:100%[^}]*min-height:0[^}]*overflow-y:auto/, 'rsi-page 必须占满主面板高度并纵向滚动')
  assert.match(css, /\.rsi-page-inner\{[^}]*width:100%;max-width:none;margin:0;padding:24px clamp\(20px,2\.4vw,38px\)/, 'rsi-page-inner 应铺满可用宽度，而不是限制在固定宽度的居中列')
  assert.match(css, /\.rsi-overview-embed\{[^}]*height:clamp\(500px,62vh,680px\)/, '内嵌总览需要固定高度，避免挤占其余改进内容')
  assert.match(css, /\.rsi-data-grid\{[^}]*display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/, '宽屏下经验教训与 OpenViking 数据应等宽并排成两栏')
  assert.match(css, /\.rsi-lesson-groups\{[^}]*max-height:clamp\(300px,52vh,560px\);overflow-y:auto/, '经验教训栏应限制高度并在栏内滚动，避免长列表把整页撑开')
  assert.match(css, /\.rsi-ov-grid\{[^}]*max-height:clamp\(300px,52vh,560px\);overflow-y:auto/, 'OpenViking 记忆栏应限制高度并在栏内滚动，与左栏保持均衡')
  assert.match(css, /\.rsi-ov-grid\{[^}]*grid-template-columns:repeat\(auto-fill,minmax\(240px,1fr\)\)/, '中等宽度的右栏应能容纳两列紧凑记忆卡片，不浪费横向空间')
  assert.match(css, /\.rsi-guide-grid\{[^}]*display:grid;grid-template-columns:minmax\(0,1\.42fr\) minmax\(320px,\.88fr\)/, '宽屏下自改进闭环与快速开始应组成非对称分栏')
  assert.match(css, /\.rsi-tool-groups\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/, '工具速查应常驻两栏')
  assert.match(css, /@media \(max-width:1380px\)\{\.rsi-data-grid\{grid-template-columns:1fr\}\}/, '窄屏时数据栏应折叠')
  assert.match(css, /@media \(max-width:1100px\)\{\.rsi-guide-grid\{grid-template-columns:1fr\}\}/, '窄屏时指引栏应折叠')

  const overview = findNode(tree, (node) => node.type === plugin.components.RsiOverviewPanel)
  assert.ok(overview, '全局实验总览应直接嵌入统一主页面')
  const embed = findNode(tree, (node) => node.props && node.props.className === 'rsi-overview-embed')
  assert.ok(embed && findNode(embed.children, (node) => node.type === plugin.components.RsiOverviewPanel), '实验总览应位于主页面内的独立展示区')

  const nav = findNode(tree, (node) => node.props && node.props.className === 'rsi-section-nav')
  assert.ok(nav, '顶部应提供全页分区导航')
  assert.equal(nav.children.length, 6)
  assert.ok(nav.children.every((button) => button.props.type === 'button' && typeof button.props.onClick === 'function'))

  const dataGrid = findNode(tree, (node) => node.props && node.props.className === 'rsi-data-grid')
  assert.ok(dataGrid, '经验教训与 OpenViking 应处于同一个数据网格')
  assert.ok(findNode(dataGrid.children, (node) => node.props && node.props.className === 'rsi-section rsi-lesson-section'), '数据网格左栏应为经验教训')
  assert.ok(findNode(dataGrid.children, (node) => node.type === plugin.components.RsiOpenViking), '数据网格右栏应为 OpenViking 记忆')

  const guideGrid = findNode(tree, (node) => node.props && node.props.className === 'rsi-guide-grid')
  assert.ok(guideGrid, '闭环说明与快速开始应处于同一个指引网格')
  assert.ok(findNode(guideGrid.children, (node) => node.props && node.props.id === 'rsi-cycle'))
  assert.ok(findNode(guideGrid.children, (node) => node.props && node.props.id === 'rsi-start'))
})

test('OpenViking 组件加载真实快照，展示服务、分类、记忆与任务并支持筛选和刷新', async () => {
  const payload = {
    ok: true,
    data: {
      generatedAt: '2026-12-16T17:20:00.000Z',
      endpoint: 'http://127.0.0.1:1933',
      service: {
        healthy: true,
        ready: true,
        version: 'v0.5.9',
        accountId: 'personal',
        userId: 'alice',
        checks: [{ id: 'vectordb', status: 'ok' }, { id: 'embedding', status: 'degraded' }],
      },
      memory: {
        total: 3,
        categories: [{ id: 'preferences', count: 1 }, { id: 'entities', count: 1 }, { id: 'events', count: 1 }],
        entries: [
          { uri: 'viking://user/alice/memories/entities/tools/openviking.md', path: 'entities/tools/openviking.md', title: 'openviking', category: 'entities', updatedAt: '2026-12-16T17:03:59.000Z', preview: '长期记忆与跨会话语义召回' },
          { uri: 'viking://user/alice/memories/events/2026/12/demo.md', path: 'events/2026/12/demo.md', title: 'demo', category: 'events', updatedAt: '2026-12-16T16:00:00.000Z', preview: '一次真实事件摘要' },
          { uri: 'viking://user/alice/memories/preferences/alice/style.md', path: 'preferences/alice/style.md', title: 'style', category: 'preferences', updatedAt: '2026-12-16T15:00:00.000Z', preview: '偏好简洁更新' },
        ],
        truncated: false,
      },
      tasks: { available: true, total: 4, counts: { running: 1, pending: 0, completed: 2, failed: 1, cancelled: 0 } },
    },
  }
  const calls = []
  const harness = createReactHarness({
    fetchImpl: async (url, options) => {
      calls.push({ url, options })
      return { ok: true, status: 200, json: async () => payload }
    },
  })
  const { plugin } = loadClient(harness)
  const View = plugin.components.RsiOpenViking
  assert.equal(typeof View, 'function')
  assert.ok(textOf(View({})).includes('正在读取 OpenViking 记忆'))

  harness.effects[0]()
  await waitFor(() => harness.getState().status === 'ready', 'OpenViking 加载完成')
  let tree = View({})
  let text = textOf(tree)
  assert.ok(text.includes('OpenViking 记忆'))
  assert.ok(text.includes('3 条 · 3 个分类'))
  assert.ok(text.includes('服务就绪'))
  assert.ok(text.includes('v0.5.9'))
  assert.ok(text.includes('personal / alice'))
  assert.ok(text.includes('http://127.0.0.1:1933'))
  assert.ok(text.includes('向量库 正常'))
  assert.ok(text.includes('嵌入 degraded'))
  assert.ok(text.includes('长期记忆与跨会话语义召回'))
  assert.ok(text.includes('一次真实事件摘要'))
  assert.ok(text.includes('偏好简洁更新'))
  assert.ok(text.includes('运行中 1'))
  assert.ok(text.includes('已完成 2'))
  assert.ok(text.includes('失败 1'))
  assert.ok(text.includes('最近 4 条任务'))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, '/rsi/api/openviking')
  assert.equal(calls[0].options.credentials, 'same-origin')
  assert.equal(calls[0].options.headers['x-rsi-client'], '1')

  const entityFilter = findNode(tree, (node) => node.props && node.props.className === 'rsi-ov-filter' && textOf(node).startsWith('实体'))
  assert.ok(entityFilter, '应渲染实体分类筛选按钮')
  assert.equal(entityFilter.props['aria-pressed'], false)
  entityFilter.props.onClick()
  tree = View({})
  const gridText = textOf(findNode(tree, (node) => node.props && node.props.className === 'rsi-ov-grid'))
  assert.ok(gridText.includes('长期记忆与跨会话语义召回'))
  assert.ok(!gridText.includes('一次真实事件摘要'))
  assert.ok(!gridText.includes('偏好简洁更新'))

  const refresh = findNode(tree, (node) => node.props && node.props['aria-label'] === '刷新 OpenViking 数据')
  assert.ok(refresh)
  refresh.props.onClick()
  await waitFor(() => calls.length === 2 && harness.getState().status === 'ready', 'OpenViking 刷新完成')
  assert.equal(calls[1].url, '/rsi/api/openviking')
})

test('OpenViking 组件展示不可用与错误状态', async () => {
  const harness = createReactHarness({
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({ ok: false, error: '读取 OpenViking 数据失败：无法连接 OpenViking' }) }),
  })
  const { plugin } = loadClient(harness)
  const View = plugin.components.RsiOpenViking
  View({})
  harness.effects[0]()
  await waitFor(() => harness.getState().status === 'error', 'OpenViking 错误状态')
  const text = textOf(View({}))
  assert.ok(text.includes('读取 OpenViking 数据失败'))
  assert.ok(text.includes('无法连接 OpenViking'))
  assert.ok(text.includes('只读，不会修改记忆'))
})
