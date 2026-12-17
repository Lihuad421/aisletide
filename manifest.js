import { racks, packs, gates, packName, gateName } from './floor.js';
export const policies = { fifo: '先到先派', due: '交期优先', flow: '弹性分流' };
export const scenarios = { regular: '常规班次', cut: '北侧检修', surge: '紧急波次', jam: '复核台停线' };
export const seconds = 5;
export const horizon = 420;
export const csvHeader = 'id,release,due,rack,station,tier,flex';
export function expect(ok, message) {
  if (!ok) throw Error(message);
}
export function integer(v, min, max, label) {
  expect(Number.isSafeInteger(v) && v >= min && v <= max, label + ' 应为 ' + min + '–' + max + ' 的整数');
}
function shape(x, keys, msg) {
  expect(
    x &&
      typeof x === 'object' &&
      !Array.isArray(x) &&
      keys.every((k) => Object.hasOwn(x, k)) &&
      keys.length === Object.keys(x).length,
    msg + '字段不匹配',
  );
}
export function checkOrders(rows) {
  expect(Array.isArray(rows) && rows.length > 0 && rows.length <= 160, '每班需要 1–160 条搬运任务');
  const ids = new Set();
  for (const [i, r] of rows.entries()) {
    const label = '第 ' + (i + 1) + ' 单';
    shape(r, ['id', 'release', 'due', 'rack', 'station', 'tier', 'flex'], label);
    expect(
      typeof r.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(r.id),
      label + ' 编号格式有误',
    );
    expect(!ids.has(r.id), '编号重复 ' + r.id);
    ids.add(r.id);
    integer(r.release, 0, horizon - 1, label + ' 下发步');
    integer(r.due, r.release + 1, horizon, label + ' 交期');
    integer(r.rack, 0, racks.length - 1, label + ' 货架');
    integer(r.station, 0, packs.length - 1, label + ' 复核台');
    expect(['EXP', 'REG'].includes(r.tier), label + ' 等级应为 EXP 或 REG');
    expect(typeof r.flex === 'boolean', label + ' 改道标记无效');
  }
  return rows;
}
export function checkIncident(x) {
  shape(x, ['kind', 'index', 'start', 'duration'], '事件');
  expect(['crossing', 'station'].includes(x.kind), '事件类型有误');
  integer(x.index, 0, (x.kind === 'station' ? packs : gates).length - 1, '区域');
  integer(x.start, 0, horizon - 1, '事件开始步');
  integer(x.duration, 1, horizon - x.start, '事件持续时长');
  return x;
}
export const incidentText = (x) =>
  (x.kind === 'station' ? packName(x.index) + ' 停线' : gateName(x.index) + ' 封闭') +
  ' · ' +
  x.start +
  '–' +
  (x.start + x.duration);
export function validate(input) {
  shape(input, ['format', 'seed', 'scenario', 'fleet', 'orders', 'incidents', 'battery'], '班次');
  expect(input.format === 'aisletide/1', '不支持的班次版本');
  integer(input.seed, 1, 999999, '种子');
  expect(input.scenario === 'imported' || Object.hasOwn(scenarios, input.scenario), '未知场景');
  integer(input.fleet, 2, 8, '车辆数');
  integer(input.battery, 110, 260, '电池容量');
  checkOrders(input.orders);
  expect(Array.isArray(input.incidents) && input.incidents.length <= 12, '最多添加 12 个事件');
  input.incidents.forEach(checkIncident);
  return structuredClone(input);
}
export function makeCase(scenario = 'jam', seed = 73, fleet = 6, count = 42, battery = 158) {
  expect(Object.hasOwn(scenarios, scenario), '未知预置场景');
  integer(count, 8, 120, '任务数');
  integer(seed, 1, 999999, '种子');
  let rng = seed;
  const rnd = (n) => {
    rng = (rng * 48271) % 2147483647;
    return Math.floor((rng * n) / 2147483647);
  };
  const orders = Array.from({ length: count }, (_, i) => {
    const burst = scenario === 'surge' && i % 4 === 0;
    const release = i < fleet ? 0 : burst ? 102 + rnd(12) : 5 + rnd(298);
    const tier = burst || rnd(9) < 2 ? 'EXP' : 'REG';
    const station = rnd(10) < 4 ? 1 : rnd(4);
    return {
      id: 'W' + String(i + 1).padStart(3, '0'),
      release,
      due: release + (tier === 'EXP' ? 40 + rnd(24) : 70 + rnd(43)),
      rack: rnd(12),
      station,
      tier,
      flex: rnd(5) !== 0,
    };
  }).sort((a, b) => a.release - b.release || a.id.localeCompare(b.id, 'en'));
  const incidents =
    scenario === 'jam'
      ? [{ kind: 'station', index: 1, start: 100, duration: 95 }]
      : scenario === 'cut'
        ? [
            { kind: 'crossing', index: 0, start: 92, duration: 116 },
            { kind: 'crossing', index: 2, start: 138, duration: 96 },
          ]
        : [];
  return validate({ format: 'aisletide/1', seed, scenario, fleet, battery, orders, incidents });
}
function parseNatural(text) {
  return /^(0|[1-9][0-9]*)$/.test(text) ? Number(text) : NaN;
}
export function parseCSV(text) {
  expect(typeof text === 'string' && text.length <= 70000, 'CSV 过大');
  const rows = text
    .trim()
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/);
  expect(rows.shift()?.trim() === csvHeader, '请保留表头 ' + csvHeader);
  const data = rows
    .filter((row) => row.trim())
    .map((row, i) => {
      const cols = row.split(',').map((x) => x.trim());
      expect(
        cols.length === 7 && ['0', '1'].includes(cols[6]),
        '第 ' + (i + 1) + ' 条需含七列，flex 取 0 或 1',
      );
      const [id, release, due, rack, station, tier, flex] = cols;
      return {
        id,
        release: parseNatural(release),
        due: parseNatural(due),
        rack: racks.findIndex((r) => r.name === rack),
        station: packs.findIndex((_, j) => packName(j) === station),
        tier,
        flex: flex === '1',
      };
    });
  return checkOrders(data);
}
export function orderCSV(orders) {
  checkOrders(orders);
  return (
    [
      csvHeader,
      ...orders.map((r) =>
        [r.id, r.release, r.due, racks[r.rack].name, packName(r.station), r.tier, +r.flex].join(','),
      ),
    ].join('\n') + '\n'
  );
}
export function formatTime(step) {
  return (
    String(Math.floor((step * seconds) / 60)).padStart(2, '0') +
    ':' +
    String((step * seconds) % 60).padStart(2, '0')
  );
}
