import {
  network,
  home,
  packs,
  racks,
  conditions,
  robotName,
  packName,
  manhattan,
  isFloor,
  gates,
  cell,
} from './floor.js';
import { horizon, policies, expect, validate } from './manifest.js';
import { compare, summary, lateAt, simulate } from './engine.js';

export const pct = (x) => (x === null ? '—' : (x * 100).toFixed(1) + '%');
export const signed = (n) => (n > 0 ? '+' : '') + n;
function lanes() {
  const lookup = new Map();
  for (const y of [1, 15])
    for (const [a, b] of [
      [4, 7],
      [10, 18],
      [21, 24],
    ])
      for (let x = a; x <= b; x++) lookup.set(cell(x, y), y + '_' + a);
  return lookup;
}
const strips = lanes();
// Read a completed run as a witness, without calling the motion solver.
// Replay the battery accounting and job milestones using only stored frames.
export function audit(run) {
  const { input, jobs, frames } = run;
  const c = validate(input);
  expect(frames.length === horizon + 1 && jobs.length === c.orders.length, '过程长度不匹配');
  let moves = 0,
    maxWait = 0,
    maxQueue = 0;
  const hard = network((1 << gates.length) - 1);
  for (let t = 0; t < frames.length; t++) {
    const f = frames[t],
      prev = t ? frames[t - 1] : null,
      env = conditions(c.incidents, t);
    expect(
      t === f.t && f.mask === env.mask && f.paused === env.paused && f.robots.length === c.fleet,
      '时间、封路或车数不符',
    );
    const seen = new Set(),
      busy = new Set(),
      held = new Set();
    for (const [i, r] of f.robots.entries()) {
      expect(i === r.i && isFloor(r.pos) && !seen.has(r.pos), '车辆位置重叠或不可达');
      seen.add(r.pos);
      if (strips.has(r.pos)) {
        const strip = strips.get(r.pos);
        expect(!held.has(strip), '单车通道许可冲突');
        held.add(strip);
      }
      let need = hard.dist(r.pos, home[i]);
      if (r.job !== null) {
        const j = jobs[r.job];
        expect(
          j &&
            j.robot === i &&
            j.assigned !== null &&
            j.assigned < t &&
            (j.finished === null || j.finished > t) &&
            !busy.has(r.job),
          '重复或非法任务占有',
        );
        busy.add(r.job);
        const dst = packs[j.to],
          src = racks[j.rack].pick;
        need =
          hard.dist(dst, home[i]) +
          (j.picked === null || j.picked > t
            ? hard.dist(r.pos, src) + hard.dist(src, dst)
            : hard.dist(r.pos, dst));
      }
      expect(r.power >= need && r.power <= c.battery, '返程余量不足');
      const traffic = r.why === '等待路权';
      const stopped = r.why === '停线缓行' || r.why === '复核台停线';
      const prior = prev?.robots[i];
      expect(
        r.wait === (traffic ? (prior?.wait ?? 0) + 1 : 0) &&
          r.blocked === (prior?.blocked ?? 0) + Number(traffic) &&
          r.pause === (prior?.pause ?? 0) + Number(stopped) &&
          (!(traffic || stopped) || r.pos === prior?.pos),
        '等路与停线时长不符',
      );
      maxWait = Math.max(maxWait, r.wait);
      if (!prev) {
        expect(r.pos === home[i] && r.power === c.battery, '车位初始值错误');
        continue;
      }
      const a = prev.robots[i],
        move = a.pos !== r.pos,
        delta = r.charges - a.charges;
      expect((delta === 0 || delta === 1) && (!delta || (r.pos === home[i] && !move)), '充电记录错误');
      expect(r.power === Math.min(c.battery, a.power - Number(move) + delta * 12), '耗电或补能记录不符');
      expect(r.travel === a.travel + Number(move), '行程与位置记录不符');
      if (!move) continue;
      moves++;
      expect(manhattan(a.pos, r.pos) === 1, '跨格移动');
      for (const [k, g] of gates.entries())
        if (prev.mask & (1 << k))
          for (const [x, y, u, v] of g.links) {
            const A = cell(x, y),
              B = cell(u, v);
            expect(!((a.pos === A && r.pos === B) || (a.pos === B && r.pos === A)), '穿越已封闭通道');
          }
      for (let j = 0; j < i; j++)
        expect(prev.robots[j].pos !== r.pos || f.robots[j].pos !== a.pos, '车辆对穿');
    }
    maxQueue = Math.max(
      maxQueue,
      jobs.filter((j) => j.release <= t && (j.assigned === null || j.assigned >= t)).length,
    );
  }
  for (const [i, j] of jobs.entries()) {
    expect(
      Object.keys(c.orders[i]).every((k) => c.orders[i][k] === j[k]) && i === j.index,
      '任务清单被改写',
    );
    if (j.assigned === null) {
      expect(
        j.finished === null && j.picked === null && j.robot === null && j.to === null,
        '未派任务出现交接',
      );
      continue;
    }
    expect(
      j.assigned >= j.release && j.assigned < horizon && Number.isInteger(j.assigned),
      '未下发的任务被派车',
    );
    expect(j.to === j.station || (j.flex && j.quote.mode === 'flow'), '固定复核台被改派');
    expect(
      j.quote.mode === (run.change && j.assigned >= run.change.at ? run.change.mode : run.initial),
      '任务使用了错误的分叉策略',
    );
    const bot = (t) => frames[t].robots[j.robot];
    const end = j.finished ?? horizon + 1;
    for (let t = j.assigned + 1; t < end; t++) expect(bot(t).job === i, '任务在途中丢失');
    if (j.picked !== null) {
      expect(
        j.picked >= j.assigned + 2 && j.picked <= horizon && bot(j.picked).pos === racks[j.rack].pick,
        '取货地点或时序不符',
      );
      for (let t = j.picked - 1; t <= j.picked; t++) expect(bot(t).why === '取货装载', '装载服务时间错误');
    }
    if (j.finished !== null) {
      expect(
        j.picked !== null &&
          j.finished >= j.picked + 3 &&
          j.finished <= horizon &&
          bot(j.finished).pos === packs[j.to],
        '交接地点或时序不符',
      );
      let serviced = 0;
      for (let t = j.picked + 1; t <= j.finished; t++)
        if (bot(t).why === '复核交接') {
          expect(!(frames[t - 1].paused & (1 << j.to)) && bot(t).pos === packs[j.to], '停线期间仍交接');
          serviced++;
        }
      expect(serviced === 3, '复核服务时间错误');
    }
  }
  return { samples: c.fleet * frames.length, moves, maxWait, maxQueue };
}
export function deltas(pair) {
  return pair.base.jobs.map((a, i) => {
    const b = pair.trial.jobs[i];
    const on = (r) => r.finished !== null && r.finished <= r.due;
    return {
      id: a.id,
      index: i,
      tier: a.tier,
      locked: a.assigned !== null && a.assigned < pair.at,
      from: a.finished,
      to: b.finished,
      penalty: lateAt(b, horizon) - lateAt(a, horizon),
      effect: on(a) === on(b) ? 'same' : on(a) ? 'loss' : 'gain',
    };
  });
}
export function review(pair) {
  const a = summary(pair.base),
    b = summary(pair.trial),
    rows = deltas(pair);
  const va = audit(pair.base),
    vb = audit(pair.trial);
  const losses = rows.filter((r) => r.effect === 'loss'),
    gains = rows.filter((r) => r.effect === 'gain');
  const veto = [];
  if (vb.maxWait >= 36) veto.push('出现连续等待路权满 36 步的车辆');
  if (b.rushMissed > a.rushMissed) veto.push('加急失约增加');
  if (b.done < a.done) veto.push('完成总量下降');
  if (losses.some((r) => r.tier === 'EXP')) veto.push('至少一笔加急单从准时变为失约');
  if (b.debt > a.debt) veto.push('累计逾期时长增加');
  const decision = veto.length ? '保留基线' : b.onTime > a.onTime ? '进入多班验证' : '未见准时增益';
  return { a, b, va, vb, decision, veto, losses, gains, locked: rows.filter((r) => r.locked).length };
}
export function benchmark(input, initial, candidate, at, seeds) {
  const rows = [];
  for (const c of seeds) {
    const pair = compare(input(c), initial, candidate, at);
    const { a, b, va, vb, decision, veto, losses, gains } = review(pair);
    rows.push({
      seed: c,
      decision,
      gain: gains.length,
      loss: losses.length,
      onTime: b.onTime - a.onTime,
      urgent: b.rushMissed - a.rushMissed,
      debt: b.debt - a.debt,
      done: b.done - a.done,
      travel: b.travel - a.travel,
      baselineWait: va.maxWait,
      parked: vb.maxWait,
      rushLost: losses.filter((r) => r.tier === 'EXP').map((r) => r.id),
      checks: va.samples + vb.samples,
      veto,
    });
  }
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  return {
    rows,
    total: {
      improved: rows.filter((r) => r.onTime > 0).length,
      revisit: rows.filter((r) => r.veto.length).length,
      checks: sum('checks'),
      onTime: sum('onTime'),
      debt: sum('debt'),
      travel: sum('travel'),
      urgent: sum('urgent'),
    },
  };
}
export const actionText = {
  assigned: '接单',
  loaded: '取货',
  done: '交付',
  incident: '事件开始',
  resume: '事件结束',
  switch: '改用策略',
  dock: '到达补能位',
  fault: '缺电',
};
export function traceCSV(run) {
  const lines = ['step,robot,x,y,order,mode,energy,blocked,paused,travel'];
  for (const f of run.frames)
    for (const r of f.robots)
      lines.push(
        [
          f.t,
          robotName(r.i),
          r.pos % 29,
          Math.floor(r.pos / 29),
          r.job === null ? '' : run.jobs[r.job].id,
          r.mode,
          r.power,
          r.blocked,
          r.pause,
          r.travel,
        ].join(','),
      );
  return lines.join('\n') + '\n';
}
export function dossier(pair) {
  return {
    format: 'aisletide/report-v1',
    shift: pair.base.input,
    initial: pair.initial,
    candidate: pair.candidate,
    fork: pair.at,
    review: review(pair),
    outcomes: deltas(pair),
    dispatchA: pair.base.jobs,
    dispatchB: pair.trial.jobs,
  };
}
export function heat(run, t) {
  const bins = new Map();
  for (let j = 1; j <= t; j++)
    for (const r of run.frames[j].robots) {
      if (r.why === '等待路权' || r.why === '停线缓行' || r.why === '复核台停线')
        bins.set(r.pos, (bins.get(r.pos) ?? 0) + 1);
    }
  return [...bins].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
}
