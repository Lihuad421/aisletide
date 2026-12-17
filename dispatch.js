import { home, packs, racks, network, gates } from './floor.js';
import { expect, policies } from './manifest.js';

export const LOAD = 2,
  UNLOAD = 3,
  BUFFER = 12;
// The intersection of all permitted aisle closures remains connected.
// Use its distances for a conservative route back to the assigned charger.
const worst = network((1 << gates.length) - 1);
export function remaining(r, job, pos = r.pos) {
  const h = home[r.i];
  if (!job) return worst.dist(pos, h);
  const dst = packs[job.to],
    src = racks[job.rack].pick;
  const tail = worst.dist(dst, h);
  return job.picked === null
    ? worst.dist(pos, src) + worst.dist(src, dst) + tail
    : worst.dist(pos, dst) + tail;
}
const ascending = (a, b) => a.release - b.release || a.index - b.index;
const urgency = (a, b) =>
  a.due - (a.tier === 'EXP' ? 32 : 0) - (b.due - (b.tier === 'EXP' ? 32 : 0)) || ascending(a, b);
function quote(r, job, station, ctx) {
  const { net, time, paused, pressure, mode } = ctx;
  const src = racks[job.rack].pick,
    dst = packs[station];
  const empty = net.dist(r.pos, src),
    carry = net.dist(src, dst);
  const energy = remaining(r, { rack: job.rack, to: station, picked: null }) + BUFFER;
  if (energy > r.power) return null;
  const travel = empty + carry;
  const finish = time + travel + LOAD + UNLOAD;
  const extra =
    mode === 'flow'
      ? pressure[station] * 6 + Number(station !== job.station) * 4 + (paused & (1 << station) ? 160 : 0)
      : 0;
  const late = Math.max(0, finish - job.due);
  // A soft penalty for a busy pack station. It is never a capacity guarantee.
  const score =
    mode === 'fifo'
      ? empty
      : 4 * travel +
        (job.due - time) * 2 +
        3 * Math.min(late, 70) -
        (job.tier === 'EXP' ? 94 : 0) +
        4 * extra -
        Math.min(150, time - job.release);
  return {
    robot: r.i,
    order: job.index,
    station,
    score,
    energy,
    finish,
    empty,
    pressure: pressure[station],
    extra,
  };
}
function bestQuote(r, job, ctx) {
  if (ctx.mode !== 'flow' || !job.flex) return quote(r, job, job.station, ctx);
  let best = null;
  for (let i = 0; i < packs.length; i++) {
    const q = quote(r, job, i, ctx);
    if (q && (!best || q.score < best.score)) best = q;
  }
  return best;
}
// At most eight robots. State is a bit mask of already matched robots.
// Snapshot the previous layer so a single order cannot be assigned twice.
export function matching(matrix, width) {
  expect(width >= 0 && width <= 8, '匹配规模错误');
  const slots = 1 << width,
    dp = Array(slots).fill(null);
  dp[0] = { cost: 0, items: [] };
  for (const choices of matrix) {
    const before = dp.slice();
    for (let mask = 0; mask < slots; mask++) {
      if (!before[mask]) continue;
      for (let j = 0; j < width; j++) {
        const q = choices[j];
        if (!q || mask & (1 << j)) continue;
        const key = mask | (1 << j),
          value = before[mask].cost + q.score;
        if (!dp[key] || value < dp[key].cost) dp[key] = { cost: value, items: [...before[mask].items, q] };
      }
    }
  }
  let best = dp[0];
  for (const node of dp) {
    if (
      node &&
      (node.items.length > best.items.length ||
        (node.items.length === best.items.length && node.cost < best.cost))
    )
      best = node;
  }
  return best;
}
export function dispatch(robots, orders, net, time, paused, mode) {
  expect(Object.hasOwn(policies, mode), '派单规则不存在');
  const free = robots.filter((r) => r.job === null && ['idle', 'home'].includes(r.mode) && r.power > 0);
  if (!free.length) return [];
  const todo = orders.filter((j) => j.assigned === null && j.release <= time);
  if (!todo.length) return [];
  const pressure = packs.map(() => 0);
  for (const j of orders) if (j.assigned !== null && j.finished === null) pressure[j.to]++;
  const ctx = { time, net, paused, mode, pressure };
  if (mode === 'fifo') {
    const picks = [];
    for (const j of todo.sort(ascending)) {
      const bid = free
        .map((r) => bestQuote(r, j, ctx))
        .filter(Boolean)
        .sort((a, b) => a.score - b.score || a.robot - b.robot)[0];
      if (!bid) continue;
      picks.push(bid);
      free.splice(
        free.findIndex((r) => r.i === bid.robot),
        1,
      );
      if (!free.length) break;
    }
    return picks;
  }
  const matrix = todo.sort(urgency).map((j) => free.map((r) => bestQuote(r, j, ctx)));
  return matching(matrix, free.length).items;
}
