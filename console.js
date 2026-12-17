import {
  makeCase,
  parseCSV,
  orderCSV,
  formatTime,
  horizon,
  validate,
  checkIncident,
  seconds,
  expect,
} from './manifest.js';
import { compare } from './engine.js';
import { review, traceCSV, dossier } from './postmortem.js';
import { geometry, fleetSVG, tween } from './map.js';
import {
  shell,
  jobInfo,
  botHTML,
  active,
  dashboard,
  selected,
  eventFeed,
  configure,
  incidentForm,
  dataDialog,
  help,
  orderRows,
  btn,
  icon,
  escape,
} from './panels.js';

const $ = (id) => document.getElementById(id);
const modal = $('modal');
const ui = {
  tab: 'replay',
  side: 'base',
  robot: 5,
  t: 173,
  speed: 12,
  layer: 'path',
  filter: 'all',
  q: '',
};
let pair,
  report,
  batch = null,
  planResults = null,
  taskLabel = '',
  worker = null,
  handle = 0,
  last = 0,
  fraction = 0,
  notice,
  confirmFn;
const current = () => pair[ui.side];
const input = () => pair.base.input;
function toast(text) {
  clearTimeout(notice);
  $('notice').textContent = text;
  notice = setTimeout(() => {
    $('notice').textContent = '';
  }, 4500);
}
function fail(error) {
  if (modal.open) $('error').textContent = error.message;
  else toast(error.message);
}
function pause() {
  if (handle) cancelAnimationFrame(handle);
  handle = 0;
  fraction = 0;
  if ($('play')) {
    $('play').innerHTML = icon('play', 18);
    $('play').setAttribute('aria-label', '播放');
  }
  if ($('vehicles')) tween(current(), ui.t, 0, $('vehicles').children);
}
function frame() {
  const run = current(),
    f = run.frames[ui.t],
    r = f.robots[ui.robot];
  $('now').textContent = formatTime(ui.t);
  $('scrub').value = ui.t;
  $('tick').textContent = 'STEP ' + String(ui.t).padStart(3, '0');
  $('state').innerHTML = active(run, ui.t);
  $('metrics').innerHTML = dashboard(run, ui.t);
  $('geometry').innerHTML = geometry(run, ui.t, ui.robot, ui.layer);
  $('vehicles').innerHTML = fleetSVG(f, ui.robot);
  for (const robot of f.robots) {
    const button = $('fleet').children[robot.i];
    button.innerHTML = botHTML(run, robot);
    button.setAttribute('aria-pressed', String(robot.i === ui.robot));
  }
  $('selected').innerHTML = selected(run, r);
  $('record').innerHTML = eventFeed(run, ui.t);
}
function animate(now) {
  fraction += ((now - last) * ui.speed) / (seconds * 1000);
  last = now;
  if (fraction >= 1) {
    ui.t = Math.min(horizon, ui.t + Math.floor(fraction));
    fraction %= 1;
    frame();
  }
  if (ui.t === horizon) {
    pause();
    return;
  }
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    tween(current(), ui.t, fraction, $('vehicles').children);
  handle = requestAnimationFrame(animate);
}
function play() {
  if (handle) {
    pause();
    return;
  }
  if (ui.t === horizon) {
    ui.t = 0;
    frame();
  }
  $('play').innerHTML = icon('pause', 18);
  $('play').setAttribute('aria-label', '暂停');
  last = performance.now();
  fraction = 0;
  handle = requestAnimationFrame(animate);
}
function seek(t) {
  pause();
  ui.t = Math.min(horizon, Math.max(0, t));
  frame();
}
function render() {
  pause();
  $('root').innerHTML = shell({ ui, pair, report, batch, planResults });
  if (ui.tab === 'replay') frame();
  if (ui.tab === 'bench' && worker) working();
}
function refresh(input, base = 'fifo', trial = 'flow', at = 100, opts = {}) {
  const next = compare(input, base, trial, at);
  const checked = review(next);
  pause();
  if (worker) {
    worker.terminate();
    worker = null;
  }
  batch = null;
  planResults = null;
  pair = next;
  report = checked;
  ui.anchor = null;
  Object.assign(
    ui,
    { tab: 'replay', filter: 'all', q: '', robot: Math.min(ui.robot, input.fleet - 1) },
    opts,
  );
  modal.close();
  render();
}
function open(title, html) {
  pause();
  confirmFn = null;
  modal.innerHTML = `<div class="flex"><h2 id="dialogHead">${escape(title)}</h2>${btn('close', icon('close', 18), '', 'bare right', 'aria-label="关闭"')}</div>${html}<div class="late" id="error" role="alert"></div>`;
  if (!modal.open) modal.showModal();
}
function download(name, type, data) {
  const link = document.createElement('a'),
    href = URL.createObjectURL(new Blob([data], { type: type + ';charset=utf-8' }));
  link.href = href;
  link.download = 'aisletide-' + name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 3000);
}
function exportData(which) {
  const json = (data) => download(which + '.json', 'application/json', JSON.stringify(data, null, 2));
  if (which === 'plan' && planResults) json(planResults);
  if (which === 'sheet') json(input());
  if (which === 'orders') download('orders.csv', 'text/csv', orderCSV(input().orders));
  if (which === 'trace') download('trial.csv', 'text/csv', traceCSV(pair.trial));
  if (which === 'report') json(dossier(pair));
  if (which === 'bench')
    json({ input: input(), initial: pair.initial, candidate: pair.candidate, fork: pair.at, ...batch });
}
function working() {
  for (const b of document.querySelectorAll(
    '[data-action="batch"],[data-action="plan"],[data-action="inspectBatch"],[data-action="inspectTest"]',
  )) {
    b.disabled = true;
    if (taskLabel.startsWith('选时') ? b.dataset.action === 'plan' : b.dataset.action === 'batch')
      b.textContent = taskLabel;
  }
}
function runBatch(plan = false) {
  if (worker) return;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  taskLabel = plan ? '选时复验中…' : '核验 8 班中…';
  working();
  const activeWorker = worker;
  const complete = (data) => {
    if (worker !== activeWorker) return;
    if (data.progress) {
      taskLabel = '选时复验 ' + data.progress;
      working();
      return;
    }
    worker.terminate();
    worker = null;
    if (data.error) toast(data.error);
    else if (plan) planResults = data.results;
    else batch = data.results;
    if (ui.tab === 'bench') render();
  };
  worker.onmessage = (e) => complete(e.data);
  worker.onerror = () => complete({ error: '验证进程未能加载，请使用本地服务或 CLI 复算' });
  worker.postMessage({ input: input(), base: pair.initial, trial: pair.candidate, at: pair.at, plan });
}
function action(key, v) {
  const c = input();
  switch (key) {
    case 'nav':
      ui.tab = v;
      render();
      window.scrollTo(0, 0);
      break;
    case 'help':
      open('怎样读仓内回放', help);
      break;
    case 'config':
      open('班次与派单规则', configure(pair));
      break;
    case 'incident':
      open('注入事件', incidentForm(ui.t));
      break;
    case 'remove': {
      const next = structuredClone(c);
      next.incidents.splice(+v, 1);
      refresh(next, pair.initial, pair.candidate, pair.at);
      toast('已移除事件，两条路径均已重算');
      break;
    }
    case 'files':
      open('导入与导出', dataDialog());
      break;
    case 'download':
      exportData(v);
      break;
    case 'upload':
      $('file').click();
      break;
    case 'confirm':
      confirmFn?.();
      break;
    case 'close':
      modal.close();
      break;
    case 'side':
    case 'layer':
      ui[key] = v;
      render();
      break;
    case 'filter':
      ui.filter = v;
      render();
      break;
    case 'play':
      play();
      break;
    case 'step':
      seek(ui.t + Number(v));
      break;
    case 'seek':
      seek(+v);
      break;
    case 'rewind':
      seek(pair.at);
      break;
    case 'zoom': {
      const on = $('map').classList.toggle('zoom');
      const b = document.querySelector('.zoomCtl');
      b.textContent = on ? '查看全图' : '局部放大';
      b.setAttribute('aria-pressed', String(on));
      if (on)
        $('map').scrollLeft = Math.max(
          0,
          (((current().frames[ui.t].robots[ui.robot].pos % 29) + 0.5) * $('floor').clientWidth) / 29 -
            $('map').clientWidth / 2,
        );
      break;
    }
    case 'robot':
      ui.robot = +v;
      frame();
      break;
    case 'fork': {
      refresh(c, pair.initial, pair.candidate, ui.t, { side: 'trial' });
      toast('第 ' + ui.t + ' 步分叉，保留此前 ' + report.locked + ' 笔派单');
      break;
    }
    case 'job':
      open('订单 ' + pair.base.jobs[+v].id, jobInfo(pair, +v));
      break;
    case 'follow': {
      const [side, i] = v.split('-');
      const job = pair[side].jobs[+i];
      Object.assign(ui, { tab: 'replay', t: job.assigned + 1, side, robot: job.robot, layer: 'path' });
      modal.close();
      render();
      window.scrollTo(0, 0);
      break;
    }
    case 'hot':
      Object.assign(ui, { t: horizon, side: 'trial', tab: 'replay', layer: 'heat' });
      render();
      window.scrollTo(0, 0);
      break;
    case 'plan':
      runBatch(true);
      break;
    case 'batch':
      runBatch();
      break;
    case 'inspectTest':
    case 'inspectBatch': {
      if (worker) break;
      const validation = key === 'inspectTest';
      const test = makeCase(c.scenario, +v, c.fleet, c.orders.length, c.battery);
      test.incidents = structuredClone(c.incidents);
      const anchor = ui.anchor || { pair, report, batch, planResults };
      const alt = compare(test, pair.initial, pair.candidate, validation ? planResults.selected : pair.at);
      const reps = review(alt);
      let worst = { wait: 0, i: 0, t: alt.at };
      for (const f of alt.trial.frames)
        for (const r of f.robots) if (r.wait > worst.wait) worst = { wait: r.wait, i: r.i, t: f.t };
      pair = alt;
      report = reps;
      ui.anchor = anchor;
      Object.assign(ui, { tab: 'replay', t: worst.t, robot: worst.i, side: 'trial', layer: 'heat' });
      batch = null;
      planResults = null;
      const lost = reps.losses.find((r) => r.tier === 'EXP');
      if (lost && validation) ui.tab = 'review';
      render();
      window.scrollTo(0, 0);
      if (lost && validation) open('加急订单 ' + lost.id, jobInfo(alt, lost.index));
      else toast('已定位 B 组最长等路片段 · ' + worst.wait + ' 步');
      break;
    }
    case 'backBatch': {
      const original = ui.anchor;
      if (!original) break;
      if (worker) {
        worker.terminate();
        worker = null;
      }
      pair = original.pair;
      report = original.report;
      batch = original.batch;
      planResults = original.planResults;
      ui.anchor = null;
      ui.tab = 'bench';
      ui.robot = 0;
      render();
      break;
    }
  }
}
document.addEventListener('click', (e) => {
  try {
    const a = e.target.closest('[data-action]'),
      car = e.target.closest('[data-robot]');
    if (a && !a.disabled) action(a.dataset.action, a.dataset.value);
    if (car) action('robot', car.dataset.robot);
  } catch (err) {
    fail(err);
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'scrub') seek(+e.target.value);
  if (e.target.id === 'speed') ui.speed = +e.target.value;
  if (e.target.id === 'search') {
    ui.q = e.target.value;
    $('orders').innerHTML = orderRows(pair, ui);
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  try {
    const f = new FormData(e.target);
    const str = (k) => f.get(k),
      num = (k) => Number(str(k));
    const c = input();
    if (e.target.id === 'setup') {
      const scenario = str('scenario');
      const next =
        scenario === 'imported'
          ? { ...c, fleet: num('fleet'), battery: num('battery') }
          : makeCase(scenario, num('seed'), num('fleet'), num('count'), num('battery'));
      if (f.has('keep') && c.scenario === scenario) next.incidents = c.incidents;
      if (!f.has('keep') && scenario === 'imported') next.incidents = [];
      refresh(next, str('initial'), str('candidate'), num('at'));
      toast('班次已重算');
    }
    if (e.target.id === 'addEvent') {
      const [kind, j] = str('target').split('-');
      const ev = checkIncident({ kind, index: +j, start: num('start'), duration: num('duration') });
      refresh({ ...c, incidents: [...c.incidents, ev] }, pair.initial, pair.candidate, pair.at, {
        t: ev.start,
      });
      toast('两组均已加入现场事件');
    }
  } catch (err) {
    fail(err);
  }
});
$('file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  e.target.value = '';
  try {
    expect(f.size < 300000, '文件超过 300 KB');
    const raw = await f.text();
    const next = f.name.toLowerCase().endsWith('.csv')
      ? validate({ ...input(), scenario: 'imported', orders: parseCSV(raw), incidents: [] })
      : validate(JSON.parse(raw));
    open(
      '确认载入',
      `<p>${next.orders.length} 笔任务，${next.fleet} 台车，${next.incidents.length} 个事件。将替换当前页面的推演。</p>${btn('confirm', '载入班次', '', 'gold')}`,
    );
    confirmFn = () => refresh(next, pair.initial, pair.candidate, pair.at, { t: 0, robot: 0 });
  } catch (err) {
    fail(err instanceof SyntaxError ? new Error('JSON 语法错误，请导入班次文件') : err);
  }
});
refresh(makeCase());
