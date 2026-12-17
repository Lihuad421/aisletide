import {
  xOf,
  yOf,
  home,
  racks,
  packs,
  gates,
  robotName,
  packName,
  WIDTH,
  HEIGHT,
  floorCells,
} from './floor.js';
import { heat } from './postmortem.js';
import { horizon } from './manifest.js';
const GRID = 32,
  W = GRID * WIDTH,
  H = GRID * HEIGHT;
const X = (c) => xOf(c) * GRID + 16;
const Y = (c) => yOf(c) * GRID + 16;
const at = (c) => `translate(${X(c)} ${Y(c)})`;
const pt = (c) => X(c) + ',' + Y(c);
const palette = ['#51e5d4', '#ffd06d', '#93bdff', '#fa9b82', '#c7a6ff', '#b5ec70', '#ec8dc7', '#efe6ac'];
export const color = (i) => palette[i];
const slash = `<pattern id="stripe" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="3" height="6" fill="#fc6b52" opacity=".26"/></pattern>`;
function shelving({ name, x, y, pick }, i) {
  const bays = Array.from({ length: 12 }, (_, j) => {
    const px = (j % 4) * 30 + 4,
      py = Math.floor(j / 4) * 27 + 4;
    const tint = ['#465868', '#597085', '#354656', '#486072'][(j * 3 + i * 7) % 4];
    return `<g transform="translate(${px} ${py})"><rect width="27" height="23" rx="2" fill="${tint}"/><path d="M2 2h23M4 18h9m-9-3h6" stroke="#b5cada" opacity=".28" stroke-width="1.5"/><rect x="19" y="9" width="5" height="9" rx="1" fill="#92a8b9" opacity=".36"/></g>`;
  }).join('');
  return `<g transform="translate(${x * GRID + 2} ${y * GRID + 2})"><rect width="124" height="92" y="2" rx="4" fill="#06101c"/>
 <rect width="124" height="90" rx="4" fill="#2d4150" stroke="#4d6373"/>
 <rect width="124" height="84" rx="4" fill="#253849" stroke="#657988"/>
 ${bays}<path d="M4 87h116" stroke="#7890a2" opacity=".4"/><rect x="42" y="30" width="40" height="24" rx="3" fill="#0f2132" stroke="#738694"/>
 <text x="62" y="47" fill="#d7e3ee" text-anchor="middle" font-size="14" font-weight="700">${name}</text></g>
 <g transform="${at(pick)}"><path d="M-9 -6v11h18V-6" stroke="#7895a8" stroke-width="1.5" stroke-dasharray="4 2" fill="none"/><path d="M-4 -5h8L0 0Z" fill="#9eafbe"/></g>`;
}
export function floorMap(input) {
  const slots = floorCells
    .map((c) => `<rect x="${X(c) - 15}" y="${Y(c) - 15}" width="30" height="30" rx="2" fill="#1b3040"/>`)
    .join('');
  const docks = home
    .slice(0, input.fleet)
    .map(
      (c, i) => `<g transform="${at(c)}">
 <rect x="-14" y="-14" width="28" height="28" rx="4" stroke="#487d77" fill="#143e41"/>
 <path d="M-1 -10L-7 2H0L-2 10 7 -3H1L4 -10Z" fill="#67c6aa"/><text x="-29" y="4" text-anchor="middle" font-size="11" fill="#79aaad">${String(i + 1).padStart(2, '0')}</text></g>`,
    )
    .join('');
  const marks = packs
    .map(
      (
        p,
        i,
      ) => `<g transform="${at(p)}"><rect x="-14" y="-14" width="31" height="28" rx="4" stroke="#efb958" fill="#58432e"/>
 <path d="M-9 -6h16m-16 6h16m-16 6h16" stroke="#cca36a" stroke-width="2.2"/>
 <text x="32" y="5" text-anchor="middle" font-weight="700" fill="#ffd28a" font-size="14">${packName(i)}</text></g>`,
    )
    .join('');
  return `<svg id="floor" viewBox="0 0 ${W} ${H}" role="img" aria-label="仓库俯视图。左侧补能，中部十二个货架，右侧四个复核台。" xmlns="http://www.w3.org/2000/svg">
 <defs>${slash}<radialGradient id="pool"><stop stop-color="#294459"/><stop offset="1" stop-color="#0d1e2c"/></radialGradient></defs>
 <rect width="${W}" height="${H}" fill="url(#pool)"/>
 <g font-family="Consolas,monospace">
 ${slots}<g stroke="#7493a7" stroke-dasharray="6 8" opacity=".55" fill="none"><path d="M81 192H847M81 352H847M96 35V510M832 35V510"/></g>
 ${racks.map(shelving).join('')} ${docks} ${marks}
 <g font-size="12" fill="#8ca6bc" font-weight="600" letter-spacing="2"><text x="22" y="22">CHARGE</text><text x="836" y="22">PACK</text>
 ${[0, 1, 2, 3].map((i) => `<text x="${[164, 356, 515, 708][i]}" y="21">ZONE 0${i + 1}</text>`).join('')}</g>
 <g id="geometry"></g><g id="vehicles"></g></g>
 </svg>`;
}
function closures(frame) {
  const blocked = gates
    .map((g, i) =>
      frame.mask & (1 << i)
        ? g.links
            .map(([x, y, u, v]) => {
              const nx = (x + u + 1) * 16,
                ny = (y + v + 1) * 16;
              return `<g transform="translate(${nx} ${ny}) rotate(${y === v ? 0 : 90})"><rect x="-5" y="-15" width="10" height="30" fill="#5a292e" stroke="#ff8968"/><path d="M-4 -8l8-5M-4 1l8-5M-4 10l8-5" stroke-width="3" stroke="#ffb07e"/></g>`;
            })
            .join('')
        : '',
    )
    .join('');
  const stops = packs
    .map((p, i) =>
      frame.paused & (1 << i)
        ? `<g transform="${at(p)}">
 <rect x="-16" y="-16" width="60" height="32" rx="4" fill="url(#stripe)" stroke="#ff7b65" stroke-width="2"/>
 <rect x="-15" y="-14" width="33" height="28" fill="#7a383a" rx="3"/><path d="M-5 -6l12 12M7 -6L-5 6" stroke="#ffbca2" stroke-width="4"/></g>`
        : '',
    )
    .join('');
  return blocked + stops;
}
function car(r, i, selected) {
  const tag = String(i + 1).padStart(2, '0'),
    primary = color(i);
  return `<g data-robot="${i}" class="car" transform="${at(r.pos)}">
 <title>${robotName(i)} · ${r.power} 电量</title>
 ${selected ? `<circle r="19" fill="none" stroke="#fff" stroke-dasharray="5 3" stroke-width="1.6"/>` : ''}
 <rect x="-14" y="-12" width="28" height="27" rx="6" fill="#070c14"/>
 <path d="M-12 -8V8M12 -8V8" stroke="#16222b" stroke-width="5"/>
 <rect x="-12.5" y="-13" width="25" height="24" rx="6" fill="${primary}" stroke="#091c29" stroke-width="1.3"/>
 <rect x="-6" y="-12" width="12" height="2.7" fill="#102636" rx="1"/>
 <text x="0" y="5" font-weight="800" text-anchor="middle" font-size="14" fill="#102433">${tag}</text>
 ${['deliver', 'unload'].includes(r.mode) ? '<rect x="-6" y="9" width="12" height="5" rx="1" fill="#fff4da" stroke="#0a1620"/>' : ''}</g>`;
}
export function geometry(run, t, selected, layer) {
  const frame = run.frames[t],
    r = frame.robots[selected];
  const heatmap =
    layer === 'heat'
      ? heat(run, t)
          .map(
            ([pos, value]) =>
              `<g transform="${at(pos)}"><rect x="-15" y="-15" height="30" width="30" rx="3" fill="#ff643a" opacity="${Math.min(0.92, 0.18 + 0.11 * value)}"/><text fill="white" text-anchor="middle" font-size="12" y="5">${value}</text></g>`,
          )
          .join('')
      : '';
  const history = run.frames.slice(Math.max(0, t - 18), t + 1).map((x) => pt(x.robots[selected].pos));
  const future = run.frames.slice(t, Math.min(horizon + 1, t + 13)).map((x) => pt(x.robots[selected].pos));
  const paths =
    layer === 'path'
      ? `<polyline points="${history.join(' ')}" stroke="${color(selected)}" stroke-width="4" opacity=".55" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
 <polyline points="${future.join(' ')}" stroke="#e3fff8" stroke-width="2.5" stroke-dasharray="5 6" fill="none"/>
 ${r.goal === null ? '' : `<g transform="${at(r.goal)}"><rect x="-13" y="-13" width="26" height="26" rx="3" fill="none" stroke="${color(selected)}" stroke-width="2"/><circle r="4" fill="${color(selected)}"/></g>`}`
      : '';
  return heatmap + paths + closures(frame);
}
export const fleetSVG = (f, id) => f.robots.map((r, i) => car(r, i, id === i)).join('');
export function tween(run, t, fraction, elements) {
  const u = fraction * fraction * (3 - 2 * fraction);
  if (t >= horizon) return;
  for (const r of run.frames[t].robots) {
    const v = run.frames[t + 1].robots[r.i];
    const x = X(r.pos) * (1 - u) + X(v.pos) * u,
      y = Y(r.pos) * (1 - u) + Y(v.pos) * u;
    elements[r.i]?.setAttribute('transform', `translate(${x} ${y})`);
  }
}
