import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  network,
  cell,
  home,
  packs,
  gates,
  racks,
  conditions,
  isFloor,
  manhattan,
  floorCells,
} from './floor.js';
import { horizon, policies, makeCase, orderCSV, parseCSV, validate, formatTime } from './manifest.js';
import { matching, dispatch, remaining } from './dispatch.js';
import { negotiate, verifyMove } from './movement.js';
import { compare, simulate, summary, lateAt, orderState } from './engine.js';
import { audit, review, heat } from './postmortem.js';
const example = makeCase();
const pair = compare(example);
test('the conservative map connects every home, shelf and station under all closure masks', () => {
  for (let mask = 0; mask < 16; mask++) {
    const net = network(mask);
    for (const source of [...home, ...packs, ...racks.map((r) => r.pick)]) {
      for (const p of floorCells) {
        const d = net.dist(p, source);
        assert.ok(d < 9999 && d >= manhattan(source, p));
        assert.ok(d === 0 || net.adj[p].some((n) => net.dist(n, source) === d - 1));
        assert.ok(network(15).dist(p, source) >= d);
      }
    }
  }
});
test('an incident closes both directions and reopens at its exclusive endpoint', () => {
  const c = [
    { kind: 'crossing', index: 2, start: 8, duration: 5 },
    { kind: 'station', index: 1, start: 10, duration: 3 },
  ];
  assert.deepEqual(conditions(c, 7), { mask: 0, paused: 0 });
  assert.deepEqual(conditions(c, 10), { mask: 4, paused: 2 });
  assert.deepEqual(conditions(c, 13), { mask: 0, paused: 0 });
  const f = cell(14, 8),
    t = cell(14, 9);
  assert.ok(
    network().adj[f].includes(t) && !network(4).adj[f].includes(t) && !network(4).adj[t].includes(f),
  );
});
test('file round trip preserves order commitments, urgent tier and flexibility', () => {
  assert.deepEqual(parseCSV('\uFEFF' + orderCSV(example.orders).replaceAll('\n', '\r\n')), example.orders);
  assert.equal(formatTime(420), '35:00');
});
test('bad identifiers, duplicates, invalid schedules and unknown stations are rejected', () => {
  for (const alter of [
    { id: '=SUM()' },
    { release: 17, due: 17 },
    { due: 421 },
    { flex: 1 },
    { rack: -1 },
    { station: 4 },
    { tier: 'VIP' },
    { release: NaN },
  ]) {
    assert.throws(() => validate({ ...example, orders: [{ ...example.orders[0], ...alter }] }));
  }
  const csv = orderCSV(example.orders.slice(0, 1));
  assert.throws(() => parseCSV(csv + csv.split('\n')[1]));
  assert.throws(() => parseCSV(csv.replace(',0,', ',-1,')));
  assert.throws(() => parseCSV(csv.replace('W001', '@file')));
  assert.throws(() => validate({ ...example, fleet: 9 }));
  assert.throws(() =>
    validate({ ...example, incidents: [{ kind: 'station', index: 0, start: 410, duration: 11 }] }),
  );
});
function reference(matrix, width, row = 0, used = new Set()) {
  if (row === matrix.length) return [0, 0];
  let best = reference(matrix, width, row + 1, used);
  for (let k = 0; k < width; k++) {
    const choice = matrix[row][k];
    if (!choice || used.has(k)) continue;
    used.add(k);
    const [size, cost] = reference(matrix, width, row + 1, used);
    used.delete(k);
    if (size + 1 > best[0] || (size + 1 === best[0] && cost + choice.score < best[1]))
      best = [size + 1, cost + choice.score];
  }
  return best;
}
test('subset matching agrees with an independent exhaustive assignment on 96 matrices', () => {
  let v = 131;
  for (let round = 0; round < 96; round++) {
    const width = 2 + (round % 3);
    const matrix = Array.from({ length: 6 }, (_, i) =>
      Array.from({ length: width }, (_, j) => {
        v = (v * 48271) % 2147483647;
        return v % 5 === 0 ? null : { score: (v % 151) - 75, robot: j, order: i };
      }),
    );
    const got = matching(matrix, width);
    assert.deepEqual([got.items.length, got.cost], reference(matrix, width));
    assert.equal(new Set(got.items.map((x) => x.order)).size, got.items.length);
    assert.equal(new Set(got.items.map((x) => x.robot)).size, got.items.length);
  }
});
test('an eligible short route cannot spend the return reserve', () => {
  const r = { i: 0, mode: 'idle', job: null, pos: home[0], power: 1 };
  const job = { ...example.orders[0], assigned: null, index: 0 };
  assert.equal(dispatch([r], [job], network(), 0, 0, 'flow').length, 0);
  const quote = dispatch([{ ...r, power: 200 }], [job], network(), 0, 0, 'flow')[0];
  assert.ok(quote.energy >= remaining(r, { ...job, picked: null, to: quote.station }));
});
test('crossings, opposing swaps and shared cells are independently invalid', () => {
  const a = cell(2, 3),
    b = cell(2, 4);
  assert.throws(() => verifyMove([a, b], [b, a], network()));
  assert.throws(() => verifyMove([a, b], [b, b], network()));
  assert.throws(() => verifyMove([a], [cell(2, 6)], network()));
  assert.throws(() => verifyMove([cell(14, 8)], [cell(14, 9)], network(4)));
});
test('a departing robot can displace the next arrival from a terminal throat', () => {
  const a = packs[1],
    b = cell(26, 6);
  const robots = [
    { i: 0, pos: a },
    { i: 1, pos: b },
  ];
  const { next } = negotiate(robots, [home[0], a], [400, 50], network(), 0);
  assert.equal(next[0], b);
  assert.notEqual(next[1], a);
  verifyMove([a, b], next, network());
});
test('no simultaneous entries from opposite ends of a one-robot strip', () => {
  const robots = [
    { i: 0, pos: cell(3, 1) },
    { i: 1, pos: cell(8, 1) },
  ];
  const { next } = negotiate(robots, [cell(9, 1), cell(2, 1)], [1, 2], network(), 5);
  assert.ok(next[0] !== cell(4, 1) || next[1] !== cell(7, 1));
});
test('deterministic example and protected pre-fork dispatches', () => {
  const a = review(pair);
  assert.deepEqual([a.a.done, a.b.done, a.a.onTime, a.b.onTime, a.locked], [41, 42, 21, 30, 14]);
  assert.deepEqual(
    a.losses.map((x) => x.id),
    ['W035'],
  );
  assert.equal(a.gains.length, 10);
  assert.equal(a.vb.moves, a.b.travel);
  assert.deepEqual(pair.base.frames.slice(0, 101), pair.trial.frames.slice(0, 101));
  assert.deepEqual(simulate(example, 'fifo').jobs, pair.base.jobs);
});
test('no dispatch can make use of orders or incidents that have not arrived', () => {
  const a = makeCase('regular'),
    b = structuredClone(a);
  b.orders = b.orders.filter((r) => r.release < 150);
  b.incidents = [{ kind: 'crossing', index: 2, start: 150, duration: 35 }];
  for (const policy of Object.keys(policies)) {
    const before = simulate(a, policy),
      after = simulate(b, policy);
    assert.deepEqual(before.frames.slice(0, 150), after.frames.slice(0, 150));
    assert.deepEqual(before.frames[150].robots, after.frames[150].robots);
  }
});
test('policy changes at shift end and identical-policy forks produce no artificial gain', () => {
  const a = compare(example, 'due', 'flow', 420);
  assert.deepEqual(a.trial.frames, a.base.frames);
  const b = compare(example, 'flow', 'flow', 35);
  assert.deepEqual(b.base.jobs, b.trial.jobs);
});
test('no drop can be completed while all pack stations are paused', () => {
  const input = {
    ...example,
    incidents: packs.map((_, index) => ({ kind: 'station', index, start: 0, duration: horizon })),
  };
  const r = simulate(input, 'flow');
  const b = summary(r);
  assert.equal(b.done, 0);
  assert.equal(b.missed, 42);
  assert.equal(b.sla, 0);
  assert.ok(b.pause > 0 && b.debt > 0);
  audit(r);
});
test('per-frame conservation and right censoring of late orders', () => {
  const r = pair.base;
  for (let t = 0; t <= horizon; t++) {
    const b = summary(r, t);
    assert.equal(b.released, b.done + b.backlog + b.active);
    assert.equal(b.missed, b.rushMissed + b.regularMissed);
    assert.equal(b.done, r.jobs.filter((j) => orderState(j, t) === 'done').length);
    if (b.due === 0) assert.equal(b.sla, null);
  }
  const missing = r.jobs.find((j) => j.finished === null);
  assert.equal(lateAt(missing, horizon), horizon - missing.due);
  const b = summary(r);
  assert.equal(
    heat(r, horizon).reduce((sum, e) => sum + e[1], 0),
    b.blocked + b.pause,
  );
});
test('unreleased task remains invisible until its release step', () => {
  const job = { ...example.orders[0], release: 419, due: 420 };
  const a = simulate({ ...example, orders: [job] });
  assert.equal(summary(a, 418).released, 0);
  assert.equal(summary(a, 419).backlog, 1);
  assert.equal(summary(a).missed, 1);
});
test('routed runs never rewrite destination on inflexible manifests', () => {
  const c = { ...example, orders: example.orders.map((j) => ({ ...j, flex: false })) };
  const x = simulate(c, 'flow');
  assert.ok(x.jobs.every((j) => j.to === null || j.to === j.station));
  audit(x);
});
test('independent witness validation rejects a changed trajectory, incomplete service and invalid energy', () => {
  for (const mutate of [
    (d) => d.frames[2].robots[0].power++,
    (d) => d.frames[35].robots[0].wait++,
    (d) => d.frames[98].robots[1].pause++,
    (d) => (d.frames[9].robots[1].pos = d.frames[9].robots[0].pos),
    (d) => d.jobs[0].finished--,
    (d) => d.jobs[1].release++,
  ]) {
    const r = structuredClone(pair.trial);
    mutate(r);
    assert.throws(() => audit(r));
  }
});
test('48 simulated shifts include low batteries, saturation, outages, complex gates and all policy combinations', () => {
  for (let k = 0; k < 24; k++) {
    const c = makeCase(
      ['regular', 'cut', 'jam', 'surge'][k % 4],
      1093 + k,
      2 + (k % 7),
      20 + k * 2,
      110 + 5 * k,
    );
    if (k % 5 === 2)
      c.incidents.push(...gates.map((_, index) => ({ kind: 'crossing', index, start: 32, duration: 301 })));
    const names = Object.keys(policies);
    const p = compare(c, names[k % 3], names[Math.floor(k / 3) % 3], k * 17);
    for (const r of [p.base, p.trial]) {
      assert.equal(audit(r).samples, c.fleet * (horizon + 1));
      assert.equal(summary(r).faults, 0);
    }
  }
});
