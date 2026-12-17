import { racks, packs, gates, robotName, packName, xOf, yOf } from './floor.js';
import { policies, formatTime as clock, horizon, scenarios, incidentText, csvHeader } from './manifest.js';
import { modes, summary, orderState, states } from './engine.js';
import { pct, signed, actionText, deltas, heat } from './postmortem.js';
import { color, floorMap } from './map.js';
export const escape = (x) =>
  String(x ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
export const total = (n) => Number(n).toLocaleString('en-US');
const icons = {
  play: 'M6 4L19 12 6 20Z',
  pause: 'M8 4v16m8-16v16',
  prev: 'M5 4v16M19 5L9 12l10 7Z',
  next: 'M19 4v16M5 5l10 7-10 7Z',
  add: 'M4 12h16M12 4v16',
  fork: 'M6 20V5M6 16Q18 16 18 6M15 8l3-3 3 3M3 8l3-3 3 3',
  config: 'M3 7h5m5 0h8M3 17h11m5 0h2M8 4h5v6H8zM14 14h5v6h-5z',
  file: 'M12 4v12M7 11l5 5 5-5M4 15v5h16v-5',
  close: 'M5 5l14 14M19 5L5 19',
  check: 'M4 12l5 5L20 6',
  stack: 'M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4',
  arrow: 'M4 12h15M14 7l5 5-5 5',
  help: 'M12 3a9 9 0 1 0 .1 0M9 9q0-5 5-3t-1 6l-1 2m0 3v.1',
  alert: 'M12 3L2 20h20zM12 9v5m0 3v.1',
  map: 'M2 6l6-3 8 3 6-3v15l-6 3-8-3-6 3zM8 3v15M16 6v15',
  scan: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5M3 12h18',
};
export const icon = (id, w = 16) =>
  `<svg aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${icons[id]}"/></svg>`;
export const btn = (action, text, value = '', css = '', other = '') =>
  `<button type="button" data-action="${action}" data-value="${escape(value)}" class="${css}" ${other}>${text}</button>`;
const toggle = (key, options, target, css = '') =>
  `<div class="switch ${css}">${Object.entries(options)
    .map(([k, v]) => btn(key, v, k, '', `aria-pressed="${target === k}"`))
    .join('')}</div>`;
export const numberInput = (key, label, value, min, max) =>
  `<label>${label}<input type="number" name="${key}" min="${min}" max="${max}" required value="${value}"></label>`;
export const select = (key, label, opts, target) =>
  `<label>${label}<select name="${key}">${Object.entries(opts)
    .map(([k, v]) => `<option value="${k}" ${String(target) === k ? 'selected' : ''}>${v}</option>`)
    .join('')}</select></label>`;
const label = (i, x) => `<span class="light" style="--color:${color(i)}">${x}</span>`;
const nav = { replay: '仓内回放', orders: '订单承诺', review: '对照复盘', bench: '多班验证' };
const metric = (k, v, extra = '') => `<div><small>${k}</small><strong>${v}</strong>${extra}</div>`;
export function shell({ ui, pair, report, batch, planResults }) {
  const c = pair.base.input;
  const title = scenarios[c.scenario] || '导入班次';
  return `<header><div class="wrap flex">
 <div class="name"><img src="mark.svg" alt="" width="34" height="34">仓潮 <span>AisleTide</span></div>
 <nav>${Object.entries(nav)
   .map(([k, v]) => btn('nav', v, k, '', ui.tab === k ? 'aria-current="page"' : ''))
   .join('')}</nav>
 <div class="flex right">${btn('files', icon('file') + '数据', '', 'bare')}${btn('help', icon('help', 19), '', 'bare', 'aria-label="使用说明"')}</div></div></header>
 <main class="wrap">
 <div class="flex title"><div><div class="eyebrow"><i></i> 数字孪生演练　/　模拟班次　·　${c.scenario === 'imported' ? '自定义' : 'SEED ' + c.seed}</div>
 <h1>${title}<span class="chip">${c.fleet} 台车</span><span class="chip">${c.orders.length} 单</span></h1></div>
 <div class="flex right actions">${ui.anchor ? btn('backBatch', '返回原多班结果', '', 'bare') : ''}${btn('config', icon('config') + '班次设置')}${btn('incident', icon('add') + '注入事件', '', 'gold')} </div></div>
 ${ui.tab === 'replay' ? replay(pair, ui) : ui.tab === 'orders' ? orders(pair, ui) : ui.tab === 'review' ? reviewPane(pair, report) : benchPanel(pair, batch)}${ui.tab === 'bench' ? timingPanel(pair, planResults) : ''}
 <footer><span>离线仿真　·　1 步 = 5 秒　·　路径为格点近似　·　不连接真实设备</span><a target="_blank" rel="noopener" href="https://github.com/Lihuad421/aisletide">GitHub ↗</a></footer></main>`;
}
const branchName = (pair, side) =>
  side === 'base' ? 'A · ' + policies[pair.initial] : 'B · ' + policies[pair.candidate];
export function active(run, t) {
  const xs = run.input.incidents.filter((e) => e.start <= t && e.start + e.duration > t);
  return xs.length
    ? `<span class="state amber">${icon('alert', 15)} ${incidentText(xs[0]).split(' · ')[0]}${xs.length > 1 ? ' 等 ' + xs.length + ' 件' : ''} </span>`
    : '<span class="state">通道正常</span>';
}
function replay(pair, ui) {
  const run = pair[ui.side],
    c = run.input;
  const stamps = c.incidents
    .map(
      (x, i) =>
        `<i title="${incidentText(x)}" style="left:${(100 * x.start) / horizon}%; width:${(100 * x.duration) / horizon}%;top:${(i % 3) * 3}px"></i>`,
    )
    .join('');
  return `<div class="console">
 <section class="board">
 <div class="bar flex">
 ${toggle('side', { base: branchName(pair, 'base'), trial: branchName(pair, 'trial') }, ui.side, 'switchSide')}
 <span class="right" id="state"></span>${toggle('layer', { path: '轨迹', heat: '等待热区' }, ui.layer)}
 </div>
 <div class="map" id="map">${floorMap(c)}</div>
 <div class="legend flex"><span><i></i>载货</span><span><i></i>复核台</span><span><i></i>封闭</span>${btn('zoom', '局部放大', '', 'bare zoomCtl', 'aria-pressed="false"')}<small class="right">${ui.layer === 'path' ? '实线为已走路径，虚线为回放后续 12 步' : '数字为截至当前的等待车步，含停线'}</small></div>
 <div class="transport">
 <div class="timeline"><div class="bands">${stamps}<b style="left:${(100 * pair.at) / horizon}%"></b></div><input type="range" id="scrub" aria-label="回放进度" value="${ui.t}" min="0" max="${horizon}" step="1"></div>
 <div class="flex rail">
 ${btn('step', icon('prev'), '-1', 'bare', 'aria-label="上一步"')}${btn('play', icon('play', 19), '', 'gold', 'id="play" aria-label="播放"')}${btn('step', icon('next'), '1', 'bare', 'aria-label="下一步"')}
 <span class="time"><b id="now">${clock(ui.t)}</b> / ${clock(horizon)}</span>
 <select aria-label="回放速度" id="speed">${[1, 4, 12, 30, 60].map((speed) => `<option value="${speed}" ${speed === ui.speed ? 'selected' : ''}>${speed}×</option>`).join('')}</select>
 ${btn('rewind', icon('fork') + '分叉 ' + clock(pair.at), '', 'bare right')}
 ${btn('fork', '以此刻分叉', '', 'smallbtn')}
 </div></div></section>
 <aside><div class="panel stats"><div class="flex"><h2>本时刻</h2><span class="right mono" id="tick"></span></div>
 <div id="metrics"></div></div>
 <div class="panel fleet"><div class="flex"><h2>车辆状态</h2><small class="right">选择车辆查看路径</small></div>
 <div id="fleet">${run.frames[0].robots.map((r) => btn('robot', '', r.i, 'rline', `aria-pressed="${r.i === ui.robot}"`)).join('')}</div><div id="selected"></div></div>
 </aside></div>
 <section class="panel events">
 <div class="flex"><h2>现场事件</h2><small>对照两侧同时生效</small>${btn('nav', '看整班差异 ' + icon('arrow'), 'review', 'bare right')}</div>
 <div class="inline">${c.incidents.map((e, i) => `<span class="event">${btn('seek', incidentText(e), e.start, 'bare')}${btn('remove', icon('close', 14), i, 'bare', 'aria-label="移除事件 ' + (i + 1) + '"')}</span>`).join('') || '<small>当前没有封路或停线事件。</small>'}
 ${btn('seek', '跳到班末', horizon, 'bare')}</div>
 <div id="record"></div></section>`;
}
export function dashboard(run, t) {
  const m = summary(run, t);
  return `<div class="figures">${metric('已交付 / 已下发', m.done + `<i> / ${m.released}</i>`)}${metric('到期单准时率', pct(m.sla))}${metric('待派 / 在途', m.backlog + `<i> / ${m.active}</i>`)}${metric('逾期单 · 含未交付', m.missed)}</div>`;
}
export function botHTML(run, r) {
  const job = r.job === null ? null : run.jobs[r.job];
  const p = Math.round((r.power / run.input.battery) * 100);
  return `${label(r.i, robotName(r.i))}<span>${r.why === '停线缓行' || r.why === '复核台停线' || r.why === '等待路权' ? `<b class="amber">${r.why}</b>` : modes[r.mode]}</span><span class="mono">${job ? escape(job.id) : '—'}</span><span class="battery"><i style="--pct:${p}%;--tint:${p < 20 ? '#ffbe48' : color(r.i)}"></i>${p}%</span>`;
}
export function selected(run, r) {
  const job = r.job === null ? null : run.jobs[r.job];
  return `<div class="flex"><b>${robotName(r.i)}</b><span class="mono">${xOf(r.pos)}, ${yOf(r.pos)}</span><span class="right">${job ? racks[job.rack].name + ' → ' + packName(job.to) : '补能位 ' + (r.i + 1)}</span></div>
 <div class="flex"><small>移动 ${r.travel} 格　等路 ${r.blocked} 步　停线 ${r.pause} 步</small>${job ? btn('job', '查订单 ↗', job.index, 'bare right') : ''}</div>`;
}
export function eventFeed(run, t) {
  const rows = run.events
    .filter((x) => x.t < t || (x.t === t && x.kind !== 'assigned'))
    .slice(-6)
    .reverse();
  return (
    rows
      .map((e) =>
        btn(
          'seek',
          `<small class="mono">${clock(e.t)}</small> <b>${e.robot === null ? '场内' : robotName(e.robot)}</b> ${actionText[e.kind]} ${e.job === null ? '' : escape(run.jobs[e.job].id)} <small>${escape(e.text)}</small>`,
          e.kind === 'assigned' ? e.t + 1 : e.t,
          'feed',
        ),
      )
      .join('') || '<p>尚无事件。</p>'
  );
}
const effectName = { gain: '追回', loss: '新增失约', same: '准时状态相同' };
const finish = (j) => (j.finished === null ? '班末未交付' : clock(j.finished));
const cellFinish = (j) =>
  `<span class="mono ${j.finished === null || j.finished > j.due ? 'late' : ''}">${finish(j)}</span>`;
function orders(pair, ui) {
  return `<section class="panel orders">
 <div class="flex multi"><h2>订单承诺</h2>${toggle('filter', { all: '全部', gain: '追回', loss: '新增失约', EXP: '加急', locked: '已锁定' }, ui.filter)}
 <input id="search" type="search" placeholder="找订单 / 货架" aria-label="订单搜索" value="${escape(ui.q)}" class="right"></div>
 <p>按班末结果对照。分叉前已下发给车辆的任务保留原车和复核台，后续仍可能受新交通影响。点开订单可查看两边的派单依据。</p>
 <div class="scroll" id="orders">${orderRows(pair, ui)}</div></section>`;
}
export function orderRows(pair, ui) {
  const rows = deltas(pair).filter((d) => {
    const j = pair.base.jobs[d.index];
    return (
      (ui.filter === 'all' ||
        ui.filter === d.effect ||
        (ui.filter === 'EXP' && j.tier === 'EXP') ||
        (ui.filter === 'locked' && d.locked)) &&
      (j.id + ' ' + racks[j.rack].name).toLowerCase().includes(ui.q.trim().toLowerCase())
    );
  });
  return `<table><thead><tr><th>订单</th><th>等级</th><th>取货 → 首选</th><th>下发</th><th>承诺</th><th>A 交付</th><th>B 交付</th><th>影响</th><th>分叉前</th></tr></thead>
 <tbody>${rows
   .map((d) => {
     const a = pair.base.jobs[d.index],
       b = pair.trial.jobs[d.index];
     return `<tr><td>${btn('job', escape(a.id) + ' ↗', d.index, 'bare key')}</td><td class="${a.tier === 'EXP' ? 'amber' : ''}">${a.tier === 'EXP' ? '加急' : '常规'}</td>
  <td>${racks[a.rack].name} → ${packName(a.station)} ${a.flex ? '' : '固定'}</td>
  <td>${clock(a.release)}</td><td>${clock(a.due)}</td><td>${cellFinish(a)}</td><td>${cellFinish(b)}</td>
  <td class="${d.effect}">${effectName[d.effect]}</td><td>${d.locked ? '已锁定' : '—'}</td></tr>`;
   })
   .join('')}</tbody></table>${rows.length ? '' : '<p>未找到匹配订单。</p>'}`;
}
export function jobInfo(pair, i) {
  const j = pair.base.jobs[i];
  return `<p>从 ${racks[j.rack].name} 取货，首选 ${packName(j.station)}。${j.flex ? '允许新派单选择其他复核台。' : '交付口不可更改。'}承诺 ${clock(j.due)} 前交付。${j.assigned !== null && j.assigned < pair.at ? '分叉时已锁定原车和交付口。' : ''}</p>
 ${['base', 'trial']
   .map((side) => {
     const v = pair[side].jobs[i],
       q = v.quote;
     return `<div class="bid"><div class="flex"><b>${branchName(pair, side)}</b><span class="right">${cellFinish(v)}</span></div>
  ${
    !q
      ? '<p>班末仍未派单</p>'
      : `<p>按${policies[q.mode]}于 ${clock(v.assigned)} 派给 ${robotName(v.robot)}，送往 ${packName(v.to)}。空驶估计 ${q.empty} 格，保守电量需求 ${q.energy}。派单前已有 ${q.pressure} 单在途前往该台。</p>
  <p>无排队预计 ${clock(q.finish)} 交付。${v.finished === null ? '尚未交付。' : `交付时间偏差 ${signed(v.finished - q.finish)} 步。`}</p>
  ${btn('follow', '回看派单 ' + icon('arrow'), side + '-' + i, 'smallbtn')}`
  }</div>`;
   })
   .join('')}`;
}

function debtChart(pair) {
  const xs = Array.from({ length: 85 }, (_, i) => i * 5);
  const series = [pair.base, pair.trial].map((run) => xs.map((t) => summary(run, t).debt));
  const scale = Math.max(...series.flat(), 1);
  const y = (v) => 183 - (v / scale) * 158,
    x = (t) => 30 + (t / horizon) * 620;
  return `<svg viewBox="0 0 680 222" role="img" aria-label="累计逾期曲线。实线为候选，虚线为基线。">
 ${[0, 0.5, 1].map((k) => `<line x1="30" x2="650" y1="${y(scale * k)}" y2="${y(scale * k)}" stroke="#344451"/>`).join('')}
 ${series.map((s, k) => `<polyline points="${s.map((v, i) => x(xs[i]) + ',' + y(v)).join(' ')}" fill="none" stroke-width="3" stroke="${k ? '#61dbcd' : '#ffbf54'}" stroke-dasharray="${k ? 'none' : '7 4'}"/>`).join('')}
 <line x1="${x(pair.at)}" x2="${x(pair.at)}" y1="20" y2="183" stroke="#91a6b9" stroke-dasharray="4 6"/>
 <g font-family="Consolas,monospace" font-size="14" fill="#a7bdcb">${[0, 120, 240, 360, 420].map((t) => `<text x="${x(t)}" text-anchor="middle" y="206">${clock(t)}</text>`).join('')}
 <text x="${Math.max(65, Math.min(615, x(pair.at)))}" text-anchor="middle" y="15">${clock(pair.at)}</text>
 <text x="30" y="20">${scale}</text></g></svg>`;
}
const measures = [
  ['准时交付', 'onTime', '单'],
  ['完成总量', 'done', '单'],
  ['加急失约', 'rushMissed', '单'],
  ['普通失约', 'regularMissed', '单'],
  ['累计逾期', 'debt', '单步'],
  ['逾期 P90', 'p90', '步'],
  ['更改首选复核台', 'rerouted', '单'],
  ['停线等待', 'pause', '车步'],
  ['路权等待', 'blocked', '车步'],
  ['行驶距离', 'travel', '格'],
  ['补能', 'charging', '车步'],
];
function reviewPane(pair, r) {
  const { a, b } = r;
  const hot = heat(pair.trial, horizon).slice(0, 4);
  return `<section class="panel verdict"><div class="flex multi"><h2>${r.decision}</h2>${btn('nav', '多班验证 ' + icon('arrow'), 'bench', 'right gold')}${btn('download', '导出报告', 'report')}</div>
 <p>从第 ${pair.at} 步起，B 组采用${policies[pair.candidate]}。此前 ${r.locked} 笔已派订单保持原承诺。两条路径共检查 ${total(r.va.samples + r.vb.samples)} 个车辆位置样本。</p>
 <div class="verdictStats">${metric('A · 到期准时率', pct(a.sla))}${metric('B · 到期准时率', pct(b.sla))}${metric('追回 / 新增失约', r.gains.length + ' / ' + r.losses.length)}${metric('A / B 最长连续等路', r.va.maxWait + ' / ' + r.vb.maxWait + ' 步')}</div>
 ${r.veto.map((reason) => `<p class="late">${icon('alert')} ${reason}</p>`).join('')}</section>
 <div class="grid2"><section class="panel"><h2>整班账本</h2><table><thead><tr><th>指标</th><th>A</th><th>B</th><th>变化</th></tr></thead><tbody>
 ${measures.map(([label, key, u]) => `<tr><td>${label} <small>${u}</small></td><td>${a[key]}</td><td>${b[key]}</td><td class="mono">${signed(b[key] - a[key])}</td></tr>`).join('')}</tbody></table>
 </section><div><section class="panel chart"><h2>累计逾期 <small>· 单步</small></h2><p><span class="amber">A　${policies[pair.initial]}</span>　<span class="gain">B　${policies[pair.candidate]}</span></p>${debtChart(pair)}
 <p>每过 1 步，每笔到期未交付的任务累计 1 个逾期单步。未完成订单计算到班末，因此最终损失仍可能更高。</p></section>
 <section class="panel"><h2>新增失约 · ${r.losses.length}</h2><div class="inline">${r.losses.map((d) => btn('job', escape(d.id) + ' ↗', d.index, 'late')).join('') || '<p>没有准时单转为失约。</p>'}</div>
 <h3>B 组等待热区</h3>${hot.map(([pos, v]) => `<p class="mono">X ${xOf(pos)}　Y ${yOf(pos)}　·　${v} 车步</p>`).join('') || '<p>没有等候记录。</p>'}${btn('hot', '回看热区', '', 'bare')}</section></div></div>`;
}
function benchPanel(pair, result) {
  const c = pair.base.input;
  return `<section class="panel"><div class="flex multi"><h2>连续 8 个任务种子</h2>${btn('batch', '运行 8 班', '', 'gold right', c.scenario === 'imported' ? 'disabled' : '')}${result ? btn('download', '导出多班数据', 'bench') : ''}</div>
 <p>${c.scenario === 'imported' ? '已导入自定义订单。独立班次需要订单生成规则，请先在班次设置切回预置场景。' : '保持车辆、起始电量、事件、策略及分叉点不变。每班生成一份订单，A、B 两组共用。以下变化均为 B 减 A。'}</p>
 <p>候选如出现加急单由准时转为失约、加急失约数增加、完成数下降、累计逾期增加或连续等路满 36 步，保留基线。等待采用绝对上限。若两组同时越线，应先排查既有堵点。</p>
 <div id="batchOut">${result ? benchResult(result) : '<p class="hint">点击运行后，选择异常班次可直接回看。</p>'}</div></section>`;
}
function benchResult({ total: m, rows }) {
  return `<div class="verdictStats">${metric('准时单增加的班次', m.improved + ' / 8')}${metric('触发保留条件', m.revisit + ' / 8')}${metric('准时单净变化', signed(m.onTime))}${metric('位置样本', total(m.checks))}</div>
 <div class="scroll"><table><thead><tr><th>任务种子</th><th>准时单</th><th>加急失约</th><th>累计逾期</th><th>行驶格数</th><th>A / B 最长等路</th><th>复核</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${btn('inspectBatch', r.seed + ' ↗', r.seed, 'bare key')}</td><td>${signed(r.onTime)}</td><td>${signed(r.urgent)}</td><td>${signed(r.debt)}</td><td>${signed(r.travel)}</td><td>${r.baselineWait} / ${r.parked} 步</td><td class="${r.veto.length ? 'late' : ''}">${r.veto.join(' · ') || r.decision}</td></tr>`).join('')}</tbody></table></div><p>8 次配对比较用来寻找失效条件，未估计真实场景分布或上线因果效应。</p>`;
}
function timingPanel(pair, result) {
  if (pair.base.input.scenario === 'imported') return '';
  return `<section class="panel"><div class="flex multi"><h2>下一班 · 何时切换</h2>${btn('plan', '选时与复验', '', 'gold right')}${result ? btn('download', '导出选时报告', 'plan') : ''}</div>
 <p>保持 A、B 策略不变，下一班从 00:00 到 30:00 每 5 分钟安排一个备选切换时刻。用前 8 班筛出一个时刻，另取 8 班只检验一次。当前班次不会被改写。</p>
 <p>要求所有班次无保留条件、准时数不下降，总准时数增加。优先改善最差班次，平局依次比较总增益、累计逾期和切换时间。复验失败不补选。</p>
 ${result ? timingResult(result) : ''}</section>`;
}
function timingResult(result) {
  const { calibration, selected, holdout, decision } = result;
  return `<h3 class="${holdout?.score.pass ? 'gain' : 'amber'}">${decision}</h3><p>校准班次 ${calibration[0].rows.map((r) => r.seed).join(' · ')}　|　${selected === null ? '无合格时刻' : '入选 ' + clock(selected)}</p>
 <div class="scroll"><table><thead><tr><th>切换时刻</th><th>最差单班增益</th><th>净准时单</th><th>累计逾期变化</th><th>触发保留</th><th>校准</th></tr></thead><tbody>
 ${calibration.map(({ score: x }) => `<tr class="${selected === x.at ? 'gain' : ''}"><td>${clock(x.at)}</td><td>${signed(x.worst)}</td><td>${signed(x.onTime)}</td><td>${signed(x.debt)}</td><td>${x.revisit} / 8</td><td>${selected === x.at ? '入选' : x.pass ? '合格' : '未过'}</td></tr>`).join('')}</tbody></table></div>
 ${
   holdout
     ? `<h3>留出复验　·　${clock(selected)}</h3><p>共 ${signed(holdout.score.onTime)} 笔准时单，${holdout.score.revisit} 班触发保留。点击种子复核，新失约的加急单优先显示。</p>
 <div class="scroll"><table><thead><tr><th>留出种子</th><th>准时单</th><th>加急失约变化</th><th>新失约加急单</th><th>复验</th></tr></thead><tbody>
 ${holdout.rows.map((r) => `<tr><td>${btn('inspectTest', r.seed + ' ↗', r.seed, 'bare key')}</td><td>${signed(r.onTime)}</td><td>${signed(r.urgent)}</td><td>${r.rushLost.map(escape).join(' · ') || '—'}</td><td class="${r.veto.length || r.onTime < 0 ? 'late' : ''}">${r.veto.join(' · ') || (r.onTime < 0 ? '准时数下降' : '通过')}</td></tr>`).join('')}</tbody></table></div>`
     : ''
 }
 <p>种子不重复，但均来自同一模拟生成器。重复查看同组复验不会增加证据。调整后应另取未见班次。</p>`;
}
export function configure(pair) {
  const c = pair.base.input,
    custom = c.scenario === 'imported';
  return `<form id="setup"><div class="fields">
 ${select('scenario', '演练场景', custom ? { imported: '当前自定义订单', ...scenarios } : scenarios, c.scenario)}${numberInput('seed', '种子', c.seed, 1, 999999)}
 ${numberInput('fleet', '机器人数量', c.fleet, 2, 8)}${numberInput('count', '预设订单数（8–120）', Math.max(8, Math.min(120, c.orders.length)), 8, 120)}
 ${numberInput('battery', '满电步数', c.battery, 110, 260)}${numberInput('at', '分叉步', pair.at, 0, horizon)}
 ${select('initial', '基线 A', policies, pair.initial)}${select('candidate', '分叉后 B', policies, pair.candidate)}</div>
 <label class="check"><input name="keep" type="checkbox" checked>保留已配置事件（切换场景时自动使用新场景事件）</label>
 <p>自定义订单忽略种子和订单数。两组从同一电量与清单出发，分叉只影响之后新派的任务。</p><button class="gold">重算班次</button></form>`;
}
export function incidentForm(t) {
  const start = Math.min(419, t);
  const targets = Object.fromEntries([
    ...gates.map((g, i) => ['crossing-' + i, g.label + '封闭']),
    ...packs.map((_, i) => ['station-' + i, packName(i) + ' 停线']),
  ]);
  return `<form id="addEvent">${select('target', '范围', targets, 'crossing-0')}
 <div class="fields">${numberInput('start', '起点（步）', start, 0, 419)}${numberInput('duration', '持续（步）', Math.min(420 - start, 54), 1, 420)}</div>
 <p>两组将同时遭遇此事件。封路只禁止跨过封闭的边。停线不撤销已派单，复核服务将等待恢复。第 420 步结束。</p><button class="gold">加入事件并重放</button></form>`;
}
export function dataDialog() {
  return `<div class="fileMenu">${btn('upload', '导入任务 CSV 或班次 JSON', '', 'gold')}${btn('download', '当前任务 CSV', 'orders')}${btn('download', '班次 JSON · 包含事件', 'sheet')}${btn('download', '候选车辆逐步轨迹 CSV', 'trace')}${btn('download', '可核验对照报告 JSON', 'report')}</div>
 <p>导入会在确认后替换当前班次。CSV 仅替换订单并清空事件，保留车数和电量。首行列名如下。</p><code>${csvHeader}</code>
 <p>例　W001,0,76,A2,P3,EXP,1</p><p>只用合成数据。当前工作在内存中，刷新前请导出班次或报告。对照报告由命令行 verify 核验。</p>`;
}
export const help = `<p>复核台停线时，已派车辆仍须履行原承诺。切换 A 和 B 看同一时刻，或拖动进度，点「以此刻分叉」。虚线来自已经算出的未来回放，派单器不能读取未来订单和故障。</p>
 <h3>派单方式</h3><p>先到先派按到达顺序选最近可用车。交期优先一起匹配车辆和任务，考虑交期、加急标记与行程。弹性分流再考虑可更换的复核台、停线和在途压力。</p>
 <p>地图实线显示选中车辆过去 18 步，虚线为未来 12 步，方框为当前目标。时刻 t 的画面展示第 t 步动作开始前的状态。回放倍速按每步 5 秒折算。</p>
 <h3>为什么看两套指标？</h3><p>到期准时率只用已经到期的订单作分母。逾期包含班末未交付任务。到对照复盘找出被牺牲的订单，再用多班验证排查异常。</p>
 <p>所有轨迹均为合成。仅在当前页面推演，刷新前请导出。完整假设见 <a href="https://github.com/Lihuad421/aisletide/blob/main/MODEL.md" target="_blank" rel="noopener">模型文档 ↗</a>。</p>`;
