import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { makeCase, horizon } from './manifest.js';
import { batch, timing, pick } from './experiments.js';
import { compare, simulate } from './engine.js';
import { review, traceCSV, dossier, deltas } from './postmortem.js';

const go = (...args) =>
  spawnSync(process.execPath, ['cli.js', ...args], {
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    encoding: 'utf8',
  });
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'tide-shift-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
  return dir;
}
test('a report round-trips through the verifier. One changed KPI breaks it', (t) => {
  const dir = folder(t),
    path = join(dir, 'test.json');
  const result = go('report');
  assert.equal(result.status, 0);
  const doc = JSON.parse(result.stdout);
  writeFileSync(path, result.stdout);
  assert.equal(go('verify', '--input', path).status, 0);
  doc.review.b.done++;
  writeFileSync(path, JSON.stringify(doc));
  assert.equal(go('verify', '--input', path).status, 1);
});
test('sample JSON loads, a custom CSV has no implicit stoppage, invalid options fail cleanly', (t) => {
  const dir = folder(t),
    file = join(dir, 'a.csv'),
    json = join(dir, 'schema.json');
  writeFileSync(file, go('orders', '--jobs', '22').stdout);
  writeFileSync(json, go('sample').stdout);
  const report = JSON.parse(go('report', '--input', file).stdout);
  assert.equal(report.shift.orders.length, 22);
  assert.deepEqual(report.shift.incidents, []);
  assert.deepEqual(JSON.parse(go('compare', '--input', json).stdout), review(compare(makeCase())));
  assert.equal(go('bench', '--input', file).status, 1);
  assert.equal(go('sample', '--fleet', '0').status, 1);
  assert.equal(go('compare', '--trial', 'missing').status, 1);
});
test('exported CSV has one unique sample per robot and tick, including initial frame', () => {
  const r = simulate(makeCase('regular', 14, 8, 64));
  const lines = traceCSV(r).trim().split('\n').slice(1);
  const keys = new Set(lines.map((l) => l.split(',').slice(0, 2).join(':')));
  assert.equal(lines.length, 8 * (horizon + 1));
  assert.equal(keys.size, lines.length);
});
test('eight shifts: all improve on-time count but one exceeds the wait guardrail', () => {
  const result = batch(makeCase(), 'fifo', 'flow', 100);
  assert.deepEqual(result.total, {
    improved: 8,
    revisit: 1,
    checks: 40416,
    onTime: 68,
    debt: -5023,
    travel: -30,
    urgent: -13,
  });
  assert.equal(result.rows.find((r) => r.veto.length).seed, 77);
  assert.equal(result.rows[4].parked, 44);
});
test('selection is lexicographic, uses the worst shift first and rejects all-veto sets', () => {
  const losing = { at: 120, pass: false, worst: 9, onTime: 87, debt: -120 };
  assert.equal(pick([losing]), null);
  const a = { at: 60, pass: true, worst: 6, onTime: 64, debt: -100 };
  const b = { at: 0, pass: true, worst: 7, onTime: 59, debt: -56 };
  assert.equal(pick([losing, a, b]), 0);
  assert.equal(pick([a, { ...a, at: 0 }]), 0);
});
test('holdout can veto an apparently successful calibration and exposes the single lost rush order', (t) => {
  const audit = timing(makeCase());
  assert.equal(audit.selected, 0);
  assert.equal(audit.calibration.length, 7);
  assert.equal(audit.calibration[0].score.onTime, 103);
  assert.equal(audit.holdout.score.onTime, 109);
  assert.equal(audit.holdout.score.pass, false);
  assert.deepEqual(audit.holdout.rows.find((r) => r.seed === 82).rushLost, ['W001']);
  assert.equal(new Set([...audit.calibration[0].rows, ...audit.holdout.rows].map((r) => r.seed)).size, 16);
  const path = join(folder(t), 'timing.json');
  writeFileSync(path, JSON.stringify(audit));
  assert.equal(go('verify', '--input', path).status, 0);
});
test('never label copied custom orders as eight independent workloads', () => {
  const c = makeCase();
  c.orders[0].id = 'CUSTOM';
  assert.throws(() => batch(c, 'fifo', 'due', 90));
  assert.throws(() => batch({ ...c, scenario: 'imported' }, 'fifo', 'due', 90));
});
test('all on-time differences reconcile to paired gains minus paired losses', () => {
  for (const seed of [2, 12, 27, 41, 92, 107]) {
    const p = compare(makeCase('surge', seed, 5, 49), 'due', 'flow', 155);
    const { gains, losses, a, b } = review(p);
    assert.equal(gains.length - losses.length, b.onTime - a.onTime);
    assert.equal(
      deltas(p).reduce((n, x) => n + x.penalty, 0),
      b.debt - a.debt,
    );
  }
});
