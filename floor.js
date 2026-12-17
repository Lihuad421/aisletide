/**
 * Synthetic micro-fulfillment floor. One cell is one planning step.
 * Racks block cells. Incidents block crossings, never teleport a robot.
 */
export const WIDTH = 29,
  HEIGHT = 17,
  SIZE = WIDTH * HEIGHT;
export const cell = (x, y) => y * WIDTH + x;
export const xOf = (c) => c % WIDTH,
  yOf = (c) => Math.floor(c / WIDTH);
export const manhattan = (a, b) => Math.abs(xOf(a) - xOf(b)) + Math.abs(yOf(a) - yOf(b));
export const home = Array.from({ length: 8 }, (_, i) => cell(1, 1 + i * 2));
export const packs = [2, 6, 10, 14].map((y) => cell(27, y));
export const racks = [];
for (const y of [2, 7, 12])
  for (const x of [4, 10, 15, 21]) {
    const i = racks.length;
    racks.push({
      name: String.fromCharCode(65 + Math.floor(i / 4)) + ((i % 4) + 1),
      x,
      y,
      w: 4,
      h: 3,
      pick: cell(x + 1, y + 3),
    });
  }
export const gates = [
  {
    label: '北横道',
    links: [
      [20, 5, 21, 5],
      [20, 6, 21, 6],
    ],
  },
  {
    label: '南横道',
    links: [
      [14, 10, 15, 10],
      [14, 11, 15, 11],
    ],
  },
  { label: '中央直道', links: [[14, 8, 14, 9]] },
  {
    label: '出库短廊',
    links: [
      [25, 6, 26, 6],
      [25, 7, 26, 7],
      [25, 8, 26, 8],
      [25, 9, 26, 9],
      [25, 10, 26, 10],
    ],
  },
];
export const packName = (i) => 'P' + (i + 1);
export const robotName = (i) => 'R' + String(i + 1).padStart(2, '0');
export const gateName = (i) => gates[i].label;
const open = new Uint8Array(SIZE);
for (let y = 1; y <= 15; y++) for (let x = 2; x <= 26; x++) open[cell(x, y)] = 1;
for (const r of racks)
  for (let dx = 0; dx < r.w; dx++) for (let dy = 0; dy < r.h; dy++) open[cell(r.x + dx, r.y + dy)] = 0;
for (const c of [...home, ...packs]) open[c] = 1;
export const isFloor = (c) => Number.isInteger(c) && open[c] === 1;
export const floorCells = Array.from({ length: SIZE }, (_, i) => i).filter(isFloor);
export const fixedNeighbors = Array.from({ length: SIZE }, (_, i) =>
  isFloor(i) ? [i + 1, i - WIDTH, i - 1, i + WIDTH].filter(isFloor) : [],
);
const networks = new Map();
export function network(mask = 0) {
  if (networks.has(mask)) return networks.get(mask);
  const adj = fixedNeighbors.map((x) => x.slice());
  for (const [i, g] of gates.entries()) {
    if (!(mask & (1 << i))) continue;
    for (const [x, y, u, v] of g.links) {
      const a = cell(x, y),
        b = cell(u, v);
      adj[a] = adj[a].filter((c) => c !== b);
      adj[b] = adj[b].filter((c) => c !== a);
    }
  }
  // Compute exact hop distance to a goal by one reverse breadth-first pass.
  const fields = new Map();
  function field(goal) {
    if (fields.has(goal)) return fields.get(goal);
    if (!isFloor(goal)) throw Error('目标超出仓库路网');
    const dist = new Int16Array(SIZE).fill(9999),
      q = [goal];
    dist[goal] = 0;
    for (let i = 0; i < q.length; i++)
      for (const next of adj[q[i]])
        if (dist[next] === 9999) {
          dist[next] = dist[q[i]] + 1;
          q.push(next);
        }
    fields.set(goal, dist);
    return dist;
  }
  const net = { adj, dist: (a, b) => field(b)[a], mask };
  networks.set(mask, net);
  return net;
}
export function conditions(incidents, time) {
  let mask = 0,
    paused = 0;
  for (const e of incidents)
    if (e.start <= time && time < e.start + e.duration) {
      if (e.kind === 'crossing') mask |= 1 << e.index;
      if (e.kind === 'station') paused |= 1 << e.index;
    }
  return { mask, paused };
}
