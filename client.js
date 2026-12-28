// RSI 工具包客户端模块：
// 1) 左侧一级菜单「RSI 改进」+ 统一主页面（全局实验总览/账本、真实经验教训、OpenViking 记忆、自改进闭环与工具速查）
// 2) 会话侧栏「RSI 改进」审核指引 section
// Electron 客户端没有通用 host RPC 网关，页面提供操作指引；实时数据与批准/拒绝均经对话里的 rsi-* 工具 + .rsi 文件完成。
window.__ModuleLoader__.load({
  id: 'dsh-rsi',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const RSI_VERSION = '1.13.0'

    const SECTION_LINKS = [
      { id: 'rsi-overview', label: '实验总览' },
      { id: 'rsi-lessons', label: '经验教训' },
      { id: 'rsi-openviking', label: 'OpenViking 记忆' },
      { id: 'rsi-cycle', label: '自改进闭环' },
      { id: 'rsi-tools', label: '工具速查' },
      { id: 'rsi-start', label: '快速开始' },
    ]

    const STEPS = [
      { num: '01', title: '规划', body: '固定统一任务 T、变体与评分表；登记 repeats、budget 与父代血缘。' },
      { num: '02', title: '探测', body: '每个变体 × 第 k 次由独立子代理执行；产出隔离在各自 probe 目录。' },
      { num: '03', title: '判分', body: 'rsi-collect 校验 rubric 哈希后机器评分；rsi-compare 做目录级 diff。' },
      { num: '04', title: '沉淀', body: '失败自动成为证据；提案经审核才可采纳，先备份、冒烟，失败自动回滚。' },
    ]

    const TOOL_GROUPS = [
      {
        id: 'experiment',
        title: '实验与对比',
        hint: 'Propose · Probe · Compare',
        glyph: 'loop',
        tools: [
          { name: 'rsi-plan', desc: '建立任务、变体、预算与评分表' },
          { name: 'rsi-run', desc: '查看各变体 × 重复的状态与补跑指令' },
          { name: 'rsi-collect', desc: '逐次评分，按通过率与均值判定' },
          { name: 'rsi-compare', desc: '对比两个变体产出并回写裁判' },
          { name: 'rsi-audit', desc: '审计 probe 是否越界写入' },
          { name: 'rsi-archive', desc: '归档 / 恢复实验，保留血缘' },
        ],
      },
      {
        id: 'memory',
        title: '证据与记忆',
        hint: 'Reflect · Review · Adopt',
        glyph: 'shield',
        tools: [
          { name: 'rsi-evidence', desc: '读取脱敏后的失败证据' },
          { name: 'rsi-propose', desc: '基于证据起草改进提案' },
          { name: 'rsi-review', desc: '审核提案：approve / reject' },
          { name: 'rsi-adopt', desc: '备份、采纳、冒烟与自动回滚' },
          { name: 'rsi-lesson', desc: '追加或查看 harness 教训库' },
          { name: 'rsi-status', desc: '汇总实验、教训、提案与状态' },
        ],
      },
    ]

    const PROMPTS = [
      { label: '开始实验', text: '用 RSI 做一轮改进实验，目标是……' },
      { label: '查看状态', text: '查看 RSI 状态，并结合最近失败证据给出下一步建议' },
      { label: '审核采纳', text: '根据证据起草提案，审核后采纳并跑冒烟验证' },
    ]

    const OV_CATEGORY_LABELS = {
      profile: '画像',
      soul: '核心设定',
      preferences: '偏好',
      entities: '实体',
      events: '事件',
      cases: '案例',
      experiences: '经验',
      trajectories: '轨迹',
      patterns: '模式',
      tools: '工具',
      skills: '技能',
      other: '其他',
    }
    const OV_CHECK_LABELS = {
      agfs: '存储',
      vectordb: '向量库',
      api_key_manager: '密钥管理',
      embedding: '嵌入',
      ollama: '本地模型',
      filesystem: '文件系统',
    }
    const OV_TASK_LABELS = {
      running: '运行中',
      pending: '等待中',
      completed: '已完成',
      failed: '失败',
      cancelled: '已取消',
    }

    const RSI_CSS = `
.rsi-page{--rsi-radius:16px;--dsh-scrollbar-width:9px;--dsh-scrollbar-thumb-border:2px;position:relative;display:block;width:100%;height:100%;min-width:0;min-height:0;box-sizing:border-box;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:1.55;text-align:left}
 .rsi-page-inner{position:relative;width:100%;max-width:none;margin:0;padding:24px clamp(20px,2.4vw,38px) 56px;box-sizing:border-box}
.rsi-page *{box-sizing:border-box}
 .rsi-hero{position:relative;display:block;padding:24px 28px 0;border:1px solid var(--dsw-alias-border-l1);border-radius:20px;background:linear-gradient(118deg,var(--dsw-alias-bg-layer-1) 0%,var(--dsw-alias-bg-layer-1) 68%,var(--dsw-alias-bg-layer-2) 100%);overflow:hidden}
 .rsi-hero::after{content:'';position:absolute;right:-70px;top:-170px;width:360px;height:360px;border-radius:50%;background:var(--dsw-alias-bg-layer-2);opacity:.75;pointer-events:none}
 .rsi-hero-top{position:relative;z-index:1;display:flex;align-items:flex-start;justify-content:space-between;gap:18px 28px;flex-wrap:wrap}
.rsi-hero-main{position:relative;z-index:1;display:flex;align-items:flex-start;gap:18px;min-width:0}
.rsi-mark{display:inline-flex;align-items:center;justify-content:center;flex:none;width:52px;height:52px;border-radius:15px;color:#ffffff;background:linear-gradient(135deg,#1f6feb 0%,#3b82f6 55%,#7aa7ff 100%);box-shadow:0 8px 22px rgba(31,111,235,.26)}
.rsi-eyebrow{margin-bottom:3px;color:var(--dsw-alias-brand-primary);font-size:10.5px;font-weight:700;letter-spacing:.16em;line-height:1.5}
.rsi-hero h1{margin:0;font-size:26px;font-weight:700;letter-spacing:-.02em;line-height:1.25}
 .rsi-hero p{max-width:820px;margin:8px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1.75}
 .rsi-section-nav{position:relative;z-index:1;display:flex;align-items:center;flex-wrap:wrap;gap:3px;margin-top:18px;padding:10px 0 12px;border-top:1px solid var(--dsw-alias-border-l1)}
 .rsi-section-link{display:inline-flex;align-items:center;height:28px;padding:0 11px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:11.5px;font-weight:600;line-height:1;white-space:nowrap;cursor:pointer;transition:background .15s,color .15s}
 .rsi-section-link:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
 .rsi-section-link:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
 .rsi-overview-embed{height:clamp(500px,62vh,680px);margin-top:18px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--rsi-radius);background:var(--dsw-alias-bg-layer-1);overflow:hidden;scroll-margin-top:18px}
.rsi-badges{position:relative;z-index:1;display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.rsi-pill{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font-size:11.5px;font-weight:600;white-space:nowrap}
.rsi-pill-live{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}
.rsi-pill-count{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}
.rsi-live-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:currentColor}
 .rsi-section{margin-top:28px}
 .rsi-lesson-section{margin-top:24px}
 .rsi-data-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;align-items:start;margin-top:22px}
 .rsi-data-grid>.rsi-section{margin-top:0;min-width:0}
 .rsi-ov-section{scroll-margin-top:18px}
 .rsi-lesson-section,.rsi-tools-section,.rsi-flow-section{scroll-margin-top:18px}
 .rsi-guide-grid{display:grid;grid-template-columns:minmax(0,1.42fr) minmax(320px,.88fr);gap:20px;align-items:stretch;margin-top:26px}
 .rsi-guide-grid>.rsi-section{margin-top:0;min-width:0}
 .rsi-guide-grid .rsi-steps{grid-template-columns:repeat(2,minmax(0,1fr))}
.rsi-section-head{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:6px 14px;margin-bottom:12px}
.rsi-lessons-head{align-items:center}
.rsi-lessons-title-wrap{display:flex;align-items:center;flex-wrap:wrap;gap:9px}
.rsi-lessons-tools{display:flex;align-items:center;flex-wrap:wrap;gap:9px}
.rsi-count-badge{display:inline-flex;align-items:center;height:22px;padding:0 9px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:600;line-height:1;white-space:nowrap}
.rsi-refresh{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:11.5px;font-weight:600;line-height:1;cursor:pointer;transition:border-color .15s,opacity .15s}
.rsi-refresh:hover:not(:disabled){border-color:var(--dsw-alias-border-l2)}
.rsi-refresh:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.rsi-refresh:disabled{opacity:.6;cursor:default}
.rsi-spin{animation:rsi-spin 1s linear infinite}
@keyframes rsi-spin{to{transform:rotate(360deg)}}
.rsi-state{display:flex;align-items:flex-start;gap:12px;padding:22px 24px;border:1px dashed var(--dsw-alias-border-l2);border-radius:var(--rsi-radius);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:1.7}
.rsi-state strong{display:block;margin-bottom:3px;color:var(--dsw-alias-label-primary);font-size:13px;font-weight:650}
.rsi-state p{margin:0}
.rsi-state-loading>svg{flex:none;margin-top:2px;color:var(--dsw-alias-brand-primary)}
.rsi-empty-icon{display:inline-flex;align-items:center;justify-content:center;flex:none;width:40px;height:40px;border-radius:12px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary)}
.rsi-state-hint{margin-top:5px!important;font-size:11.5px}
.rsi-state-error{border-style:solid;border-color:var(--dsw-alias-state-error-primary)}
.rsi-state-error strong{color:var(--dsw-alias-state-error-primary)}
.rsi-lesson-groups{display:flex;flex-direction:column;gap:12px;max-height:clamp(300px,52vh,560px);overflow-y:auto;overscroll-behavior:contain;padding-right:4px;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2) transparent}
.rsi-lesson-group{border:1px solid var(--dsw-alias-border-l1);border-radius:var(--rsi-radius);background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.rsi-workspace-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 20px;padding:13px 18px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2)}
.rsi-workspace-title{display:flex;align-items:center;gap:9px;min-width:0}
.rsi-workspace-indicator{width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-brand-primary);flex:none}
.rsi-workspace-title h3{margin:0;font-size:13px;font-weight:650;line-height:1.5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rsi-workspace-count{padding:2px 8px;border-radius:999px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font-size:10.5px;font-weight:600;line-height:1.6;white-space:nowrap}
.rsi-workspace-meta{display:flex;align-items:center;gap:10px;min-width:0;color:var(--dsw-alias-label-secondary);font-size:11px}
.rsi-workspace-meta code{min-width:0;max-width:480px;padding:2px 6px;border-radius:5px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10.5px;line-height:1.6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rsi-workspace-time{font-variant-numeric:tabular-nums;white-space:nowrap}
.rsi-lesson-list{display:flex;flex-direction:column}
.rsi-lesson{display:flex;flex-direction:column;gap:7px;padding:15px 18px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.rsi-lesson:last-child{border-bottom:0}
.rsi-lesson-head{display:flex;align-items:center;flex-wrap:wrap;gap:9px}
.rsi-tag{display:inline-flex;align-items:center;height:21px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-brand-primary);font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10.5px;font-weight:650;line-height:1}
.rsi-lesson-time{color:var(--dsw-alias-label-secondary);font-size:11px;font-variant-numeric:tabular-nums}
.rsi-lesson-text{margin:0;color:var(--dsw-alias-label-primary);font-size:12.5px;line-height:1.8;overflow-wrap:anywhere;white-space:pre-wrap}
.rsi-group-error{padding:16px 18px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.7}
.rsi-truncated{margin:0;padding:10px 18px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:11px}
.rsi-auto{margin-bottom:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--rsi-radius);background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.rsi-auto-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;padding:11px 15px;background:var(--dsw-alias-bg-layer-2);border-bottom:1px solid var(--dsw-alias-border-l1)}
.rsi-auto-title{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.rsi-auto-title strong{font-size:12.5px;font-weight:650}
.rsi-auto-badge{display:inline-flex;align-items:center;height:21px;padding:0 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font-size:10.5px;font-weight:600;white-space:nowrap}
.rsi-auto-badge.is-pending{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.rsi-auto-btn{display:inline-flex;align-items:center;justify-content:center;height:27px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:11px;font-weight:600;line-height:1;cursor:pointer}
.rsi-auto-btn:hover:not(:disabled){border-color:var(--dsw-alias-border-l2)}
.rsi-auto-btn:disabled{opacity:.55;cursor:default}
.rsi-auto-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.rsi-auto-btn.is-primary{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-on-brand,#fff)}
.rsi-auto-btn.is-danger{color:var(--dsw-alias-state-error-primary)}
.rsi-auto-body{padding:12px 15px;display:flex;flex-direction:column;gap:10px}
.rsi-auto-help{margin:0;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.65}
.rsi-auto-group{display:flex;flex-direction:column;gap:8px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1)}
.rsi-auto-group:first-child{padding-top:0;border-top:0}
.rsi-auto-group-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 10px}
.rsi-auto-group-name{font-size:11.5px;font-weight:650;color:var(--dsw-alias-label-primary);min-width:0;overflow-wrap:anywhere}
.rsi-auto-group-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.rsi-auto-meta{color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:1.6;overflow-wrap:anywhere}
.rsi-auto-error{margin:0;padding:8px 10px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:8px;color:var(--dsw-alias-state-error-primary);font-size:11px;line-height:1.6;overflow-wrap:anywhere}
.rsi-candidate{display:flex;flex-direction:column;gap:6px;padding:11px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-base);min-width:0}
 .rsi-candidate.is-approved{border-color:var(--dsw-alias-state-success-primary)}
 .rsi-candidate.is-rejected,.rsi-candidate.is-withdrawn{opacity:.78}
.rsi-candidate-head{display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:6px 10px}
.rsi-candidate-title{font-size:12px;font-weight:650;line-height:1.55;color:var(--dsw-alias-label-primary);min-width:0;overflow-wrap:anywhere}
.rsi-candidate-actions{display:flex;align-items:center;gap:6px;flex:none}
.rsi-candidate p{margin:0;font-size:11.5px;line-height:1.7;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.rsi-candidate p b{color:var(--dsw-alias-label-primary);font-weight:600}
.rsi-candidate details{margin-top:2px}
.rsi-candidate summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:1.7}
.rsi-candidate-evidence{display:flex;flex-direction:column;gap:5px;margin-top:5px;padding:8px 9px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10px;line-height:1.6;overflow-wrap:anywhere}
.rsi-auto-empty{margin:0;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.65}
.rsi-section-title{margin:0;font-size:14px;font-weight:650}
.rsi-section-note{color:var(--dsw-alias-label-secondary);font-size:11.5px}
.rsi-steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:12px}
.rsi-step{padding:18px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--rsi-radius);background:var(--dsw-alias-bg-layer-1);min-width:0}
.rsi-step-num{margin-bottom:8px;color:var(--dsw-alias-brand-primary);font-size:11px;font-weight:700;letter-spacing:.08em;line-height:1.2}
.rsi-step h3{margin:0 0 5px;font-size:13.5px;font-weight:650;line-height:1.4}
.rsi-step p{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.7}
 .rsi-tool-groups{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.rsi-tool-group{padding:19px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--rsi-radius);background:var(--dsw-alias-bg-layer-1);min-width:0}
.rsi-group-head{display:flex;align-items:center;gap:9px;margin-bottom:13px}
.rsi-group-icon{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary)}
.rsi-group-head h3{margin:0;font-size:13px;font-weight:650;white-space:nowrap}
.rsi-group-hint{margin-left:auto;color:var(--dsw-alias-label-secondary);font-size:10.5px;letter-spacing:.02em;white-space:nowrap}
.rsi-tools{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px}
.rsi-tool{min-width:0;padding:10px 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-base)}
.rsi-tool code{display:block;margin-bottom:3px;color:var(--dsw-alias-label-primary);font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:11.5px;font-weight:650;line-height:1.5}
.rsi-tool p{margin:0;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.55}
 .rsi-start{display:flex;flex-direction:column;justify-content:center;gap:14px;margin-top:0;padding:22px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--rsi-radius);background:var(--dsw-alias-bg-layer-1);scroll-margin-top:18px}
.rsi-start h3{margin:0 0 7px;font-size:14px;font-weight:650;line-height:1.4}
.rsi-start p{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.75}
.rsi-prompts{display:flex;flex-direction:column;gap:8px;min-width:0}
.rsi-prompt{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-base);font-size:12px;line-height:1.65}
.rsi-prompt-label{flex:none;margin-top:1px;color:var(--dsw-alias-brand-primary);font-size:10.5px;font-weight:650;white-space:nowrap}
.rsi-prompt-text{min-width:0;color:var(--dsw-alias-label-primary)}
.rsi-foot{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;margin-top:18px;padding:0 2px;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.7}
.rsi-foot code{padding:1px 5px;border-radius:5px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:11px}
.rsi-foot-sep{opacity:.45}
.rsi-ov-card{border:1px solid var(--dsw-alias-border-l1);border-radius:var(--rsi-radius);background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.rsi-ov-status{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px 18px;padding:14px 18px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2)}
.rsi-ov-status-main{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.rsi-ov-endpoint{display:inline-flex;align-items:center;min-width:0;max-width:360px;padding:2px 7px;border-radius:5px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10.5px;line-height:1.6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rsi-ov-checks{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px}
.rsi-ov-check{display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.5;white-space:nowrap}
.rsi-ov-check .rsi-live-dot{width:5px;height:5px;color:var(--dsw-alias-state-success-primary)}
.rsi-ov-check-bad{color:var(--dsw-alias-state-error-primary)}
.rsi-ov-check-bad .rsi-live-dot{background:var(--dsw-alias-state-error-primary)}
.rsi-ov-body{padding:16px 18px 18px}
.rsi-ov-filters{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:14px}
.rsi-ov-filter{display:inline-flex;align-items:center;gap:6px;height:27px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:11px;font-weight:600;line-height:1;white-space:nowrap;cursor:pointer;transition:border-color .15s,color .15s,background .15s}
.rsi-ov-filter:hover{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}
.rsi-ov-filter:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.rsi-ov-filter-active{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary)}
.rsi-ov-filter-count{color:inherit;font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10.5px;opacity:.8}
 .rsi-ov-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;max-height:clamp(300px,52vh,560px);overflow-y:auto;overscroll-behavior:contain;padding-right:4px;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2) transparent}
.rsi-ov-memory{display:flex;flex-direction:column;gap:7px;min-width:0;padding:15px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-base)}
.rsi-ov-memory-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.rsi-ov-memory-title{margin:0;color:var(--dsw-alias-label-primary);font-size:13px;font-weight:650;line-height:1.55;overflow-wrap:anywhere}
.rsi-ov-memory-path{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10.5px;line-height:1.6}
.rsi-ov-memory-preview{display:-webkit-box;margin:0;overflow:hidden;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.75;overflow-wrap:anywhere;white-space:pre-wrap;-webkit-box-orient:vertical;-webkit-line-clamp:5}
.rsi-ov-empty{padding:18px;border:1px dashed var(--dsw-alias-border-l2);border-radius:12px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.7}
.rsi-ov-tasks{display:flex;align-items:center;flex-wrap:wrap;gap:8px 9px;margin-top:16px;padding-top:14px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.6}
.rsi-ov-tasks>strong{color:var(--dsw-alias-label-primary);font-size:12px;font-weight:650}
.rsi-ov-task{display:inline-flex;align-items:center;height:22px;padding:0 9px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:10.5px;font-weight:600;line-height:1;white-space:nowrap}
.rsi-ov-task-running{color:var(--dsw-alias-brand-primary)}
.rsi-ov-task-failed{color:var(--dsw-alias-state-error-primary)}
.rsi-ov-sampled{margin-left:auto;font-size:11px;font-variant-numeric:tabular-nums;white-space:nowrap}
 @media (max-width:1380px){.rsi-data-grid{grid-template-columns:1fr}}
 @media (max-width:1100px){.rsi-guide-grid{grid-template-columns:1fr}}
 @media (max-width:900px){.rsi-tool-groups{grid-template-columns:1fr}}
 @media (max-width:760px){.rsi-ov-grid{grid-template-columns:1fr}.rsi-ov-sampled{margin-left:0}}
 @media (max-width:760px){.rsi-page-inner{padding:18px 14px 44px}.rsi-hero{padding:20px 20px 0}.rsi-hero-top{gap:14px}.rsi-section-nav{margin-top:14px}.rsi-guide-grid .rsi-steps{grid-template-columns:1fr}.rsi-start{gap:14px}.rsi-group-hint{display:none}}
@media (prefers-reduced-motion:reduce){.rsi-spin{animation:none}}
`

    function RsiGlyph({ size = 24 }) {
      const strokeProps = {
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false', style: { display: 'block' } },
        h('path', { d: 'M20 12a8 8 0 1 1-2.34-5.66', ...strokeProps }),
        h('path', { d: 'M20 4v4h-4', ...strokeProps }),
        h('path', { d: 'M12 8.4l1.1 2.5 2.5 1.1-2.5 1.1L12 15.6l-1.1-2.5L8.4 12l2.5-1.1L12 8.4z', fill: 'currentColor' }),
      )
    }

    function EvidenceGlyph({ size = 15 }) {
      const strokeProps = {
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false', style: { display: 'block' } },
        h('path', { d: 'M12 3.2 19 6v5.3c0 4.3-2.8 8-7 9.5-4.2-1.5-7-5.2-7-9.5V6l7-2.8z', ...strokeProps }),
        h('path', { d: 'M8.8 12.1l2.2 2.2 4.3-4.5', ...strokeProps }),
      )
    }

    function RsiMenuIcon({ size = 18, active }) {
      return h(
        'span',
        {
          'aria-hidden': 'true',
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: size,
            height: size,
            color: active ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)',
          },
        },
        h(RsiGlyph, { size }),
      )
    }

    function RsiSection() {
      const line = (text, props) => h('div', props ?? null, text)
      const item = (text) => h('li', { key: text }, text)
      return h(
        'div',
        { style: { padding: '10px 12px', fontSize: '12px', lineHeight: '1.7' } },
        line('RSI 改进 · Recursive Self-Improvement', { style: { fontWeight: 600, marginBottom: '6px' } }),
        line('失败证据自动收集到 <cwd>/.rsi/evidence/（工具报错、agent 错误、负向反馈），落盘前脱敏密钥。'),
        line('每轮结束（turn/end）若新增失败证据 ≥ 3 条，会在 .rsi/inbox/ 生成反思任务卡；未消化卡 ≥ 3 张再生成巡检摘要 digest-<ts>.md。'),
        line('实验支持重复采样（repeats）与预算（budget）：probes/<变体>/r<k>/ 逐次产出，collect 按均值 + passRate 判定。'),
        line('审核流程（在对话中对 agent 说或直接调用工具）：'),
        h(
          'ul',
          { style: { margin: '4px 0', paddingLeft: '18px' } },
          [
            'rsi-plan — 建实验（variants/repeats/mode/budget/rubric，可选 edits 按 8 组件合成）',
            'rsi-run — 查看实验/变体/第 k 次产出与补跑指令',
            'rsi-collect — 逐次评分 + 聚合判定（rubric 哈希校验，任一机器项失败即未通过）',
            'rsi-compare — 同实验两变体的产出 diff，可回写裁判结论',
            'rsi-audit — 检查 probe 是否越界写了 .rsi 之外的文件',
            'rsi-archive — 归档/恢复实验，保留 parent→children 血缘',
            'rsi-propose — 基于证据起草提案',
            'rsi-review — 列提案并 approve/reject（.rsi/proposals/index.json）',
            'rsi-adopt — 仅采纳已 approve 的提案：备份 → 写入 → 冒烟（可选 smoke 命令）→ 记录教训 → 标 applied，失败自动回滚',
            'rsi-lesson — 追加/查看教训库 harness-lessons.md',
          ].map(item),
        ),
        line('评分表在 rsi-plan 时记录 sha256，rsi-collect 比对后才计分；正则评分项有长度/超时/嵌套量词防护。'),
        line('English: runs, failure evidence and reflection/digest cards live under <cwd>/.rsi; review and adoption happen in conversation via the rsi-* tools.', { style: { marginTop: '6px', opacity: 0.75 } }),
      )
    }

    function RefreshGlyph({ size = 14, spinning = false }) {
      const strokeProps = {
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          'aria-hidden': 'true',
          focusable: 'false',
          className: spinning ? 'rsi-spin' : undefined,
          style: { display: 'block', flexShrink: 0 },
        },
        h('path', { d: 'M20 12a8 8 0 1 1-2.34-5.66', ...strokeProps }),
        h('path', { d: 'M20 4v4h-4', ...strokeProps }),
      )
    }

    function formatLessonTime(value) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      const pad = (n) => String(n).padStart(2, '0')
      return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
        + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
    }

    function RsiLessons({ state, onRefresh, onAutoAction }) {
      const status = state?.status || 'loading'
      const groups = Array.isArray(state?.groups) ? state.groups : []
      const busy = status === 'loading' || status === 'refreshing'
      let body = null

      if (status === 'loading') {
        body = h(
          'div',
          { className: 'rsi-state rsi-state-loading', role: 'status' },
          h(RefreshGlyph, { size: 18, spinning: true }),
          h(
            'div',
            null,
            h('strong', null, '正在读取经验教训'),
            h('p', null, '扫描已登记项目工作区的 .rsi/memory/harness-lessons.md…'),
          ),
        )
      } else if (status === 'error') {
        body = h(
          'div',
          { className: 'rsi-state rsi-state-error', role: 'alert' },
          h(
            'div',
            null,
            h('strong', null, '读取教训库失败'),
            h('p', null, state?.error || '未知错误'),
            h('p', { className: 'rsi-state-hint' }, '请确认 dsh-rsi 插件处于运行状态后，点右上角「刷新」重试。'),
          ),
        )
      } else if (!groups.length) {
        body = h(
          'div',
          { className: 'rsi-state rsi-state-empty' },
          h('span', { className: 'rsi-empty-icon' }, h(EvidenceGlyph, { size: 22 })),
          h(
            'div',
            null,
            h('strong', null, '还没有经验教训'),
            h('p', null, '在对话里说「用 rsi-lesson 添加一条教训……」，或完成一次 rsi-adopt 采纳；条目会写入当前项目的 .rsi/memory/harness-lessons.md 并显示在这里。'),
            state?.scannedWorkspaces
              ? h('p', { className: 'rsi-state-hint' }, '已检查 ' + state.scannedWorkspaces + ' 个项目工作区。')
              : null,
          ),
        )
      } else {
        body = h('div', { className: 'rsi-lesson-groups' }, groups.map((group, groupIndex) => {
          const entries = Array.isArray(group.entries) ? group.entries : []
          const count = Number.isFinite(Number(group.count)) ? Number(group.count) : entries.length
          return h(
            'section',
            { className: 'rsi-lesson-group', key: String(group.workspaceId || group.path || groupIndex) },
            h(
              'div',
              { className: 'rsi-workspace-head' },
              h(
                'div',
                { className: 'rsi-workspace-title' },
                h('span', { className: 'rsi-workspace-indicator', 'aria-hidden': 'true' }),
                h('h3', { title: group.title || undefined }, group.title || '未命名工作区'),
                h('span', { className: 'rsi-workspace-count' }, count + ' 条'),
              ),
              h(
                'div',
                { className: 'rsi-workspace-meta' },
                h('code', { title: group.path || '' }, group.path || ''),
                group.updatedAt
                  ? h('time', { className: 'rsi-workspace-time', dateTime: group.updatedAt }, '更新于 ' + formatLessonTime(group.updatedAt))
                  : null,
              ),
            ),
            group.error
              ? h('div', { className: 'rsi-group-error' }, group.error)
              : entries.length
                ? h('div', { className: 'rsi-lesson-list' }, entries.map((entry, entryIndex) => h(
                  'article',
                  { className: 'rsi-lesson', key: String(entry.ts || '') + '-' + entryIndex },
                  h(
                    'div',
                    { className: 'rsi-lesson-head' },
                    h('span', { className: 'rsi-tag' }, entry.tag || 'manual'),
                    h('time', { className: 'rsi-lesson-time', dateTime: entry.ts || undefined }, formatLessonTime(entry.ts) || '时间未知'),
                  ),
                  h('p', { className: 'rsi-lesson-text' }, entry.text || '（空条目）'),
                )))
                : h('div', { className: 'rsi-group-error' }, '教训库存在，但还没有可显示的条目。'),
            group.truncated
              ? h('p', { className: 'rsi-truncated' }, '仅显示最近 ' + entries.length + ' 条，共 ' + count + ' 条。')
              : null,
          )
        }))
      }

      return h(
        'section',
        { className: 'rsi-section rsi-lesson-section', id: 'rsi-lessons', 'aria-labelledby': 'rsi-lessons-title' },
        h(
          'div',
          { className: 'rsi-section-head rsi-lessons-head' },
          h(
            'div',
            { className: 'rsi-lessons-title-wrap' },
            h('h2', { id: 'rsi-lessons-title', className: 'rsi-section-title' }, '经验教训'),
            status === 'ready' || status === 'refreshing'
              ? h('span', { className: 'rsi-count-badge' }, (state?.totalEntries || 0) + ' 条 · ' + groups.length + ' 个项目')
              : null,
          ),
          h(
            'div',
            { className: 'rsi-lessons-tools' },
            h('span', { className: 'rsi-section-note' }, '自动读取已登记工作区的 .rsi/memory/harness-lessons.md'),
            h(
              'button',
              {
                type: 'button',
                className: 'rsi-refresh',
                onClick: onRefresh,
                disabled: busy,
                title: busy ? '正在读取教训库' : '刷新教训库',
                'aria-label': '刷新经验教训',
              },
              h(RefreshGlyph, { size: 14, spinning: busy }),
              h('span', null, busy ? '读取中…' : '刷新'),
            ),
          ),
        ),
        h(RsiAutoLessons, { key: 'rsi-auto', groups: state?.auto || [], onAction: onAutoAction }),
        body,
      )
    }

    function RsiAutoLessons({ groups, onAction }) {
      const list = Array.isArray(groups) ? groups : []
      const manualOnly = list.length > 0 && list.every((group) => group.reviewMode === 'manual')
      const [busy, setBusy] = React.useState('')
      const [error, setError] = React.useState('')
      const act = async (key, payload) => {
        if (typeof onAction !== 'function' || busy) return
        setBusy(key)
        setError('')
        try { await onAction(payload) } catch (err) { setError(err && err.message ? err.message : String(err)) } finally { setBusy('') }
      }
      const rows = list.map((group) => {
        const candidates = group.candidates || []
        const pending = candidates.filter((c) => c.status === 'pending')
        const approved = candidates.filter((c) => c.status === 'approved')
        const counts = group.counts || {}
        const lastRun = group.lastRun || null
        const agentMode = group.reviewMode !== 'manual'
        const runKey = 'run:' + group.id
        const visible = agentMode
          ? candidates.filter((c) => ['pending', 'approved', 'rejected', 'withdrawn'].includes(c.status)).slice(0, 8)
          : [...pending, ...approved]
        const statusLabel = { pending: '待确认', approved: '已入库', rejected: '已拒绝', withdrawn: '已撤回' }
        return h(
          'div',
          { className: 'rsi-auto-group', key: String(group.id || group.path) },
          h(
            'div',
            { className: 'rsi-auto-group-head' },
            h('span', { className: 'rsi-auto-group-name', title: group.path || '' }, group.title || '未命名工作区'),
            h(
              'div',
              { className: 'rsi-auto-group-actions' },
              h('span', { className: 'rsi-auto-badge ' + (pending.length ? 'is-pending' : '') }, pending.length + ' 条待确认'),
              h('span', { className: 'rsi-auto-badge' }, (counts.approved || 0) + ' 条已入库'),
              (counts.rejected || 0) ? h('span', { className: 'rsi-auto-badge is-rejected' }, counts.rejected + ' 条已拒绝') : null,
              onAction
                ? h('button', {
                    type: 'button',
                    className: 'rsi-auto-btn',
                    disabled: Boolean(busy),
                    'aria-label': '立即提炼 ' + (group.title || '工作区'),
                    onClick: () => act(runKey, { workspaceId: group.id, action: 'run' }),
                  }, busy === runKey ? '提炼中…' : '立即提炼')
                : null,
            ),
          ),
          !group.available && group.error
            ? h('p', { className: 'rsi-auto-error', role: 'alert' }, group.error)
            : null,
          group.available
            ? h('p', { className: 'rsi-auto-meta' },
                group.lastSuccessAt ? '最近提炼：' + formatLessonTime(group.lastSuccessAt) : '尚未提炼',
                lastRun && lastRun.backlogReviewed > 0 ? ' · 历史复审 ' + lastRun.backlogReviewed + ' 条（批准 ' + lastRun.backlogApproved + ' / 拒绝 ' + lastRun.backlogRejected + '）' : '',
                group.lastError ? ' · 最近错误：' + group.lastError : '')
            : null,
          visible.length
            ? visible.map((c) => {
                const working = busy === 'candidate:' + group.id + ':' + c.id
                const click = (action) => act('candidate:' + group.id + ':' + c.id, { workspaceId: group.id, action, id: c.id })
                return h(
                  'article',
                  { className: 'rsi-candidate ' + (c.status === 'approved' ? 'is-approved' : c.status === 'rejected' ? 'is-rejected' : c.status === 'withdrawn' ? 'is-withdrawn' : ''), key: c.id },
                  h(
                    'div',
                    { className: 'rsi-candidate-head' },
                    h('span', { className: 'rsi-candidate-title' }, c.title),
                    h(
                      'div',
                      { className: 'rsi-candidate-actions' },
                      h('span', { className: 'rsi-auto-badge ' + (c.status === 'pending' ? 'is-pending' : 'is-' + c.status) }, statusLabel[c.status] || c.status),
                      c.status === 'pending'
                        ? h(React.Fragment, null,
                            h('button', { type: 'button', className: 'rsi-auto-btn is-primary', disabled: Boolean(busy), onClick: () => click('approve') }, working ? '处理中…' : '确认入库'),
                            h('button', { type: 'button', className: 'rsi-auto-btn is-danger', disabled: Boolean(busy), onClick: () => click('reject') }, '忽略'))
                        : c.status === 'approved'
                          ? h('button', { type: 'button', className: 'rsi-auto-btn', disabled: Boolean(busy), onClick: () => click('undo') }, working ? '处理中…' : '撤回')
                          : null,
                    ),
                  ),
                  h('p', null, h('b', null, '触发条件：'), c.trigger || '—'),
                  h('p', null, h('b', null, '建议动作：'), c.action || '—'),
                  h('p', null, h('b', null, '原因：'), c.reason || '—'),
                  h('p', { className: 'rsi-auto-meta' }, '模型自评置信度 ' + Math.round((Number(c.confidence) || 0) * 100) + '%（不是验证结论）'
                    + (c.tag ? ' · 标签 ' + c.tag : '')),
                  c.decisionNote ? h('p', { className: 'rsi-auto-decision' }, (c.decidedBy === 'agent' ? 'Agent 决策：' : '人工决策：') + c.decisionNote) : null,
                  Array.isArray(c.evidence) && c.evidence.length
                    ? h('details', null,
                        h('summary', null, '查看 ' + c.evidence.length + ' 条证据引用'),
                        h('div', { className: 'rsi-candidate-evidence' }, c.evidence.map((ev) => h('div', { key: ev.id }, '[' + ev.id + '] ' + ev.source + (ev.tool ? '/' + ev.tool : '') + (ev.ts ? ' · ' + ev.ts : '') + ' — ' + (ev.excerpt || '')))))
                    : null,
                )
              })
            : group.available ? h('p', { className: 'rsi-auto-empty' }, agentMode
                ? '暂无自动候选。新的失败证据达到阈值后会触发 Agent 独立审阅，通过即入库；也可以点「立即提炼」。'
                : '暂无待确认或已入库的自动候选。新的失败证据达到阈值后会在回合结束自动提炼，也可以点「立即提炼」。') : null,
        )
      })
      return h(
        'div',
        { className: 'rsi-auto', id: 'rsi-auto-lessons', 'aria-label': '自动教训提炼' },
        h(
          'div',
          { className: 'rsi-auto-head' },
          h('div', { className: 'rsi-auto-title' },
            h('strong', null, '自动教训提炼'),
            h('span', { className: 'rsi-auto-badge' }, manualOnly ? '人工确认后写入教训库' : 'Agent 自主审阅 · 通过即入库'),
            h('span', { className: 'rsi-auto-badge' }, manualOnly ? '由当前默认模型提炼' : '提炼与审阅使用独立短调用')),
        ),
        h(
          'div',
          { className: 'rsi-auto-body' },
          h('p', { className: 'rsi-auto-help' }, manualOnly
            ? '从新的失败证据中自动提炼候选教训，不代表已验证结论；确认后才会追加到下方经验教训，忽略或撤回不会改动 harness 文件。'
            : '从新的失败证据中自动提炼候选教训，再由独立审阅调用逐条决定入库或拒绝；通过的行动建议自动追加到下方经验教训并可撤回。吸收的是操作经验，不代表已验证结论；不会自动修改 harness、技能或配置。'),
          error ? h('p', { className: 'rsi-auto-error', role: 'alert' }, error) : null,
          rows.length ? rows : h('p', { className: 'rsi-auto-empty' }, '还没有登记工作区产生自动候选。新的失败证据达到阈值后会在回合结束自动提炼。'),
        ),
      )
    }

    function RsiOpenViking() {
      const [state, setState] = React.useState(() => ({
        status: 'loading',
        data: null,
        error: '',
        filter: 'all',
      }))

      const loadOpenViking = React.useCallback(async (manual) => {
        setState((prev) => ({
          ...prev,
          status: prev.status === 'ready' && manual ? 'refreshing' : 'loading',
          error: '',
        }))
        try {
          const response = await fetch('/rsi/api/openviking', {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { accept: 'application/json', 'x-rsi-client': '1' },
          })
          let payload = null
          try {
            payload = await response.json()
          } catch {
            payload = null
          }
          if (!response.ok || !payload || payload.ok !== true) {
            throw new Error((payload && payload.error) || ('HTTP ' + response.status))
          }
          const data = payload.data && typeof payload.data === 'object' ? payload.data : null
          if (!data || !data.service || !data.memory) throw new Error('OpenViking 返回数据格式不完整')
          setState((prev) => ({ ...prev, status: 'ready', data, error: '' }))
        } catch (error) {
          setState((prev) => ({
            ...prev,
            status: 'error',
            error: error && error.message ? error.message : String(error),
          }))
        }
      }, [])

      React.useEffect(() => {
        loadOpenViking(false)
      }, [loadOpenViking])

      const status = state?.status || 'loading'
      const busy = status === 'loading' || status === 'refreshing'
      const data = state?.data && typeof state.data === 'object' ? state.data : {}
      const memory = data.memory && typeof data.memory === 'object' ? data.memory : {}
      let body = null

      if (status === 'loading') {
        body = h(
          'div',
          { className: 'rsi-state rsi-state-loading', role: 'status' },
          h(RefreshGlyph, { size: 18, spinning: true }),
          h(
            'div',
            null,
            h('strong', null, '正在读取 OpenViking 记忆'),
            h('p', null, '连接本机 OpenViking，读取服务状态、个人记忆条目与后台任务…'),
          ),
        )
      } else if (status === 'error') {
        body = h(
          'div',
          { className: 'rsi-state rsi-state-error', role: 'alert' },
          h(
            'div',
            null,
            h('strong', null, '读取 OpenViking 数据失败'),
            h('p', null, state?.error || '未知错误'),
            h('p', { className: 'rsi-state-hint' }, '请确认本机 OpenViking 服务正在运行，并检查 ~/.openviking/ovcli.conf 的地址与访问凭证；此面板只读，不会修改记忆。'),
          ),
        )
      } else {
        const service = data.service && typeof data.service === 'object' ? data.service : {}
        const tasks = data.tasks && typeof data.tasks === 'object' ? data.tasks : { available: false }
        const categories = Array.isArray(memory.categories) ? memory.categories : []
        const entries = Array.isArray(memory.entries) ? memory.entries : []
        const checks = Array.isArray(service.checks) ? service.checks : []
        const activeFilter = state?.filter && state.filter !== 'all' && categories.some((item) => item.id === state.filter)
          ? state.filter
          : 'all'
        const visibleEntries = activeFilter === 'all' ? entries : entries.filter((entry) => entry.category === activeFilter)
        const total = Number.isFinite(Number(memory.total)) ? Number(memory.total) : entries.length
        const live = service.healthy === true && service.ready === true
        const identity = [service.accountId, service.userId].filter(Boolean).join(' / ')
        const taskItems = Object.entries(tasks.counts && typeof tasks.counts === 'object' ? tasks.counts : {})
          .filter(([, count]) => Number(count) > 0)
        const filterButton = (id, label, count) => h(
          'button',
          {
            key: id,
            type: 'button',
            className: 'rsi-ov-filter' + (activeFilter === id ? ' rsi-ov-filter-active' : ''),
            'aria-pressed': activeFilter === id,
            onClick: () => setState((prev) => ({ ...prev, filter: id })),
          },
          label,
          h('span', { className: 'rsi-ov-filter-count' }, String(count)),
        )
        const statusRow = h(
          'div',
          { className: 'rsi-ov-status' },
          h(
            'div',
            { className: 'rsi-ov-status-main' },
            h('span', { className: 'rsi-pill ' + (live ? 'rsi-pill-live' : '') }, h('i', { className: 'rsi-live-dot', 'aria-hidden': 'true' }), live ? '服务就绪' : '服务未就绪'),
            service.version ? h('span', { className: 'rsi-pill' }, service.version) : null,
            identity ? h('span', { className: 'rsi-ov-check' }, identity) : null,
            data.endpoint ? h('code', { className: 'rsi-ov-endpoint', title: data.endpoint }, data.endpoint) : null,
          ),
          checks.length
            ? h(
              'div',
              { className: 'rsi-ov-checks', 'aria-label': 'OpenViking 就绪检查' },
              checks.map((check) => h(
                'span',
                { key: check.id, className: 'rsi-ov-check' + (check.status === 'ok' ? '' : ' rsi-ov-check-bad') },
                h('i', { className: 'rsi-live-dot', 'aria-hidden': 'true' }),
                (OV_CHECK_LABELS[check.id] || check.id) + ' ' + (check.status === 'ok' ? '正常' : check.status),
              )),
            )
            : null,
        )
        const cards = visibleEntries.length
          ? h(
            'div',
            { className: 'rsi-ov-grid' },
            visibleEntries.map((entry, index) => h(
              'article',
              { className: 'rsi-ov-memory', key: String(entry.uri || entry.path || index) },
              h(
                'div',
                { className: 'rsi-ov-memory-head' },
                h('span', { className: 'rsi-tag', title: entry.category || '' }, OV_CATEGORY_LABELS[entry.category] || entry.category || '其他'),
                h('time', { className: 'rsi-lesson-time', dateTime: entry.updatedAt || undefined }, formatLessonTime(entry.updatedAt) || '时间未知'),
              ),
              h('h3', { className: 'rsi-ov-memory-title', title: entry.title || undefined }, entry.title || '未命名记忆'),
              entry.path ? h('code', { className: 'rsi-ov-memory-path', title: entry.path }, entry.path) : null,
              h('p', { className: 'rsi-ov-memory-preview' }, entry.preview || '（该条目没有摘要）'),
            )),
          )
          : h('div', { className: 'rsi-ov-empty' }, entries.length ? '这个分类下暂时没有记忆。' : 'OpenViking 里还没有个人记忆。')
        const taskRow = h(
          'div',
          { className: 'rsi-ov-tasks' },
          h('strong', null, '后台抽取任务'),
          tasks.available === false
            ? h('span', null, '任务状态暂不可用' + (tasks.error ? '：' + tasks.error : ''))
            : taskItems.length
              ? taskItems.map(([name, count]) => h(
                'span',
                { key: name, className: 'rsi-ov-task' + (name === 'running' || name === 'failed' ? ' rsi-ov-task-' + name : '') },
                (OV_TASK_LABELS[name] || name) + ' ' + count,
              ))
              : h('span', null, '暂无记录'),
          tasks.available !== false && tasks.total ? h('span', { className: 'rsi-ov-sampled' }, '最近 ' + tasks.total + ' 条任务 · 采样于 ' + (formatLessonTime(data.generatedAt) || '刚刚')) : null,
        )
        body = h(
          'div',
          { className: 'rsi-ov-card' },
          statusRow,
          h(
            'div',
            { className: 'rsi-ov-body' },
            h(
              'div',
              { className: 'rsi-ov-filters', role: 'group', 'aria-label': '按记忆分类筛选' },
              filterButton('all', '全部', total),
              categories.map((category) => filterButton(category.id, OV_CATEGORY_LABELS[category.id] || category.id, category.count)),
            ),
            cards,
            memory.truncated ? h('p', { className: 'rsi-truncated' }, '仅显示最近 ' + entries.length + ' 条，共 ' + total + ' 条。') : null,
            taskRow,
          ),
        )
      }

      return h(
        'section',
        { className: 'rsi-section rsi-ov-section', id: 'rsi-openviking', 'aria-labelledby': 'rsi-ov-title' },
        h(
          'div',
          { className: 'rsi-section-head rsi-lessons-head' },
          h(
            'div',
            { className: 'rsi-lessons-title-wrap' },
            h('h2', { id: 'rsi-ov-title', className: 'rsi-section-title' }, 'OpenViking 记忆'),
            status === 'ready' || status === 'refreshing'
              ? h('span', { className: 'rsi-count-badge' }, (Number(memory.total) || 0) + ' 条 · ' + (Array.isArray(memory.categories) ? memory.categories.length : 0) + ' 个分类')
              : null,
          ),
          h(
            'div',
            { className: 'rsi-lessons-tools' },
            h('span', { className: 'rsi-section-note' }, '本机只读采样 · 不修改记忆'),
            h(
              'button',
              {
                type: 'button',
                className: 'rsi-refresh',
                onClick: () => { if (!busy) loadOpenViking(true) },
                disabled: busy,
                title: busy ? '正在读取 OpenViking 数据' : '刷新 OpenViking 数据',
                'aria-label': '刷新 OpenViking 数据',
              },
              h(RefreshGlyph, { size: 14, spinning: busy }),
              h('span', null, busy ? '读取中…' : '刷新'),
            ),
          ),
        ),
        body,
      )
    }

    function scrollToRsiSection(id) {
      if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return
      const target = document.getElementById(id)
      if (!target || typeof target.scrollIntoView !== 'function') return
      const reduceMotion = typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })
    }

    function RsiMain() {
      const [lessons, setLessons] = React.useState(() => ({
        status: 'loading',
        groups: [],
        auto: [],
        totalEntries: 0,
        scannedWorkspaces: 0,
        generatedAt: '',
        error: '',
      }))

      const loadLessons = React.useCallback(async (manual) => {
        setLessons((prev) => ({
          ...prev,
          status: prev.status === 'ready' && manual ? 'refreshing' : 'loading',
          error: '',
        }))
        try {
          const response = await fetch('/rsi/api/lessons', {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { accept: 'application/json', 'x-rsi-client': '1' },
          })
          let payload = null
          try {
            payload = await response.json()
          } catch {
            payload = null
          }
          if (!response.ok || !payload || payload.ok !== true) {
            throw new Error((payload && payload.error) || ('HTTP ' + response.status))
          }
          const data = payload.data && typeof payload.data === 'object' ? payload.data : {}
          const groups = Array.isArray(data.workspaces) ? data.workspaces : []
          setLessons({
            status: 'ready',
            groups,
            auto: Array.isArray(data.auto) ? data.auto : [],
            totalEntries: Number.isFinite(Number(data.totalEntries))
              ? Number(data.totalEntries)
              : groups.reduce((sum, group) => sum + (Number(group.count) || 0), 0),
            scannedWorkspaces: Number(data.scannedWorkspaces) || 0,
            generatedAt: typeof data.generatedAt === 'string' ? data.generatedAt : '',
            error: '',
          })
        } catch (error) {
          setLessons((prev) => ({
            ...prev,
            status: 'error',
            error: error && error.message ? error.message : String(error),
          }))
        }
      }, [])

      React.useEffect(() => {
        loadLessons(false)
      }, [loadLessons])

      const lessonsBusy = lessons.status === 'loading' || lessons.status === 'refreshing'
      const onRefreshLessons = () => {
        if (!lessonsBusy) loadLessons(true)
      }
      const onAutoAction = React.useCallback(async (payload) => {
        const response = await fetch('/rsi/api/lessons-auto', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { accept: 'application/json', 'content-type': 'application/json', 'x-rsi-client': '1' },
          body: JSON.stringify(payload || {}),
        })
        let result = null
        try { result = await response.json() } catch { result = null }
        if (!response.ok || !result || result.ok !== true) throw new Error((result && result.error) || ('HTTP ' + response.status))
        await loadLessons(true)
        return result.data
      }, [loadLessons])
      const lessonsSection = RsiLessons({ state: lessons, onRefresh: onRefreshLessons, onAutoAction })

      const stepCards = STEPS.map((step) => h(
        'article',
        { className: 'rsi-step', key: step.num },
        h('div', { className: 'rsi-step-num' }, step.num),
        h('h3', null, step.title),
        h('p', null, step.body),
      ))

      const toolGroups = TOOL_GROUPS.map((group) => h(
        'section',
        { className: 'rsi-tool-group', key: group.id },
        h(
          'div',
          { className: 'rsi-group-head' },
          h('span', { className: 'rsi-group-icon' }, group.glyph === 'loop' ? h(RsiGlyph, { size: 16 }) : h(EvidenceGlyph, { size: 16 })),
          h('h3', null, group.title),
          h('span', { className: 'rsi-group-hint' }, group.hint),
        ),
        h('div', { className: 'rsi-tools' }, group.tools.map((tool) => h(
          'div',
          { className: 'rsi-tool', key: tool.name },
          h('code', null, tool.name),
          h('p', null, tool.desc),
        ))),
      ))

      const prompts = PROMPTS.map((prompt) => h(
        'div',
        { className: 'rsi-prompt', key: prompt.label },
        h('span', { className: 'rsi-prompt-label' }, prompt.label),
        h('span', { className: 'rsi-prompt-text' }, '“' + prompt.text + '”'),
      ))

      return h(
        React.Fragment,
        null,
        h('style', { key: 'rsi-main-style' }, RSI_CSS),
        h(
          'div',
          { className: 'rsi-page' },
          h(
            'div',
            { className: 'rsi-page-inner' },
            h(
              'header',
              { className: 'rsi-hero' },
              h(
                'div',
                { className: 'rsi-hero-top' },
                h(
                  'div',
                  { className: 'rsi-hero-main' },
                  h('span', { className: 'rsi-mark' }, h(RsiGlyph, { size: 28 })),
                  h(
                    'div',
                    { style: { minWidth: 0 } },
                    h('div', { className: 'rsi-eyebrow' }, 'RECURSIVE SELF-IMPROVEMENT'),
                    h('h1', null, 'RSI 改进'),
                    h('p', null, '把失败证据变成可验证的 harness 改动：用实验比较变体，用机器评分与隔离审计守住结论，再经审核、备份、冒烟与回滚完成采纳。'),
                  ),
                ),
                h(
                  'div',
                  { className: 'rsi-badges' },
                  h('span', { className: 'rsi-pill rsi-pill-live' }, h('i', { className: 'rsi-live-dot', 'aria-hidden': 'true' }), '运行中'),
                  (lessons.status === 'ready' || lessons.status === 'refreshing') && lessons.totalEntries > 0
                    ? h('span', { className: 'rsi-pill rsi-pill-count' }, lessons.totalEntries + ' 条教训')
                    : null,
                  h('span', { className: 'rsi-pill' }, 'dsh-rsi ' + RSI_VERSION),
                ),
              ),
              h(
                'nav',
                { className: 'rsi-section-nav', 'aria-label': '页面分区' },
                ...SECTION_LINKS.map((link) => h(
                  'button',
                  {
                    key: link.id,
                    type: 'button',
                    className: 'rsi-section-link',
                    onClick: () => scrollToRsiSection(link.id),
                  },
                  link.label,
                )),
              ),
            ),
            h(
              'section',
              { className: 'rsi-overview-embed', key: 'rsi-overview-embed', id: 'rsi-overview', 'aria-label': 'RSI 实验总览' },
              h(RsiOverviewPanel, { key: 'rsi-overview-panel' }),
            ),
            h(
              'div',
              { className: 'rsi-data-grid' },
              lessonsSection,
              h(RsiOpenViking, { key: 'rsi-openviking' }),
            ),
            h(
              'div',
              { className: 'rsi-guide-grid' },
              h(
                'section',
                { className: 'rsi-section rsi-flow-section', id: 'rsi-cycle' },
                h(
                  'div',
                  { className: 'rsi-section-head' },
                  h('h2', { className: 'rsi-section-title' }, '自改进闭环'),
                  h('span', { className: 'rsi-section-note' }, '证据驱动 · 可重复 · 可审计 · 可回滚'),
                ),
                h('div', { className: 'rsi-steps' }, stepCards),
              ),
              h(
                'section',
                { className: 'rsi-start', id: 'rsi-start' },
                h(
                  'div',
                  null,
                  h('div', { className: 'rsi-eyebrow' }, 'QUICK START'),
                  h('h3', null, '在对话里直接开始'),
                  h('p', null, '经验教训这里实时读取各项目工作区的教训库；实验、证据与采纳由对话中的 rsi-* 工具执行，其余实时数据以 Agent 返回结果和当前工作区的 .rsi/ 文件为准。'),
                ),
                h('div', { className: 'rsi-prompts' }, prompts),
              ),
            ),
            h(
              'section',
              { className: 'rsi-section rsi-tools-section', id: 'rsi-tools' },
              h(
                'div',
                { className: 'rsi-section-head' },
                h('h2', { className: 'rsi-section-title' }, '工具速查'),
                h('span', { className: 'rsi-section-note' }, '12 个全局 rsi-* 工具，由对话中的 Agent 调用'),
              ),
              h('div', { className: 'rsi-tool-groups' }, toolGroups),
            ),
            h(
              'footer',
              { className: 'rsi-foot' },
              h('span', null, '运行数据 ', h('code', null, '<workspace>/.rsi/')),
              h('span', { className: 'rsi-foot-sep' }, '·'),
              h('span', null, '采纳门禁：approved + 冒烟校验'),
              h('span', { className: 'rsi-foot-sep' }, '·'),
              h('span', null, '失败自动回滚并保留备份'),
            ),
          ),
        ),
      )
    }

    // 远端 main（v1.5.0）的实验总览客户端：独立闭包实现，作为「RSI 改进」
    // 统一主页面的内嵌总览区渲染，不再单独注册侧栏入口或主页面。
    function createRsiOverviewClient(require) {
var React = require('react');
      var h = React.createElement;
      var useState = React.useState;
      var useEffect = React.useEffect;
      var useRef = React.useRef;
      var useMemo = React.useMemo;

      /* The apply context is Node-free, so the panel reaches services through
       * this closure instead of a prop the slot shell does not pass. */
      var shared = { ctx: null, boot: null, active: { sessionId: null, cwd: '' } };
      var API_PATH = '/rsi-overview/api/overview';
      var SYNC_PATH = '/rsi-overview/api/sync';
      var MAX_HINTS = 32;

      /* ---------------------------------------------------------------- text */

      var STRINGS = {
        zh: {
          entryLabel: 'RSI 总览',
          title: 'RSI 实验总览',
          subtitle: '跨所有工作区聚合的只读 .rsi 实验记录',
          refresh: '刷新',
          refreshing: '读取中…',
          workspace: '工作区',
          allWorkspaces: '全部工作区',
          filterWorkspace: '筛选工作区',
          workspaceUnit: '个工作区',
          statRuns: '实验数',
          statPassRate: '最近 collect 通过率',
          statProposals: '待审提案',
          statEvidence: '失败证据',
          statLessons: '采纳教训',
          runsUnit: '个实验',
          runsActive: '运行中',
          runsArchived: '已归档',
          noCollect: '尚未 collect',
          libraryMissing: '未创建提案库',
          evidenceFiles: '个证据文件',
          lessonBlocks: '条教训',
          tabRuns: '实验',
          tabProposals: '提案',
          tabEvidence: '证据',
          tabLessons: '教训',
          tabLedger: '账本',
          ledgerHint: '跨工作区汇总的教训与提案；批准、采纳仍回对话用 rsi-* 工具。',
          syncLedger: '同步账本',
          syncing: '同步中…',
          ledgerNever: '尚未同步',
          ledgerUpdated: '更新于',
          ledgerEmpty: '全局账本还没有条目。点「同步账本」把各工作区的教训汇总进来。',
          ledgerSources: '个来源',
          ledgerLesson: '教训',
          ledgerProposal: '提案',
          syncAdded: '同步完成',
          syncFailed: '同步失败',
          syncNothing: '没有新条目',
          emptyTitle: '还没有 RSI 记录',
          emptyDetail: '当前工作区没有 .rsi 目录。先用 rsi 技能或 rsi-* 工具做一轮实验，再刷新这里。',
          emptyGlobalTitle: '还没有可聚合的 RSI 记录',
          emptyGlobalDetail: '已注册工作区里都没有 .rsi 目录。先在一个工作区跑一轮实验，再刷新这里。',
          emptyNoWorkspace: '尚未确定工作区',
          emptyNoWorkspaceDetail: '无法从界面推断当前工作区路径。在对话里打开一个工作区后再刷新。',
          triedPaths: '已尝试的路径',
          loadFailed: '读取失败',
          retry: '重试',
          listEmpty: '暂无记录',
          listEmptyRuns: '还没有实验目录（.rsi/runs）。',
          listEmptyProposals: '提案库为空。批准、采纳请回对话用 rsi-review / rsi-adopt。',
          listEmptyEvidence: '没有采集到失败证据。',
          listEmptyLessons: '沉淀区还没有教训条目。',
          detailPlaceholder: '从左侧选一条记录查看详情。',
          statusPassed: '通过',
          statusFailed: '未通过',
          statusUnscored: '待评分',
          statusPlanned: '计划中',
          statusArchived: '已归档',
          pending: '待审',
          approved: '已批准',
          rejected: '已驳回',
          applied: '已采纳',
          unknown: '未知',
          variants: '变体',
          repeats: '重复',
          passRate: '通过率',
          score: '均分',
          rubric: '评分表校验',
          rubricOk: '已校验',
          rubricUnverified: '未校验',
          created: '创建',
          updated: '更新',
          parent: '父代实验',
          archivedAt: '归档时间',
          reportTitle: 'collect 报告',
          checklist: '评分项',
          hypothesis: '改进假设',
          evidenceRef: '依据证据',
          changes: '拟改动',
          body: '正文',
          toolLabel: '工具',
          sourceLabel: '来源',
          fileLabel: '文件',
          timeLabel: '时间',
          argsLabel: '参数',
          truncated: '仅显示最近一部分记录',
          reachedFiles: '证据目录里的文件较多，仅统计最近的若干文件。',
          yes: '是',
          no: '否',
          variantsPassed: '通过变体',
        },
        en: {
          entryLabel: 'RSI overview',
          title: 'RSI experiment overview',
          subtitle: 'Read-only .rsi records aggregated across every workspace',
          refresh: 'Refresh',
          refreshing: 'Reading…',
          workspace: 'Workspace',
          allWorkspaces: 'All workspaces',
          filterWorkspace: 'Filter workspace',
          workspaceUnit: 'workspaces',
          statRuns: 'Experiments',
          statPassRate: 'Latest collect pass rate',
          statProposals: 'Proposals awaiting review',
          statEvidence: 'Failure evidence',
          statLessons: 'Adopted lessons',
          runsUnit: 'experiments',
          runsActive: 'live',
          runsArchived: 'archived',
          noCollect: 'no collect yet',
          libraryMissing: 'proposal library not created',
          evidenceFiles: 'evidence files',
          lessonBlocks: 'lessons',
          tabRuns: 'Experiments',
          tabProposals: 'Proposals',
          tabEvidence: 'Evidence',
          tabLessons: 'Lessons',
          tabLedger: 'Ledger',
          ledgerHint: 'Lessons and proposals aggregated across workspaces; approve/adopt still happens in the conversation with rsi-* tools.',
          syncLedger: 'Sync ledger',
          syncing: 'Syncing…',
          ledgerNever: 'never synced',
          ledgerUpdated: 'Updated',
          ledgerEmpty: 'The global ledger is empty. Use "Sync ledger" to collect lessons from every workspace.',
          ledgerSources: 'sources',
          ledgerLesson: 'lesson',
          ledgerProposal: 'proposal',
          syncAdded: 'Sync complete',
          syncFailed: 'Sync failed',
          syncNothing: 'No new entries',
          emptyTitle: 'No RSI records yet',
          emptyDetail: 'This workspace has no .rsi directory. Run one round with the rsi skill or the rsi-* tools, then refresh here.',
          emptyGlobalTitle: 'No RSI records to aggregate yet',
          emptyGlobalDetail: 'None of the registered workspaces has a .rsi directory. Run one round in a workspace, then refresh here.',
          emptyNoWorkspace: 'No workspace resolved',
          emptyNoWorkspaceDetail: 'The current workspace path could not be derived from the interface. Open a workspace in the conversation and refresh.',
          triedPaths: 'Paths tried',
          loadFailed: 'Read failed',
          retry: 'Retry',
          listEmpty: 'No records',
          listEmptyRuns: 'No run directories under .rsi/runs yet.',
          listEmptyProposals: 'The proposal library is empty. Approve or adopt in the conversation with rsi-review / rsi-adopt.',
          listEmptyEvidence: 'No failure evidence has been collected.',
          listEmptyLessons: 'No lessons recorded yet.',
          detailPlaceholder: 'Select a record on the left to see details.',
          statusPassed: 'passed',
          statusFailed: 'failed',
          statusUnscored: 'unscored',
          statusPlanned: 'planned',
          statusArchived: 'archived',
          pending: 'pending',
          approved: 'approved',
          rejected: 'rejected',
          applied: 'applied',
          unknown: 'unknown',
          variants: 'Variants',
          repeats: 'Repeats',
          passRate: 'Pass rate',
          score: 'Score',
          rubric: 'Rubric check',
          rubricOk: 'verified',
          rubricUnverified: 'unverified',
          created: 'Created',
          updated: 'Updated',
          parent: 'Parent run',
          archivedAt: 'Archived',
          reportTitle: 'Collect report',
          checklist: 'Rubric items',
          hypothesis: 'Hypothesis',
          evidenceRef: 'Evidence',
          changes: 'Planned changes',
          body: 'Body',
          toolLabel: 'Tool',
          sourceLabel: 'Source',
          fileLabel: 'File',
          timeLabel: 'Time',
          argsLabel: 'Args',
          truncated: 'Only the most recent records are shown',
          reachedFiles: 'The evidence directory holds many files; only the most recent ones are counted.',
          yes: 'yes',
          no: 'no',
          variantsPassed: 'variants passed',
        },
      };

      function detectLanguage() {
        try {
          var fromDocument = document.documentElement && document.documentElement.getAttribute('lang');
          if (fromDocument) return String(fromDocument).toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en';
        } catch (error) {
          /* fall through to the browser language */
        }
        try {
          var language = String(navigator.language || '').toLowerCase();
          return language.indexOf('zh') === 0 ? 'zh' : 'en';
        } catch (error) {
          return 'zh';
        }
      }

      var LANGUAGE = detectLanguage();
      var DICT = STRINGS[LANGUAGE] || STRINGS.zh;

      function t(key) {
        var value = DICT[key];
        if (typeof value === 'string') return value;
        var fallback = STRINGS.zh[key];
        return typeof fallback === 'string' ? fallback : key;
      }

      /* --------------------------------------------------------------- utils */

      var WINDOWS_PATH = /^[A-Za-z]:[\\/]/;
      var UNC_PATH = /^\\\\[^\\]/;
      var POSIX_PATH = /^\/(?:home|Users|workspace|workspaces|mnt|opt|root|srv|var|tmp|Volumes)\//;

      function looksLikePath(value) {
        if (typeof value !== 'string') return false;
        var text = value.trim();
        if (text.length < 4 || text.length > 380) return false;
        return WINDOWS_PATH.test(text) || UNC_PATH.test(text) || POSIX_PATH.test(text);
      }

      /** Clip with a trailing ellipsis; non-strings become "". */
      function clip(value, max) {
        var text = typeof value === 'string' ? value : '';
        return text.length > max ? text.slice(0, max - 1) + '…' : text;
      }

      /** Percentage from a 0..1 ratio, or a dash. */
      function percent(ratio) {
        if (typeof ratio !== 'number' || !isFinite(ratio)) return '—';
        var value = Math.max(0, Math.min(1, ratio)) * 100;
        return (Math.round(value * 10) / 10) + '%';
      }

      /** A local clock label from an ISO string. */
      function clock(iso) {
        if (typeof iso !== 'string' || !iso) return '';
        var parsed = new Date(iso);
        if (isNaN(parsed.getTime())) return iso;
        try {
          return parsed.toLocaleString(LANGUAGE === 'zh' ? 'zh-CN' : 'en-US', {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
          });
        } catch (error) {
          return parsed.toISOString();
        }
      }

      function basename(value) {
        if (typeof value !== 'string' || !value) return '';
        var parts = value.split(/[\\/]/).filter(Boolean);
        return parts.length ? parts[parts.length - 1] : value;
      }

      /**
       * Derive workspace path hints from values the page already holds.
       *
       * Hints are not authority: the Host validates every candidate on disk and
       * walks up until it finds `.rsi`. Reading them keeps this Client free of
       * Host-only services and of any DOM inspection.
       */
      function collectPathHints(sources) {
        var hints = [];
        var seen = {};
        var visited = typeof WeakSet === 'function' ? new WeakSet() : null;
        var budget = 600;

        function push(value) {
          if (!looksLikePath(value)) return;
          var path = value.trim().replace(/[\\/]+$/, '');
          if (!path || seen[path]) return;
          if (hints.length >= MAX_HINTS) return;
          seen[path] = true;
          hints.push(path);
        }

        function walk(value, depth) {
          if (budget <= 0 || depth > 5 || value === null || value === undefined) return;
          budget -= 1;
          if (typeof value === 'string') {
            push(value);
            return;
          }
          if (typeof value !== 'object') return;
          if (value.nodeType || value.$typeof) return;
          if (visited) {
            if (visited.has(value)) return;
            visited.add(value);
          }
          if (Array.isArray(value)) {
            for (var index = 0; index < value.length && index < 40; index += 1) walk(value[index], depth + 1);
            return;
          }
          var keys;
          try {
            keys = Object.keys(value);
          } catch (error) {
            return;
          }
          for (var keyIndex = 0; keyIndex < keys.length && keyIndex < 60; keyIndex += 1) {
            var key = keys[keyIndex];
            var item;
            try {
              item = value[key];
            } catch (error) {
              continue;
            }
            if (typeof item === 'function') continue;
            walk(item, depth + 1);
          }
        }

        for (var index = 0; index < sources.length; index += 1) walk(sources[index], 0);

        try {
          var href = String(window.location.href || '');
          var queryIndex = href.indexOf('?');
          if (queryIndex >= 0) {
            var query = href.slice(queryIndex + 1);
            var pairs = query.split('&');
            for (var pairIndex = 0; pairIndex < pairs.length && pairIndex < 20; pairIndex += 1) {
              var equals = pairs[pairIndex].indexOf('=');
              if (equals < 0) continue;
              try {
                push(decodeURIComponent(pairs[pairIndex].slice(equals + 1)));
              } catch (error) {
                /* an undecodable value is not a path */
              }
            }
          }
        } catch (error) {
          /* no location: hints stay whatever the services provided */
        }

        return hints;
      }

      /** Snapshot-like values a service exposes without side effects. */
      function serviceSnapshots(service) {
        var out = [];
        if (!service || typeof service !== 'object') return out;
        var readers = ['getSnapshot', 'snapshot', 'getState', 'state', 'current', 'getCurrent', 'list', 'all', 'values'];
        for (var index = 0; index < readers.length; index += 1) {
          var reader = readers[index];
          var member;
          try {
            member = service[reader];
          } catch (error) {
            continue;
          }
          if (typeof member === 'function') {
            try {
              var value = member.call(service);
              if (value !== undefined && value !== null) out.push(value);
            } catch (error) {
              /* a reader that requires arguments is simply skipped */
            }
          } else if (member !== undefined && member !== null) {
            out.push(member);
          }
        }
        return out;
      }

      /** Every registered workspace path, from the Client's `workspaces` service. */
      function allWorkspacePaths(ctx) {
        var out = [];
        var seen = {};
        function push(value) {
          if (typeof value !== 'string') return;
          var path = value.trim().replace(/[\\/]+$/, '');
          if (!path || seen[path]) return;
          seen[path] = true;
          out.push(path);
        }
        try {
          var service = ctx && typeof ctx.get === 'function' ? ctx.get('workspaces') : null;
          var environmentPaths = {};
          try {
            var environmentSource = service && service.environments;
            var environmentSnapshot = environmentSource && typeof environmentSource.getSnapshot === 'function'
              ? environmentSource.getSnapshot()
              : environmentSource;
            var environmentItems = environmentSnapshot && Array.isArray(environmentSnapshot.items)
              ? environmentSnapshot.items
              : Array.isArray(environmentSnapshot) ? environmentSnapshot : [];
            for (var envIndex = 0; envIndex < environmentItems.length; envIndex += 1) {
              var environment = environmentItems[envIndex];
              if (!environment || typeof environment !== 'object') continue;
              var environmentId = environment.environmentId || environment.id;
              var resources = environment.resources;
              var mainResource = Array.isArray(resources) ? resources[0] : null;
              if (environmentId && mainResource && typeof mainResource.path === 'string') {
                environmentPaths[String(environmentId)] = mainResource.path;
              }
            }
          } catch (error) {
            /* DSH 0.3 has no environments store; its workspaces still carry path */
          }
          var source = service && service.list;
          var snapshot = source && typeof source.getSnapshot === 'function' ? source.getSnapshot() : source;
          var items = snapshot && Array.isArray(snapshot.items) ? snapshot.items : Array.isArray(snapshot) ? snapshot : [];
          for (var index = 0; index < items.length; index += 1) {
            var item = items[index];
            if (!item || typeof item !== 'object') continue;
            push(item.path);
            push(item.directory);
            push(item.cwd);
            // DSH 0.4 workspace projections expose defaultEnvironmentId and
            // no path. Resolve its primary directory from the environments
            // snapshot, matching dsh-client-ui-workspace's mainFolder().
            if (item.defaultEnvironmentId && environmentPaths[String(item.defaultEnvironmentId)]) {
              push(environmentPaths[String(item.defaultEnvironmentId)]);
            }
            if (item.environmentId && environmentPaths[String(item.environmentId)]) {
              push(environmentPaths[String(item.environmentId)]);
            }
            if (item.workspace && typeof item.workspace === 'object') {
              push(item.workspace.path);
              var nestedEnvironmentId = item.workspace.defaultEnvironmentId || item.workspace.environmentId;
              if (nestedEnvironmentId && environmentPaths[String(nestedEnvironmentId)]) {
                push(environmentPaths[String(nestedEnvironmentId)]);
              }
            }
          }
        } catch (error) {
          /* the Host still falls back to its own workspace registry */
        }
        return out;
      }

      /** A stable key for the set of registered workspaces. */
      function workspaceListKey(ctx) {
        return allWorkspacePaths(ctx).sort().join('\n');
      }

      /** The selected Session id, from the Workspace selection store or the on-screen Session. */
      function selectedSessionId(ctx) {
        try {
          var ui = ctx && typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : null;
          var selection = ui && ui.selection && typeof ui.selection.getSnapshot === 'function' ? ui.selection.getSnapshot() : null;
          var id = selection && typeof selection.sessionId === 'string' ? selection.sessionId : '';
          if (id) return id;
        } catch (error) {
          /* fall through to the on-screen Session */
        }
        try {
          var sidebarRight = ctx && typeof ctx.get === 'function' ? ctx.get('sidebarRight') : null;
          var mounted = sidebarRight && sidebarRight.mounted && typeof sidebarRight.mounted.getSnapshot === 'function'
            ? sidebarRight.mounted.getSnapshot()
            : undefined;
          if (typeof mounted === 'string') return mounted;
        } catch (error) {
          /* no on-screen Session */
        }
        return '';
      }

      /** The directory one Session works in, using the live projection first. */
      function sessionDirectory(sessions, sessionId) {
        if (!sessions || !sessionId) return '';
        try {
          var binding = typeof sessions.binding === 'function' ? sessions.binding(sessionId) : null;
          var session = binding && binding.session;
          var projections = session && session.projections;
          var face = projections && typeof projections.faceOf === 'function' ? projections.faceOf('workingDirectory') : null;
          var live = face && typeof face.getSnapshot === 'function' ? face.getSnapshot() : null;
          if (typeof live === 'string' && live) return live;
        } catch (error) {
          /* an unmaterialized Session has no live projection */
        }
        try {
          var state = sessions.list && typeof sessions.list.getSnapshot === 'function' ? sessions.list.getSnapshot() : null;
          if (!state) return '';
          var bySession = state.projectionsBySession && state.projectionsBySession[sessionId];
          var projectedCwd = bySession && bySession.values && bySession.values.workingDirectory;
          if (typeof projectedCwd === 'string' && projectedCwd) return projectedCwd;
          var row = state.byId && state.byId[sessionId];
          var rowProjectedCwd = row && row.projectionValues && row.projectionValues.workingDirectory;
          if (typeof rowProjectedCwd === 'string' && rowProjectedCwd) return rowProjectedCwd;
          if (row && typeof row.cwd === 'string' && row.cwd) return row.cwd;
        } catch (error) {
          /* a malformed snapshot degrades to the empty state */
        }
        return '';
      }

      /** Keep the last selected Session and its directory across panel mounts. */
      function refreshActive(ctx) {
        var id = selectedSessionId(ctx);
        if (!id) return;
        var sessions = null;
        try {
          sessions = ctx && typeof ctx.get === 'function' ? ctx.get('sessions') : null;
        } catch (error) {
          sessions = null;
        }
        var cwd = sessionDirectory(sessions, id);
        if (id !== shared.active.sessionId) {
          shared.active.sessionId = id;
          shared.active.cwd = cwd;
        } else if (cwd && cwd !== shared.active.cwd) {
          shared.active.cwd = cwd;
        }
      }

      /** Watch the stores that change when the user switches Session or Workspace. */
      function bindActiveWorkspace(ctx) {
        refreshActive(ctx);
        var stops = [];
        function watch(service, key) {
          try {
            var source = service && service[key];
            if (source && typeof source.subscribe === 'function') {
              stops.push(source.subscribe(function () { refreshActive(ctx); }));
            }
          } catch (error) {
            /* a service without this store is simply not watched */
          }
        }
        try {
          watch(ctx.get('uiWorkspace'), 'selection');
          watch(ctx.get('sidebarRight'), 'mounted');
          watch(ctx.get('sessions'), 'list');
        } catch (error) {
          /* the panel still reads whatever the services expose per render */
        }
        return function () {
          for (var index = 0; index < stops.length; index += 1) {
            try { stops[index](); } catch (error) { /* already disposed */ }
          }
        };
      }

      /** A stable key for the selected Session and its directory. */
      function activeWorkspaceKey() {
        return String(shared.active.sessionId || '') + '|' + String(shared.active.cwd || '');
      }

      /** Ask the Host for one snapshot of the workspace `.rsi` tree. */
      function fetchOverview(hints) {
        var pairs = ['scope=global'];
        if (hints && hints.length) {
          for (var index = 0; index < hints.length; index += 1) pairs.push('cwd=' + encodeURIComponent(hints[index]));
        }
        var search = '?' + pairs.join('&');
        return fetch(API_PATH + search, {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { accept: 'application/json' },
        }).then(function (response) {
          return response.text().then(function (text) {
            var body = null;
            try {
              body = text ? JSON.parse(text) : null;
            } catch (error) {
              body = null;
            }
            if (!response.ok) {
              var message = body && body.message ? body.message : 'HTTP ' + response.status;
              throw new Error(message);
            }
            if (!body || typeof body !== 'object') throw new Error('empty response');
            return body;
          });
        });
      }

      /* ------------------------------------------------------------- styling */

      var muted = 'color-mix(in srgb, currentColor 60%, transparent)';
      var faint = 'color-mix(in srgb, currentColor 38%, transparent)';
      var hairline = '1px solid color-mix(in srgb, currentColor 14%, transparent)';
      var cardBackground = 'color-mix(in srgb, currentColor 4%, transparent)';
      var mono = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace';

      var TONE = {
        passed: { fg: '#128a43', bg: 'color-mix(in srgb, #128a43 16%, transparent)' },
        failed: { fg: '#c2331f', bg: 'color-mix(in srgb, #c2331f 16%, transparent)' },
        pending: { fg: '#a86a00', bg: 'color-mix(in srgb, #a86a00 18%, transparent)' },
        approved: { fg: '#1a6fd4', bg: 'color-mix(in srgb, #1a6fd4 16%, transparent)' },
        applied: { fg: '#128a43', bg: 'color-mix(in srgb, #128a43 16%, transparent)' },
        rejected: { fg: '#c2331f', bg: 'color-mix(in srgb, #c2331f 16%, transparent)' },
        neutral: { fg: 'inherit', bg: 'color-mix(in srgb, currentColor 10%, transparent)' },
      };

      function toneFor(status) {
        if (status === 'passed' || status === 'applied') return TONE.passed;
        if (status === 'failed' || status === 'rejected') return TONE.failed;
        if (status === 'pending') return TONE.pending;
        if (status === 'approved') return TONE.approved;
        return TONE.neutral;
      }

      function statusText(status) {
        if (status === 'passed') return t('statusPassed');
        if (status === 'failed') return t('statusFailed');
        if (status === 'unscored') return t('statusUnscored');
        if (status === 'planned') return t('statusPlanned');
        if (status === 'archived') return t('statusArchived');
        if (status === 'pending') return t('pending');
        if (status === 'approved') return t('approved');
        if (status === 'rejected') return t('rejected');
        if (status === 'applied') return t('applied');
        return t('unknown');
      }

      /* ---------------------------------------------------------- components */

      function Badge(props) {
        var tone = props.tone || TONE.neutral;
        return h(
          'span',
          {
            style: {
              display: 'inline-block',
              padding: '1px 7px',
              borderRadius: 999,
              fontSize: 11,
              lineHeight: '18px',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              color: tone.fg,
              background: tone.bg,
            },
          },
          props.children,
        );
      }

      function StatCard(props) {
        return h(
          'div',
          {
            style: {
              minWidth: 0,
              padding: '10px 12px',
              borderRadius: 10,
              border: hairline,
              background: cardBackground,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            },
          },
          h('div', { style: { fontSize: 11.5, color: muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, props.label),
          h(
            'div',
            { style: { fontSize: 19, fontWeight: 600, letterSpacing: '-0.01em', display: 'flex', alignItems: 'baseline', gap: 6 } },
            h('span', null, props.value),
            props.tone ? h(Badge, { tone: props.tone }, props.badge) : null,
          ),
          props.detail ? h('div', { style: { fontSize: 11.5, color: faint, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, props.detail) : null,
        );
      }

      function Pre(props) {
        return h(
          'pre',
          {
            style: {
              margin: 0,
              padding: '10px 12px',
              borderRadius: 8,
              border: hairline,
              background: cardBackground,
              fontFamily: mono,
              fontSize: 11.5,
              lineHeight: 1.55,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              overflow: 'auto',
              maxHeight: props.maxHeight || 300,
            },
          },
          props.children,
        );
      }

      function Field(props) {
        return h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '92px 1fr', gap: 8, alignItems: 'start', fontSize: 12 } },
          h('span', { style: { color: muted } }, props.label),
          h('span', { style: { minWidth: 0, wordBreak: 'break-word' } }, props.children),
        );
      }

      function DetailPlaceholder() {
        return h('div', { style: { padding: '18px 4px', color: faint, fontSize: 12 } }, t('detailPlaceholder'));
      }

      function EmptyState(props) {
        return h(
          'div',
          { style: { padding: '28px 20px', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center', textAlign: 'center' } },
          h('div', { style: { fontSize: 14, fontWeight: 600 } }, props.title),
          h('div', { style: { fontSize: 12, color: muted, maxWidth: 460, lineHeight: 1.6 } }, props.detail),
          props.tried && props.tried.length
            ? h(
                'div',
                { style: { marginTop: 6, textAlign: 'left', width: '100%', maxWidth: 460 } },
                h('div', { style: { fontSize: 11, color: faint, marginBottom: 4 } }, t('triedPaths')),
                h(
                  Pre,
                  { maxHeight: 140 },
                  props.tried.map(function (item, index) {
                    return h('div', { key: index }, item);
                  }),
                ),
              )
            : null,
        );
      }

      /* -------------------------------------------------------------- panels */

      function RunDetail(props) {
        var run = props.run;
        var statusTone = toneFor(run.status);
        var lines = [
          h(Field, { key: 'id', label: 'runId' }, h('span', { style: { fontFamily: mono } }, run.runId)),
          h(
            Field,
            { key: 'status', label: 'status' },
            h(Badge, { tone: statusTone }, statusText(run.status)),
            run.archived ? h('span', { style: { marginLeft: 6, color: faint, fontSize: 11 } }, t('statusArchived')) : null,
          ),
          h(Field, { key: 'variants', label: t('variants') }, String(run.variantCount || 0) + ' · ' + String(run.passedCount || 0) + ' ' + t('variantsPassed')),
          h(Field, { key: 'repeats', label: t('repeats') }, run.repeats === null || run.repeats === undefined ? '—' : String(run.repeats)),
          h(Field, { key: 'passRate', label: t('passRate') }, percent(run.passRate)),
          h(
            Field,
            { key: 'score', label: t('score') },
            run.score === null || run.score === undefined
              ? '—'
              : String(run.score) + (run.maxTotal === null || run.maxTotal === undefined ? '' : ' / ' + run.maxTotal),
          ),
          h(Field, { key: 'rubric', label: t('rubric') }, run.rubricHashVerified ? t('rubricOk') : t('rubricUnverified')),
          run.createdAt ? h(Field, { key: 'created', label: t('created') }, clock(run.createdAt)) : null,
          run.updatedAt ? h(Field, { key: 'updated', label: t('updated') }, clock(run.updatedAt)) : null,
          run.parent ? h(Field, { key: 'parent', label: t('parent') }, h('span', { style: { fontFamily: mono } }, run.parent)) : null,
          run.workspace ? h(Field, { key: 'ws', label: t('workspace') }, h('span', { style: { fontFamily: mono, fontSize: 11.5 } }, run.workspace)) : null,
          run.diagnostics && run.diagnostics.length
            ? h(
                Field,
                { key: 'diag', label: 'diagnostics' },
                run.diagnostics.map(function (item, index) {
                  return h('div', { key: index, style: { color: TONE.pending.fg, fontSize: 11.5 } }, item);
                }),
              )
            : null,
        ];

        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
          h('div', { style: { fontSize: 14, fontWeight: 600 } }, run.runId),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } }, lines),
          run.variants && run.variants.length
            ? h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                run.variants.map(function (variant, index) {
                  var tone = variant.passed === true ? TONE.passed : variant.passed === false ? TONE.failed : TONE.neutral;
                  return h(
                    'div',
                    {
                      key: index,
                      style: { border: hairline, borderRadius: 8, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 4 },
                    },
                    h(
                      'div',
                      { style: { display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' } },
                      h('span', { style: { fontWeight: 500, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, variant.label),
                      h(
                        'span',
                        { style: { display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 } },
                        h(Badge, { tone: tone }, percent(variant.passRate)),
                        h(
                          'span',
                          { style: { fontSize: 11, color: faint } },
                          (variant.score === null || variant.score === undefined
                            ? '—'
                            : String(variant.score) + (variant.max === null || variant.max === undefined ? '' : '/' + variant.max)) +
                            ' · ' +
                            (variant.executed === null || variant.executed === undefined ? '—' : String(variant.executed)) +
                            '/' +
                            (variant.repeats === null || variant.repeats === undefined ? '—' : String(variant.repeats)),
                        ),
                      ),
                    ),
                    variant.rows && variant.rows.length
                      ? h(
                          'div',
                          { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
                          variant.rows.map(function (row, rowIndex) {
                            var ok = row.ok === true;
                            var failed = row.ok === false;
                            return h(
                              'div',
                              { key: rowIndex, style: { display: 'flex', gap: 6, fontSize: 11.5, color: failed ? TONE.failed.fg : undefined } },
                              h('span', { style: { width: 10, flexShrink: 0, color: ok ? TONE.passed.fg : failed ? TONE.failed.fg : faint } }, ok ? '✓' : failed ? '✗' : '·'),
                              h('span', { style: { minWidth: 0, wordBreak: 'break-word' } }, row.label),
                              row.detail ? h('span', { style: { color: faint, flexShrink: 0 } }, clip(row.detail, 60)) : null,
                            );
                          }),
                        )
                      : null,
                  );
                }),
              )
            : null,
          run.reportMd
            ? h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                h('div', { style: { fontSize: 12, color: muted } }, t('reportTitle')),
                h(Pre, null, run.reportMd),
              )
            : null,
        );
      }

      function ProposalDetail(props) {
        var proposal = props.proposal;
        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
          h('div', { style: { fontSize: 14, fontWeight: 600 } }, proposal.title || proposal.id),
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
            h(Field, { label: 'id' }, h('span', { style: { fontFamily: mono } }, proposal.id)),
            h(Field, { label: 'status' }, h(Badge, { tone: toneFor(proposal.status) }, statusText(proposal.status))),
            proposal.createdAt ? h(Field, { label: t('created') }, clock(proposal.createdAt)) : null,
            proposal.hypothesis ? h(Field, { label: t('hypothesis') }, proposal.hypothesis) : null,
            proposal.evidence ? h(Field, { label: t('evidenceRef') }, proposal.evidence) : null,
            proposal.changes && proposal.changes.length
              ? h(
                  Field,
                  { label: t('changes') },
                  proposal.changes.map(function (change, index) {
                    return h(
                      'div',
                      { key: index, style: { marginBottom: 3 } },
                      h('span', { style: { fontFamily: mono, fontSize: 11.5 } }, change.file || '—'),
                      h('span', { style: { color: muted } }, change.description ? ' — ' + change.description : ''),
                    );
                  }),
                )
              : null,
          ),
          proposal.body ? h(Pre, { maxHeight: 420 }, proposal.body) : null,
        );
      }

      function EvidenceDetail(props) {
        var record = props.record;
        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
          h('div', { style: { fontSize: 14, fontWeight: 600 } }, record.tool || record.source || t('tabEvidence')),
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
            record.ts ? h(Field, { label: t('timeLabel') }, clock(record.ts) + ' · ' + record.ts) : null,
            record.source ? h(Field, { label: t('sourceLabel') }, record.source) : null,
            record.tool ? h(Field, { label: t('toolLabel') }, record.tool) : null,
            record.file ? h(Field, { label: t('fileLabel') }, h('span', { style: { fontFamily: mono, fontSize: 11.5 } }, record.file)) : null,
            record.args ? h(Field, { label: t('argsLabel') }, h('span', { style: { fontFamily: mono, fontSize: 11.5 } }, record.args)) : null,
          ),
          record.error ? h(Pre, { maxHeight: 420 }, record.error) : null,
        );
      }

      function LessonDetail(props) {
        var lesson = props.lesson;
        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
          h('div', { style: { fontSize: 14, fontWeight: 600, wordBreak: 'break-word' } }, lesson.title),
          lesson.body ? h(Pre, { maxHeight: 460 }, lesson.body) : null,
        );
      }

      function LedgerLessonDetail(props) {
        var lesson = props.lesson;
        var sources = Array.isArray(lesson.sources) ? lesson.sources : [];
        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
          h('div', { style: { fontSize: 14, fontWeight: 600, wordBreak: 'break-word' } }, lesson.title),
          lesson.body ? h(Pre, { maxHeight: 460 }, lesson.body) : null,
          sources.length
            ? h(Field, { key: 'sources', label: t('sourceLabel') }, h(Pre, { maxHeight: 150 }, sources.join('\n')))
            : null,
          lesson.lastSeenAt ? h(Field, { key: 'updated', label: t('updated') }, clock(lesson.lastSeenAt)) : null,
        );
      }

      function LedgerProposalDetail(props) {
        var proposal = props.proposal;
        var sources = Array.isArray(proposal.sources) ? proposal.sources : [];
        var body = proposal.body || proposal.hypothesis || proposal.summary || '';
        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
          h('div', { style: { fontSize: 14, fontWeight: 600, wordBreak: 'break-word' } }, proposal.title || proposal.id),
          h(
            'div',
            { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h(Badge, { tone: toneFor(proposal.status) }, statusText(proposal.status)),
            proposal.id ? h('span', { style: { fontSize: 11, color: faint, fontFamily: mono } }, proposal.id) : null,
          ),
          body ? h(Pre, { maxHeight: 420 }, body) : null,
          sources.length
            ? h(Field, { key: 'sources', label: t('sourceLabel') }, h(Pre, { maxHeight: 150 }, sources.join('\n')))
            : null,
          proposal.lastSeenAt || proposal.createdAt
            ? h(Field, { key: 'updated', label: t('updated') }, clock(proposal.lastSeenAt || proposal.createdAt))
            : null,
        );
      }

      /* -------------------------------------------------------------- shell */

      function RsiOverview(props) {
        var context = shared.ctx;
        var [state, setState] = useState({ phase: 'loading', data: null, error: null, at: null });
        var [tab, setTab] = useState('runs');
        var [selection, setSelection] = useState(null);
        var [workspaceFilter, setWorkspaceFilter] = useState('');
        var [syncState, setSyncState] = useState({ phase: 'idle', error: null, note: null });
        var hintsRef = useRef(null);
        var propsRef = useRef(props);
        propsRef.current = props;
        var mountedRef = useRef(true);
        var requestRef = useRef(0);

        function hints() {
          if (hintsRef.current) return hintsRef.current;
          /* The registered workspace list is the primary source: this panel is
           * global, so every workspace with `.rsi` must be scanned, not only the
           * conversation currently on screen. Scanned UI strings are fallbacks
           * for the first paint before the workspace list is available. */
          var ordered = [];
          var known = {};
          function add(value) {
            if (typeof value !== 'string') return;
            var path = value.trim().replace(/[\\/]+$/, '');
            if (!path || known[path] || ordered.length >= MAX_HINTS) return;
            known[path] = true;
            ordered.push(path);
          }
          var workspacePaths = allWorkspacePaths(context);
          for (var workspaceIndex = 0; workspaceIndex < workspacePaths.length; workspaceIndex += 1) add(workspacePaths[workspaceIndex]);

          var sources = [propsRef.current, shared.boot];
          var names = ['workspaces', 'uiWorkspace', 'layout', 'sessions'];
          for (var index = 0; index < names.length; index += 1) {
            var service = null;
            try {
              service = context && typeof context.get === 'function' ? context.get(names[index]) : null;
            } catch (error) {
              service = null;
            }
            if (!service) continue;
            var snapshots = serviceSnapshots(service);
            for (var snapshotIndex = 0; snapshotIndex < snapshots.length; snapshotIndex += 1) sources.push(snapshots[snapshotIndex]);
          }
          var collected = [];
          try {
            collected = collectPathHints(sources);
          } catch (error) {
            collected = [];
          }
          for (var collectedIndex = 0; collectedIndex < collected.length; collectedIndex += 1) add(collected[collectedIndex]);
          hintsRef.current = ordered;
          return ordered;
        }

        function load(force) {
          requestRef.current += 1;
          var token = requestRef.current;
          setState(function (previous) {
            return { phase: previous.data ? 'refreshing' : 'loading', data: previous.data, error: null, at: previous.at };
          });
          if (force) hintsRef.current = null;
          fetchOverview(hints()).then(
            function (data) {
              if (!mountedRef.current || token !== requestRef.current) return;
              setState({ phase: 'ready', data: data, error: null, at: Date.now() });
            },
            function (error) {
              if (!mountedRef.current || token !== requestRef.current) return;
              setState(function (previous) {
                return { phase: 'error', data: previous.data, error: error && error.message ? error.message : String(error), at: previous.at };
              });
            },
          );
        }

        function syncLedger() {
          if (syncState.phase === 'syncing') return;
          setSyncState({ phase: 'syncing', error: null, note: null });
          var paths = [];
          try {
            paths = allWorkspacePaths(context);
          } catch (error) {
            paths = [];
          }
          fetch(SYNC_PATH, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ workspaces: paths }),
          }).then(function (response) {
            return response.text().then(function (text) {
              var body = null;
              try {
                body = text ? JSON.parse(text) : null;
              } catch (error) {
                body = null;
              }
              if (!response.ok) {
                throw new Error(body && (body.message || body.error) ? body.message || body.error : 'HTTP ' + response.status);
              }
              if (!body || body.ok !== true) {
                throw new Error(body && body.error ? body.error : t('syncFailed'));
              }
              return body;
            });
          }).then(function (result) {
            if (!mountedRef.current) return;
            var added = String(result.addedLessons || 0) + ' ' + t('ledgerLesson') + ' · ' + String(result.addedProposals || 0) + ' ' + t('ledgerProposal');
            setSyncState({
              phase: 'done',
              error: null,
              note: t('syncAdded') + ' · +' + added,
            });
            load(true);
          }).catch(function (error) {
            if (!mountedRef.current) return;
            setSyncState({ phase: 'error', error: error && error.message ? error.message : String(error), note: null });
          });
        }

        useEffect(function () {
          mountedRef.current = true;
          load(false);
          var lastKey = workspaceListKey(context);
          var pending = null;
          function check() {
            var key = workspaceListKey(context);
            if (key === lastKey) return;
            lastKey = key;
            hintsRef.current = null;
            load(true);
          }
          function schedule() {
            if (pending) clearTimeout(pending);
            pending = setTimeout(function () {
              pending = null;
              check();
            }, 90);
          }
          var stops = [];
          function watch(service, key) {
            try {
              var source = service && service[key];
              if (source && typeof source.subscribe === 'function') {
                stops.push(source.subscribe(schedule));
              }
            } catch (error) {
              /* a service without this store is simply not watched */
            }
          }
          try {
            watch(context && typeof context.get === 'function' ? context.get('workspaces') : null, 'list');
          } catch (error) {
            /* the interval below still notices a changed workspace list */
          }
          var interval = setInterval(check, 5000);
          return function () {
            mountedRef.current = false;
            clearInterval(interval);
            if (pending) clearTimeout(pending);
            for (var index = 0; index < stops.length; index += 1) {
              try { stops[index](); } catch (error) { /* already disposed */ }
            }
          };
        }, []);

        var data = state.data;
        var summary = data && data.summary ? data.summary : null;
        var busy = state.phase === 'loading' || state.phase === 'refreshing';
        var isGlobal = !!(data && data.scope === 'global');
        var workspaceOptions = useMemo(
          function () {
            var list = data && Array.isArray(data.workspaces) ? data.workspaces : [];
            return list.map(function (item) {
              return {
                value: item.workspace,
                label: item.name || item.workspace,
                count: item.summary && item.summary.runs ? item.summary.runs.total : 0,
              };
            });
          },
          [data],
        );

        var tabs = useMemo(
          function () {
            if (!data || !data.exists) return [];
            var proposals = data.proposals || { items: [] };
            var evidence = data.evidence || { items: [] };
            var lessons = data.lessons || { items: [] };
            var ledger = data.ledger || { lessons: [], proposals: [] };
            return [
              { key: 'runs', label: t('tabRuns'), count: (data.runs || []).length },
              { key: 'proposals', label: t('tabProposals'), count: proposals.total ?? (proposals.items || []).length },
              { key: 'evidence', label: t('tabEvidence'), count: evidence.count ?? (evidence.items || []).length },
              { key: 'lessons', label: t('tabLessons'), count: lessons.count ?? (lessons.items || []).length },
              {
                key: 'ledger',
                label: t('tabLedger'),
                count: (ledger.lessons || []).length + (ledger.proposals || []).length,
              },
            ];
          },
          [data],
        );

        var rows = useMemo(
          function () {
            if (!data || !data.exists) return [];
            var match = function (item) {
              return !workspaceFilter || item.workspace === workspaceFilter;
            };
            var prefix = function (item, value) {
              var name = item.workspaceName ? item.workspaceName + ' · ' : '';
              return name + value;
            };
            if (tab === 'runs') {
              return (data.runs || []).filter(match).map(function (run) {
                return {
                  key: 'run:' + run.workspace + ':' + run.runId,
                  title: run.runId,
                  badge: statusText(run.status),
                  tone: toneFor(run.status),
                  meta: prefix(
                    run,
                    percent(run.passRate) +
                      ' · ' +
                      String(run.variantCount || 0) +
                      ' ' +
                      t('variants') +
                      (run.repeats ? ' · r' + run.repeats : ''),
                  ),
                  time: clock(run.updatedAt),
                  payload: { kind: 'run', run: run },
                };
              });
            }
            if (tab === 'proposals') {
              return ((data.proposals || {}).items || []).filter(match).map(function (proposal) {
                return {
                  key: 'proposal:' + proposal.workspace + ':' + proposal.id,
                  title: proposal.title || proposal.id,
                  badge: statusText(proposal.status),
                  tone: toneFor(proposal.status),
                  meta: prefix(proposal, proposal.id),
                  time: clock(proposal.createdAt),
                  payload: { kind: 'proposal', proposal: proposal },
                };
              });
            }
            if (tab === 'evidence') {
              return ((data.evidence || {}).items || []).filter(match).map(function (record, index) {
                return {
                  key: 'evidence:' + record.workspace + ':' + index + ':' + (record.ts || ''),
                  title: (record.tool || record.source || t('tabEvidence')) + ' · ' + clip(record.error, 80),
                  badge: record.source || null,
                  tone: TONE.failed,
                  meta: prefix(record, record.file),
                  time: clock(record.ts),
                  payload: { kind: 'evidence', record: record },
                };
              });
            }
            if (tab === 'ledger') {
              var ledger = data.ledger || { lessons: [], proposals: [] };
              var entries = [];
              (ledger.lessons || []).forEach(function (item, index) {
                entries.push({
                  key: 'ledger:lesson:' + (item.key || index),
                  title: item.title || t('ledgerLesson'),
                  badge: t('ledgerLesson'),
                  tone: TONE.neutral,
                  meta: (item.sources || []).length + ' ' + t('ledgerSources'),
                  time: item.lastSeenAt ? clock(item.lastSeenAt) : '',
                  payload: { kind: 'ledgerLesson', lesson: item },
                });
              });
              (ledger.proposals || []).forEach(function (item, index) {
                entries.push({
                  key: 'ledger:proposal:' + (item.key || item.id || index),
                  title: item.title || item.id || t('ledgerProposal'),
                  badge: statusText(item.status),
                  tone: toneFor(item.status),
                  meta: (item.sources || []).length + ' ' + t('ledgerSources'),
                  time: item.lastSeenAt || item.createdAt ? clock(item.lastSeenAt || item.createdAt) : '',
                  payload: { kind: 'ledgerProposal', proposal: item },
                });
              });
              return entries;
            }
            return ((data.lessons || {}).items || []).filter(match).map(function (lesson, index) {
              return {
                key: 'lesson:' + lesson.workspace + ':' + index + ':' + lesson.title,
                title: lesson.title,
                badge: null,
                tone: TONE.neutral,
                meta: lesson.workspaceName || '',
                time: '',
                payload: { kind: 'lesson', lesson: lesson },
              };
            });
          },
          [data, tab, workspaceFilter],
        );

        var selected = useMemo(
          function () {
            if (!selection) return null;
            for (var index = 0; index < rows.length; index += 1) {
              if (rows[index].key === selection) return rows[index].payload;
            }
            return null;
          },
          [rows, selection],
        );

        useEffect(
          function () {
            if (!selection) return;
            var found = false;
            for (var index = 0; index < rows.length; index += 1) {
              if (rows[index].key === selection) {
                found = true;
                break;
              }
            }
            if (!found) setSelection(null);
          },
          [rows, selection],
        );

        function renderDetail() {
          if (!selected) return h(DetailPlaceholder);
          if (selected.kind === 'run') return h(RunDetail, { run: selected.run });
          if (selected.kind === 'proposal') return h(ProposalDetail, { proposal: selected.proposal });
          if (selected.kind === 'evidence') return h(EvidenceDetail, { record: selected.record });
          if (selected.kind === 'lesson') return h(LessonDetail, { lesson: selected.lesson });
          if (selected.kind === 'ledgerLesson') return h(LedgerLessonDetail, { lesson: selected.lesson });
          if (selected.kind === 'ledgerProposal') return h(LedgerProposalDetail, { proposal: selected.proposal });
          return h(DetailPlaceholder);
        }

        function renderBody() {
          if (state.phase === 'loading') {
            return h('div', { style: { padding: '26px 4px', color: muted, fontSize: 12 } }, t('refreshing'));
          }
          if (state.phase === 'error') {
            return h(
              'div',
              { style: { padding: '24px 4px', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' } },
              h('div', { style: { fontSize: 13, fontWeight: 600, color: TONE.failed.fg } }, t('loadFailed')),
              h('div', { style: { fontSize: 12, color: muted, wordBreak: 'break-word' } }, state.error),
              h(
                'button',
                {
                  type: 'button',
                  onClick: function () {
                    load(true);
                  },
                  style: {
                    padding: '5px 12px',
                    borderRadius: 7,
                    border: hairline,
                    background: cardBackground,
                    color: 'inherit',
                    fontSize: 12,
                    cursor: 'pointer',
                  },
                },
                t('retry'),
              ),
            );
          }
          if (!data) return h(DetailPlaceholder);
          if (!data.exists) {
            var globalEmpty = data.reason === 'no-global-workspace';
            var noWorkspace = data.reason === 'no-workspace';
            var tried = data.resolution && data.resolution.tried ? data.resolution.tried : [];
            return h(EmptyState, {
              title: globalEmpty ? t('emptyGlobalTitle') : noWorkspace ? t('emptyNoWorkspace') : t('emptyTitle'),
              detail: globalEmpty ? t('emptyGlobalDetail') : noWorkspace ? t('emptyNoWorkspaceDetail') : t('emptyDetail'),
              tried: tried,
            });
          }
          /* The tab bar must stay reachable even when the active tab has no
           * rows, so an empty tab renders a note inside the list column. */
          var listNote = null;
          if (!rows.length) {
            listNote = t('listEmptyRuns');
            if (tab === 'proposals') listNote = t('listEmptyProposals');
            else if (tab === 'evidence') listNote = t('listEmptyEvidence');
            else if (tab === 'lessons') listNote = t('listEmptyLessons');
            else if (tab === 'ledger') listNote = t('ledgerEmpty');
            listNote = t('listEmpty') + ' · ' + listNote;
          }
          return h(
            'div',
            { style: { flex: 1, minHeight: 0, display: 'flex', gap: 12 } },
            h(
              'div',
              { style: { flex: '0 0 clamp(260px, 27%, 400px)', minWidth: 230, display: 'flex', flexDirection: 'column', minHeight: 0 } },
              h(
                'div',
                { style: { display: 'flex', gap: 4, marginBottom: 8, flexWrap: 'wrap' } },
                tabs.map(function (item) {
                  var active = item.key === tab;
                  return h(
                    'button',
                    {
                      key: item.key,
                      type: 'button',
                      onClick: function () {
                        setTab(item.key);
                        setSelection(null);
                      },
                      style: {
                        padding: '3px 9px',
                        fontSize: 11.5,
                        borderRadius: 7,
                        border: active ? '1px solid color-mix(in srgb, currentColor 26%, transparent)' : '1px solid transparent',
                        background: active ? cardBackground : 'transparent',
                        color: active ? 'inherit' : muted,
                        cursor: 'pointer',
                        fontWeight: active ? 600 : 400,
                      },
                    },
                    item.label,
                    item.count ? h('span', { style: { marginLeft: 5, color: faint } }, String(item.count)) : null,
                  );
                }),
              ),
              h(
                'div',
                { style: { flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 4, paddingRight: 4 } },
                listNote
                  ? h('div', { style: { padding: '16px 4px', fontSize: 12, color: muted, lineHeight: 1.65 } }, listNote)
                  : null,
                rows.map(function (row) {
                  var active = row.key === selection;
                  return h(
                    'button',
                    {
                      key: row.key,
                      type: 'button',
                      onClick: function () {
                        setSelection(row.key);
                      },
                      style: {
                        textAlign: 'left',
                        padding: '7px 9px',
                        borderRadius: 8,
                        border: active ? '1px solid color-mix(in srgb, currentColor 24%, transparent)' : hairline,
                        background: active ? 'color-mix(in srgb, currentColor 9%, transparent)' : 'transparent',
                        color: 'inherit',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 3,
                        font: 'inherit',
                      },
                    },
                    h(
                      'div',
                      { style: { display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'space-between' } },
                      h('span', { style: { fontSize: 12, fontWeight: 500, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, row.title),
                      row.badge ? h(Badge, { tone: row.tone }, row.badge) : null,
                    ),
                    row.meta || row.time
                      ? h(
                          'div',
                          { style: { display: 'flex', gap: 8, fontSize: 11, color: faint, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } },
                          row.meta ? h('span', null, row.meta) : null,
                          row.time ? h('span', { style: { marginLeft: 'auto' } }, row.time) : null,
                        )
                      : null,
                  );
                }),
              ),
            ),
            h(
              'div',
              {
                style: {
                  flex: 1,
                  minWidth: 0,
                  minHeight: 0,
                  overflow: 'auto',
                  borderLeft: hairline,
                  paddingLeft: 14,
                  paddingRight: 4,
                },
              },
              renderDetail(),
            ),
          );
        }

        var summaryCards = [];
        if (summary) {
          var last = summary.lastCollect;
          summaryCards.push({
            key: 'runs',
            label: t('statRuns'),
            value: String(summary.runs.total),
            detail: t('runsActive') + ' ' + summary.runs.active + ' · ' + t('runsArchived') + ' ' + summary.runs.archived,
            tone: null,
            badge: null,
          });
          summaryCards.push({
            key: 'pass',
            label: t('statPassRate'),
            value: last ? percent(last.passRate) : '—',
            detail: last
              ? last.runId + ' · ' + last.passedCount + '/' + last.variantCount + ' ' + t('variantsPassed')
              : t('noCollect'),
            tone: last ? toneFor(last.status) : null,
            badge: last ? statusText(last.status) : null,
          });
          summaryCards.push({
            key: 'proposals',
            label: t('statProposals'),
            value: String(summary.proposals.pending),
            detail: summary.proposals.libraryExists
              ? t('approved') + ' ' + summary.proposals.approved + ' · ' + t('applied') + ' ' + summary.proposals.applied
              : t('libraryMissing'),
            tone: summary.proposals.pending > 0 ? TONE.pending : null,
            badge: summary.proposals.pending > 0 ? t('pending') : null,
          });
          summaryCards.push({
            key: 'evidence',
            label: t('statEvidence'),
            value: String(summary.evidence.count),
            detail: summary.evidence.files + ' ' + t('evidenceFiles'),
            tone: null,
            badge: null,
          });
          summaryCards.push({
            key: 'lessons',
            label: t('statLessons'),
            value: String(summary.lessons.count),
            detail: t('lessonBlocks'),
            tone: null,
            badge: null,
          });
        }

        return h(
          'div',
          { style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', gap: 12, padding: '16px 20px 18px', boxSizing: 'border-box' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'flex-start', gap: 12 } },
            h(
              'div',
              { style: { minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 } },
              h('div', { style: { fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em' } }, t('title')),
              h(
                'div',
                { style: { fontSize: 11.5, color: muted, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                h('span', null, isGlobal ? t('allWorkspaces') : t('workspace')),
                h(
                  'span',
                  {
                    style: { fontFamily: mono, fontSize: 11, color: 'inherit', maxWidth: 520, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                    title: isGlobal
                      ? workspaceOptions.map(function (item) { return item.value; }).join('\n')
                      : data && data.workspace
                        ? data.workspace
                        : '',
                  },
                  isGlobal
                    ? workspaceOptions.length + ' ' + t('workspaceUnit')
                    : data && data.workspace
                      ? data.workspace
                      : '—',
                ),
                state.at ? h('span', { style: { color: faint } }, '· ' + clock(new Date(state.at).toISOString())) : null,
              ),
            ),
            isGlobal && workspaceOptions.length && tab !== 'ledger'
              ? h(
                  'select',
                  {
                    value: workspaceFilter,
                    title: t('filterWorkspace'),
                    onChange: function (event) {
                      setWorkspaceFilter(event.target.value);
                      setSelection(null);
                    },
                    style: {
                      marginLeft: 'auto',
                      maxWidth: 220,
                      padding: '4px 8px',
                      borderRadius: 7,
                      border: hairline,
                      background: cardBackground,
                      color: 'inherit',
                      fontSize: 12,
                    },
                  },
                  h('option', { value: '' }, t('allWorkspaces')),
                  workspaceOptions.map(function (option) {
                    return h('option', { key: option.value, value: option.value }, option.label + ' (' + option.count + ')');
                  }),
                )
              : null,
            tab === 'ledger'
              ? h(
                  'button',
                  {
                    type: 'button',
                    disabled: syncState.phase === 'syncing',
                    onClick: syncLedger,
                    style: {
                      marginLeft: 'auto',
                      flexShrink: 0,
                      padding: '5px 12px',
                      borderRadius: 7,
                      border: hairline,
                      background: cardBackground,
                      color: 'inherit',
                      fontSize: 12,
                      cursor: syncState.phase === 'syncing' ? 'default' : 'pointer',
                      opacity: syncState.phase === 'syncing' ? 0.55 : 1,
                    },
                  },
                  syncState.phase === 'syncing' ? t('syncing') : t('syncLedger'),
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                disabled: busy,
                onClick: function () {
                  load(true);
                },
                style: {
                  marginLeft: tab === 'ledger' ? 8 : isGlobal && workspaceOptions.length ? 8 : 'auto',
                  flexShrink: 0,
                  padding: '5px 12px',
                  borderRadius: 7,
                  border: hairline,
                  background: cardBackground,
                  color: 'inherit',
                  fontSize: 12,
                  cursor: busy ? 'default' : 'pointer',
                  opacity: busy ? 0.55 : 1,
                },
              },
              busy ? t('refreshing') : t('refresh'),
            ),
          ),
          tab === 'ledger' && data && data.ledger
            ? h(
                'div',
                { style: { fontSize: 11, color: faint, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' } },
                h('span', null, t('ledgerUpdated') + ' ' + (data.ledger.updatedAt ? clock(data.ledger.updatedAt) : t('ledgerNever'))),
                h(
                  'span',
                  null,
                  String(data.ledger.summary.lessons) +
                    ' ' +
                    t('ledgerLesson') +
                    ' · ' +
                    String(data.ledger.summary.proposals) +
                    ' ' +
                    t('ledgerProposal') +
                    ' · ' +
                    String(data.ledger.summary.workspaces) +
                    ' ' +
                    t('workspaceUnit'),
                ),
                h('span', null, t('ledgerHint')),
                syncState.note ? h('span', { style: { color: TONE.passed.fg } }, syncState.note) : null,
                syncState.error ? h('span', { style: { color: TONE.failed.fg } }, t('syncFailed') + ': ' + syncState.error) : null,
                data.ledger.path
                  ? h(
                      'span',
                      {
                        style: { marginLeft: 'auto', fontFamily: mono, maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                        title: data.ledger.path,
                      },
                      data.ledger.path,
                    )
                  : null,
              )
            : null,
          summaryCards.length
            ? h(
                'div',
                { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 } },
                summaryCards.map(function (card) {
                  return h(StatCard, {
                    key: card.key,
                    label: card.label,
                    value: card.value,
                    detail: card.detail,
                    tone: card.tone,
                    badge: card.badge,
                  });
                }),
              )
            : null,
          h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } }, renderBody()),
        );
      }

      /** A render error must not blank the slot: show the message instead. */
      function GuardedPanel(props) {
        var [failure, setFailure] = useState(null);
        if (failure) {
          return h(
            'div',
            { style: { padding: 20, fontSize: 12, color: TONE.failed.fg, wordBreak: 'break-word' } },
            t('loadFailed') + ': ' + failure,
          );
        }
        try {
          return h(RsiOverview, props);
        } catch (error) {
          setFailure(error && error.message ? error.message : String(error));
          return null;
        }
      }

      return {
        components: { RsiOverview: GuardedPanel },
        bindContext: function bindContext(ctx) {
          if (!ctx) return;
          shared.ctx = ctx;
          shared.boot = typeof window !== 'undefined' ? window.__DSH_BOOT__ : null;
        },
      };
    }
    const rsiOverviewClient = createRsiOverviewClient(require)
    const RsiOverviewPanel = rsiOverviewClient.components.RsiOverview

    return {
      inject: ['slots'],
    components: { RsiOpenViking, RsiOverviewPanel, RsiAutoLessons },
      apply(ctx) {
        rsiOverviewClient.bindContext(ctx)
        // 注册顺序：先 main，再 sidebar，保证点击菜单时目标主页面已经存在。
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: 'rsi' }, RsiMain)
        )
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register({ name: 'sidebar.panellist', id: 'rsi', order: 2, label: 'RSI 改进' }, RsiMenuIcon)
        )
        ctx.slots.inject('conversation.session.panel.section', () =>
          ctx.slots.register({ name: 'conversation.session.panel.section', id: 'rsi-review', order: 50, label: 'RSI 改进' }, RsiSection)
        )
      },
    }
  },
})
