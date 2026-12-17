import { racks, packs, home, conditions, network, robotName } from './floor.js';
import { horizon, validate, integer, expect, policies, incidentText } from './manifest.js';
import { dispatch, LOAD, UNLOAD, remaining } from './dispatch.js';
import { negotiate, verifyMove } from './movement.js';

export const modes = {
  idle: '待命',
  pick: '去取货',
  load: '装载',
  deliver: '送复核',
  unload: '复核中',
  home: '回充',
  charge: '充电',
  fault: '电量耗尽',
};
export const states = {
  queue: '等待派车',
  future: '尚未下发',
  done: '已完成',
  transit: '在途',
  collect: '待取货',
};
export function orderState(job, t) {
  if (job.release > t) return 'future';
  if (job.finished !== null && job.finished <= t) return 'done';
  if (job.assigned === null || job.assigned >= t) return 'queue';
  return job.picked === null || job.picked > t ? 'collect' : 'transit';
}
export const lateAt = (j, t) => Math.max(0, Math.min(t, j.finished ?? t) - j.due);
function initRobots(c) {
  return Array.from({ length: c.fleet }, (_, i) => ({
    i,
    pos: home[i],
    prev: null,
    power: c.battery,
    mode: 'idle',
    job: null,
    goal: null,
    left: 0,
    wait: 0,
    travel: 0,
    blocked: 0,
    pause: 0,
    charges: 0,
    work: 0,
    avoid: 0,
    why: '',
  }));
}
function snapshot(rs, t, conditions, previous = null) {
  return {
    t,
    ...conditions,
    robots: rs.map((r) => ({
      i: r.i,
      pos: r.pos,
      mode: r.mode,
      power: r.power,
      job: r.job,
      goal: r.goal,
      why: r.why,
      travel: r.travel,
      blocked: r.blocked,
      pause: r.pause,
      charges: r.charges,
      work: r.work,
      avoid: r.avoid,
      // Physical consecutive traffic waits differ from our dispatch priority clock.
      wait: r.why === '等待路权' ? (previous?.robots[r.i].wait ?? 0) + 1 : 0,
    })),
  };
}
function priorities(rs, jobs, t, net) {
  return rs.map((r) => {
    // The only way out of a terminal is its approach cell. A departing
    // robot must displace a waiting arrival before it claims that cell.
    if (packs.includes(r.pos) && r.goal !== null) return 400;
    if (r.goal !== null && r.power <= remaining(r, jobs[r.job]) + 6) return 310 - r.i;
    if (r.job === null) return Math.min(220, r.wait * 4);
    const j = jobs[r.job];
    return (
      60 +
      (j.tier === 'EXP' ? 30 : 0) +
      Math.min(40, Math.max(0, t + 18 - j.due)) +
      Math.min(50, r.wait * 5) +
      (r.mode === 'deliver' ? 6 : 0)
    );
  });
}
function activeGoal(r, j) {
  if (r.mode === 'pick') return racks[j.rack].pick;
  if (r.mode === 'deliver') return packs[j.to];
  if (r.mode === 'home') return home[r.i];
  return null;
}
export function simulate(input, initial = 'fifo', change = null) {
  const c = validate(input);
  expect(Object.hasOwn(policies, initial), '未知基线策略');
  if (change) {
    integer(change.at, 0, horizon, '分叉步');
    expect(Object.hasOwn(policies, change.mode), '未知候选策略');
  }
  const jobs = c.orders.map((j, index) => ({
    ...j,
    index,
    assigned: null,
    picked: null,
    finished: null,
    robot: null,
    to: null,
    quote: null,
  }));
  const robots = initRobots(c),
    events = [],
    frames = [];
  const record = (t, kind, robot = null, job = null, text = '') =>
    events.push({ t, kind, robot, job, text });
  const location = (time) => conditions(c.incidents, time);
  frames.push(snapshot(robots, 0, location(0)));
  for (let t = 0; t < horizon; t++) {
    const mode = change && t >= change.at ? change.mode : initial;
    const { mask, paused } = location(t);
    const net = network(mask);
    for (const x of c.incidents) {
      if (x.start === t) record(t, 'incident', null, null, incidentText(x));
      if (x.start + x.duration === t) record(t, 'resume', null, null, incidentText(x));
    }
    if (change?.at === t) record(t, 'switch', null, null, policies[change.mode]);
    const bids = dispatch(robots, jobs, net, t, paused, mode);
    for (const bid of bids) {
      const r = robots[bid.robot],
        j = jobs[bid.order];
      expect(j.assigned === null && r.job === null, '任务或车辆重复派发');
      j.assigned = t;
      j.robot = r.i;
      j.to = bid.station;
      j.quote = { ...bid, mode };
      r.job = j.index;
      r.mode = 'pick';
      r.wait = 0;
      record(t, 'assigned', r.i, j.index, policies[mode]);
    }
    for (const r of robots) {
      r.why = '';
      if (r.mode === 'idle' && r.power < c.battery && r.pos === home[r.i]) r.mode = 'charge';
      if (r.power === 0 && r.pos !== home[r.i] && ['pick', 'deliver', 'home'].includes(r.mode)) {
        record(t, 'fault', r.i, r.job, '无法继续移动');
        r.mode = 'fault';
      }
      r.goal = activeGoal(r, jobs[r.job]);
      if (r.goal === r.pos) {
        if (r.mode === 'pick') {
          r.mode = 'load';
          r.left = LOAD;
        } else if (r.mode === 'deliver') {
          r.mode = 'unload';
          r.left = UNLOAD;
        } else r.mode = 'charge';
        r.goal = null;
      }
    }
    // A stopped station has a single public approach. Hold inbound loads
    // short of the throat. They can yield to through traffic while waiting.
    const goals = robots.map((r) => {
      const j = jobs[r.job];
      if (r.mode === 'deliver' && paused & (1 << j.to) && net.dist(r.pos, r.goal) <= 5) return r.pos;
      return r.goal;
    });
    for (const r of robots) r.conserve = r.power - remaining(r, jobs[r.job]) <= 6;
    const { next, first } = negotiate(
      robots,
      goals,
      priorities(robots, jobs, t, net),
      net,
      t,
      (r, n) => remaining(r, jobs[r.job], n) < r.power,
    );
    verifyMove(
      robots.map((r) => r.pos),
      next,
      net,
    );
    for (const r of robots) {
      const j = jobs[r.job],
        old = r.pos,
        to = next[r.i];
      if (r.mode === 'charge') {
        r.power = Math.min(c.battery, r.power + 12);
        r.charges++;
        r.why = '补能';
        if (r.power === c.battery) r.mode = 'idle';
      } else if (r.mode === 'load') {
        r.work++;
        r.left--;
        r.why = '取货装载';
        if (r.left === 0) {
          j.picked = t + 1;
          r.mode = 'deliver';
          record(t + 1, 'loaded', r.i, r.job);
        }
      } else if (r.mode === 'unload') {
        if (paused & (1 << j.to)) {
          r.pause++;
          r.why = '复核台停线';
        } else {
          r.work++;
          r.left--;
          r.why = '复核交接';
          if (r.left === 0) {
            j.finished = t + 1;
            record(t + 1, 'done', r.i, r.job);
            r.job = null;
            r.mode = 'home';
            r.wait = 0;
          }
        }
      } else if (r.goal !== null) {
        if (old === to && goals[r.i] === old) {
          r.pause++;
          r.why = '停线缓行';
        } else if (old === to) {
          r.wait++;
          r.blocked++;
          r.why = '等待路权';
        } else {
          if (to !== first[r.i] && net.dist(to, r.goal) >= net.dist(old, r.goal)) {
            r.avoid++;
            r.why = '让行绕步';
          }
          r.wait = 0;
          r.prev = old;
          r.pos = to;
          r.power--;
          r.travel++;
          if (r.pos === r.goal) {
            if (r.mode === 'pick') {
              r.mode = 'load';
              r.left = LOAD;
            } else if (r.mode === 'deliver') {
              r.mode = 'unload';
              r.left = UNLOAD;
            } else {
              r.mode = 'charge';
              record(t + 1, 'dock', r.i);
            }
          }
        }
      }
      expect(r.power >= 0 && r.power <= c.battery, '电量越界 ' + robotName(r.i));
      r.goal = activeGoal(r, jobs[r.job]);
      expect(r.power >= remaining(r, jobs[r.job]), '返程电量不足');
    }
    frames.push(snapshot(robots, t + 1, location(t + 1), frames.at(-1)));
  }
  return { input: c, initial, change, jobs, events, frames };
}
export function summary(run, t = horizon) {
  integer(t, 0, horizon, '时间');
  const rows = run.jobs.filter((j) => j.release <= t);
  const robots = run.frames[t].robots;
  const sum = (k) => robots.reduce((v, r) => v + r[k], 0);
  const done = rows.filter((j) => j.finished !== null && j.finished <= t);
  const ok = done.filter((j) => j.finished <= j.due);
  const due = rows.filter((j) => j.due <= t);
  const missed = due.filter((j) => j.finished === null || j.finished > j.due);
  const waiting = rows.filter((j) => j.assigned === null || j.assigned >= t);
  const rerouted = rows.filter((j) => j.assigned !== null && j.assigned < t && j.station !== j.to);
  const delays = rows.map((j) => lateAt(j, t)).sort((a, b) => a - b);
  const denom = due.length;
  return {
    released: rows.length,
    done: done.length,
    onTime: ok.length,
    due: denom,
    missed: missed.length,
    sla: denom ? (denom - missed.length) / denom : null,
    backlog: waiting.length,
    active: rows.length - waiting.length - done.length,
    rushMissed: missed.filter((j) => j.tier === 'EXP').length,
    regularMissed: missed.filter((j) => j.tier === 'REG').length,
    rerouted: rerouted.length,
    debt: delays.reduce((a, b) => a + b, 0),
    p90: delays.length ? delays[Math.ceil(delays.length * 0.9) - 1] : 0,
    travel: sum('travel'),
    blocked: sum('blocked'),
    pause: sum('pause'),
    charging: sum('charges'),
    avoid: sum('avoid'),
    faults: robots.filter((r) => r.mode === 'fault').length,
  };
}
export function compare(input, initial = 'fifo', candidate = 'flow', at = 100) {
  const base = simulate(input, initial);
  const trial = simulate(input, initial, { at, mode: candidate });
  // A policy chosen at t sees the same instant. Only transitions starting at
  // t or later may differ. An existing assignment keeps its designated station.
  for (let t = 0; t <= at; t++)
    expect(JSON.stringify(base.frames[t]) === JSON.stringify(trial.frames[t]), '分叉以前的仓内状态不一致');
  for (const j of base.jobs)
    if (j.assigned !== null && j.assigned < at) {
      const peer = trial.jobs[j.index];
      expect(j.robot === peer.robot && j.to === peer.to && j.assigned === peer.assigned, '已派任务被改派');
    }
  return { base, trial, at, initial, candidate };
}
