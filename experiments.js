import { makeCase, orderCSV, expect, integer, scenarios } from './manifest.js';
import { validate, horizon } from './manifest.js';
import { benchmark } from './postmortem.js';
export function batch(c, base, trial, at, count = 8) {
  c = validate(c);
  integer(count, 1, 48, '班次数');
  expect(Object.hasOwn(scenarios, c.scenario), '定制任务请使用单班对照，不能将重复回放当成独立样本');
  const reference = makeCase(c.scenario, c.seed, c.fleet, c.orders.length, c.battery);
  expect(
    orderCSV(reference.orders) === orderCSV(c.orders),
    '自定义订单无法按种子生成独立班次，请使用单班对照',
  );
  const seeds = Array.from({ length: count }, (_, i) => ((c.seed + i - 1) % 999999) + 1);
  return benchmark(
    (seed) => {
      const sheet = makeCase(c.scenario, seed, c.fleet, c.orders.length, c.battery);
      sheet.incidents = structuredClone(c.incidents);
      return sheet;
    },
    base,
    trial,
    at,
    seeds,
  );
}
const score = (at, set) => {
  const worst = Math.min(...set.rows.map((x) => x.onTime));
  const pass = set.total.revisit === 0 && set.total.onTime > 0 && worst >= 0;
  return { at, pass, worst, ...set.total };
};
// Timing candidates are fixed in advance. Never replace the pilot using holdout results.
export function pick(rows) {
  return (
    rows
      .filter((r) => r.pass)
      .sort((a, b) => b.worst - a.worst || b.onTime - a.onTime || a.debt - b.debt || a.at - b.at)[0]?.at ??
    null
  );
}
export function timing(input, initial = 'fifo', candidate = 'flow', notify = () => {}) {
  const shift = validate(input);
  const clock = Array.from({ length: horizon / 60 }, (_, i) => i * 60);
  const calibration = clock.map((at, i) => {
    const result = batch(shift, initial, candidate, at);
    notify(i + 1, clock.length + 1);
    return { score: score(at, result), rows: result.rows };
  });
  const selected = pick(calibration.map((x) => x.score));
  let holdout = null;
  if (selected !== null) {
    const seed = ((shift.seed + 7) % 999999) + 1;
    const check = makeCase(shift.scenario, seed, shift.fleet, shift.orders.length, shift.battery);
    check.incidents = structuredClone(shift.incidents);
    const test = batch(check, initial, candidate, selected);
    holdout = { score: score(selected, test), rows: test.rows };
  }
  const decision =
    selected === null
      ? '校准未过，暂不切换'
      : holdout.score.pass
        ? '可进入影子验证'
        : '留出班次未过，保留基线';
  return {
    format: 'aisletide/timing-v1',
    shift,
    initial,
    candidate,
    calibration,
    selected,
    holdout,
    decision,
  };
}
