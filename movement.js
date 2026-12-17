import { SIZE, home, packs, gates, network, racks, cell } from './floor.js';
import { expect } from './manifest.js';

// Single-file strips have no passing bays. A one-robot permit covers each
// whole strip, including simultaneous entry attempts at opposite ends.
const lane = new Int16Array(SIZE).fill(-1);
let strip = 0;
for (const { x, y, w } of racks)
  if (y === 2 || y === 12) {
    const row = y === 2 ? 1 : 15;
    for (let dx = 0; dx < w; dx++) lane[cell(x + dx, row)] = strip;
    strip++;
  }
// The T-junction in each central strip has no passing bay of its own.
for (const y of [1, 15]) for (let x = 14; x <= 18; x++) lane[cell(x, y)] = lane[cell(13, y)];
// Priority inheritance for a single synchronized tick. Tentatively claim a cell;
// a lower-priority occupant may move as part of the chain. Restore the entire
// branch on failure. The original owner can always wait if not displaced.
export function negotiate(robots, goals, priority, net, time, permitted = () => true) {
  const count = robots.length;
  const occupant = new Int16Array(SIZE).fill(-1),
    reserved = new Int16Array(SIZE).fill(-1);
  const next = Array(count).fill(-1),
    log = [],
    first = Array(count).fill(-1);
  for (const r of robots) {
    expect(occupant[r.pos] === -1, '初态存在重复车位');
    occupant[r.pos] = r.i;
    if (goals[r.i] === null) {
      next[r.i] = r.pos;
      reserved[r.pos] = r.i;
    }
  }
  const choices = robots.map((r, i) => {
    const goal = goals[i];
    if (goal === null) return [];
    const routing = r.conserve ? network((1 << gates.length) - 1) : net;
    function cost(n) {
      const staying = n === r.pos;
      return (
        routing.dist(n, goal) * 100 +
        (staying ? 30 : 0) +
        (n === r.prev ? 17 : 0) +
        (occupant[n] >= 0 && !staying ? 7 : 0) +
        ((n + r.i + time) % 5)
      );
    }
    const legal = net.adj[r.pos].filter((n) => {
      if ((home.includes(n) || packs.includes(n)) && n !== goal) return false;
      return permitted(r, n);
    });
    const candidates = [...legal, r.pos].sort((a, b) => cost(a) - cost(b) || a - b);
    first[i] = candidates[0];
    return candidates;
  });
  function undo(mark) {
    while (log.length > mark) {
      const i = log.pop();
      reserved[next[i]] = -1;
      next[i] = -1;
    }
  }
  function propose(i) {
    if (next[i] !== -1) return true;
    const from = robots[i].pos;
    for (const cell of choices[i]) {
      if (reserved[cell] !== -1) continue;
      const stripId = lane[cell];
      if (
        stripId !== -1 &&
        lane[from] !== stripId &&
        robots.some((r) => r.i !== i && (lane[r.pos] === stripId || lane[next[r.i]] === stripId))
      )
        continue;
      const other = occupant[cell];
      if (other !== -1 && other !== i && next[other] === from) continue;
      const mark = log.length;
      next[i] = cell;
      reserved[cell] = i;
      log.push(i);
      if (other < 0 || other === i || propose(other)) return true;
      undo(mark);
    }
    return false;
  }
  const yieldOrder = (i) => priority[i] + (lane[robots[i].pos] === -1 ? 0 : 500);
  const order = robots
    .map((r) => r.i)
    .sort((a, b) => yieldOrder(b) - yieldOrder(a) || ((a + time) % count) - ((b + time) % count));
  for (const i of order) expect(propose(i), '未能保留原位，请检查冲突求解器');
  return { next, first };
}
export function verifyMove(from, to, net) {
  const used = new Set();
  expect(from.length === to.length, '车辆数量改变');
  for (let i = 0; i < from.length; i++) {
    expect(!used.has(to[i]), '同一格出现多车');
    used.add(to[i]);
    expect(from[i] === to[i] || net.adj[from[i]].includes(to[i]), '移动越过货架或封闭边');
    for (let j = 0; j < i; j++) expect(!(from[j] === to[i] && from[i] === to[j]), '发生迎面交换');
  }
}
