import { readFileSync } from 'node:fs';
import { makeCase, orderCSV, parseCSV, validate, horizon, expect } from './manifest.js';
import { simulate, compare } from './engine.js';
import { dossier, audit, traceCSV, review } from './postmortem.js';
import { batch, timing } from './experiments.js';
import { isDeepStrictEqual } from 'node:util';
import { parseArgs } from 'node:util';

const help = `AisleTide • Node.js 22+
  node cli.js [compare|trace|sample|orders|report|bench|timing|verify] [options]
  --input shift.json | orders.csv | report.json (verify only)
  --scenario jam|regular|cut|surge  --seed 73 --fleet 6 --jobs 42 --battery 158
  --base fifo --trial flow --at 100 --runs 8
  --side base|trial (trace only)
Writes UTF-8 JSON or CSV to stdout. Does not connect to real equipment.`;
try {
  const {
    values: v,
    positionals: [cmd = 'compare', ...extra],
  } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(
        [
          'input',
          'scenario',
          'seed',
          'fleet',
          'jobs',
          'battery',
          'base',
          'trial',
          'at',
          'runs',
          'side',
        ].map((k) => [k, { type: 'string' }]),
      ),
      help: { type: 'boolean' },
    },
  });
  if (v.help) {
    console.log(help);
    process.exit(0);
  }
  expect(!extra.length, '多余的位置参数');
  const show = (data) => console.log(JSON.stringify(data, null, 2));
  const load = (path) => {
    const source = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
    expect(source.length < 1500000, '文件过大');
    return source;
  };
  if (cmd === 'verify') {
    expect(v.input, '请用 --input 提供报告路径');
    const report = JSON.parse(load(v.input));
    if (report.format === 'aisletide/timing-v1') {
      const verified = timing(report.shift, report.initial, report.candidate);
      expect(isDeepStrictEqual(verified, report), '选时报告与重放不符');
      show({ ok: true, selected: verified.selected, decision: verified.decision });
    } else {
      expect(report.format === 'aisletide/report-v1', '报告格式有误');
      const verified = dossier(compare(report.shift, report.initial, report.candidate, report.fork));
      expect(isDeepStrictEqual(verified, report), '报告与重放不符');
      show({ ok: true, orders: verified.outcomes.length, decision: verified.review.decision });
    }
  } else {
    const base = v.base ?? 'fifo',
      trial = v.trial ?? 'flow',
      at = Number(v.at ?? 100);
    const config = () =>
      makeCase(
        v.scenario ?? 'jam',
        Number(v.seed ?? 73),
        Number(v.fleet ?? 6),
        Number(v.jobs ?? 42),
        Number(v.battery ?? 158),
      );
    const sheet = v.input
      ? v.input.toLowerCase().endsWith('.csv')
        ? validate({ ...config(), orders: parseCSV(load(v.input)), scenario: 'imported', incidents: [] })
        : validate(JSON.parse(load(v.input)))
      : config();
    if (cmd === 'sample') show(sheet);
    else if (cmd === 'orders') process.stdout.write(orderCSV(sheet.orders));
    else if (cmd === 'timing') show(timing(sheet, base, trial));
    else if (cmd === 'bench') show(batch(sheet, base, trial, at, Number(v.runs ?? 8)));
    else if (cmd === 'trace') {
      expect(!v.side || ['base', 'trial'].includes(v.side), 'side 取值应为 base 或 trial');
      const run = simulate(sheet, base, v.side === 'base' ? null : { at, mode: trial });
      audit(run);
      process.stdout.write(traceCSV(run));
    } else if (cmd === 'compare' || cmd === 'report') {
      const pair = compare(sheet, base, trial, at);
      show(cmd === 'report' ? dossier(pair) : review(pair));
    } else throw Error(help);
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
