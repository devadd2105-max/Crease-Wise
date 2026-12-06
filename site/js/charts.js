// Hand-rolled SVG charts: one axis, thin marks, hover tooltips, table and image export.
import { h, download, toCSV, fmt } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const colour = (i) => `var(--s${(i % 8) + 1})`;

function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
  el.append(...kids.flat().filter((x) => x != null));
  return el;
}

function ticks(min, max, n = 5) {
  if (min === max) max = min + 1;
  const raw = (max - min) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  const out = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.999; v += step) out.push(+v.toFixed(6));
  return out;
}

function exportPNG(svg, name) {
  const copy = svg.cloneNode(true);
  const src = [svg, ...svg.querySelectorAll('*')], dst = [copy, ...copy.querySelectorAll('*')];
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    for (const p of ['fill', 'stroke', 'stroke-width', 'font-size', 'font-family', 'fill-opacity', 'opacity']) dst[i].style.setProperty(p, cs.getPropertyValue(p));
  });
  const [, , w, ht] = svg.getAttribute('viewBox').split(' ').map(Number);
  copy.setAttribute('width', w * 2); copy.setAttribute('height', ht * 2); copy.setAttribute('xmlns', NS);
  const img = new Image();
  img.onload = () => {
    const c = h('canvas', { width: w * 2, height: ht * 2 + 40 });
    const g = c.getContext('2d');
    g.fillStyle = getComputedStyle(document.body).getPropertyValue('--surface');
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0);
    g.fillStyle = getComputedStyle(document.body).getPropertyValue('--muted');
    g.font = '18px system-ui';
    g.fillText(`${name} | CreaseWise | data: Cricsheet`, 16, ht * 2 + 26);
    c.toBlob((blob) => { const url = URL.createObjectURL(blob); const a = h('a', { href: url, download: `${name}.png` }); document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url); });
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
}

function frame(name, svg, series, rows) {
  const tip = h('div', { class: 'tip' });
  const tableHost = h('div', { class: 'scroll' });
  const fig = h('figure', {},
    series.length > 1 ? h('div', { class: 'legend' }, series.map((x, i) => h('span', {}, h('span', { class: 'swatch', style: `background:${x.colour || colour(i)}` }), x.name))) : null,
    svg, tip,
    h('div', { class: 'tools' },
      h('button', { onclick: () => {
        if (tableHost.firstChild) { tableHost.replaceChildren(); return; }
        tableHost.append(h('table', {}, h('tbody', {}, rows.map((r, i) => h('tr', {}, r.map((v) => h(i ? 'td' : 'th', {}, v ?? '–')))))));
      } }, 'Table'),
      h('button', { onclick: () => download(`${name}.csv`, toCSV(rows)) }, 'CSV'),
      h('button', { onclick: () => exportPNG(svg, name) }, 'PNG')),
    tableHost);
  fig.show = (event, lines) => {
    const box = fig.getBoundingClientRect();
    tip.replaceChildren(...lines.map((l) => h('div', {}, l)));
    tip.style.display = 'block';
    const x = event.clientX - box.left;
    tip.style.left = `${Math.max(0, x > box.width / 2 ? x - tip.offsetWidth - 12 : x + 12)}px`;
    tip.style.top = `${event.clientY - box.top + 12}px`;
  };
  fig.hide = () => { tip.style.display = 'none'; };
  return fig;
}

const W = 640, H = 280, M = { l: 44, r: 14, t: 10, b: 34 };

function axes(svg, yt, y, xLabel, yLabel) {
  for (const v of yt) {
    svg.append(s('line', { x1: M.l, x2: W - M.r, y1: y(v), y2: y(v), style: 'stroke:var(--grid)' }),
      s('text', { x: M.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, String(v)));
  }
  if (xLabel) svg.append(s('text', { x: (W + M.l) / 2, y: H - 3, 'text-anchor': 'middle' }, xLabel));
  if (yLabel) svg.append(s('text', { x: 10, y: H / 2, 'text-anchor': 'middle', transform: `rotate(-90 10 ${H / 2})` }, yLabel));
}

/** series: [{name, points:[[x,y]], marks:[[x,y,label]], colour}] */
export function lineChart({ name, series, xLabel, yLabel, yDomain, xFmt = (v) => v, yFmt = (v) => fmt(v, Number.isInteger(v) ? 0 : 2), ref }) {
  const all = series.flatMap((x) => x.points);
  if (!all.length) return h('p', { class: 'empty' }, 'Nothing to plot.');
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const yt = ticks(yDomain ? yDomain[0] : Math.min(0, ...ys), yDomain ? yDomain[1] : Math.max(...ys));
  const x = (v) => M.l + ((v - x0) / (x1 - x0 || 1)) * (W - M.l - M.r);
  const y = (v) => H - M.b - ((v - yt[0]) / (yt.at(-1) - yt[0])) * (H - M.t - M.b);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': name });
  axes(svg, yt, y, xLabel, yLabel);
  for (const v of ticks(x0, x1, 8)) if (v >= x0 && v <= x1) svg.append(s('text', { x: x(v), y: H - M.b + 14, 'text-anchor': 'middle' }, String(xFmt(v))));
  if (ref != null) svg.append(s('line', { x1: M.l, x2: W - M.r, y1: y(ref), y2: y(ref), style: 'stroke:var(--axis);stroke-width:1.5' }));
  series.forEach((sr, i) => {
    const c = sr.colour || colour(i);
    svg.append(s('path', { d: sr.points.map((p, k) => `${k ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(''), style: `fill:none;stroke:${c};stroke-width:2;stroke-linejoin:round` }));
    for (const m of sr.marks || []) svg.append(s('circle', { cx: x(m[0]), cy: y(m[1]), r: 4.5, style: `fill:${c};stroke:var(--surface);stroke-width:2` }));
  });
  const cross = s('line', { y1: M.t, y2: H - M.b, style: 'stroke:var(--axis);display:none' });
  svg.append(cross);
  const xvals = [...new Set(xs)].sort((a, b) => a - b);
  const fig = frame(name, svg, series, [[xLabel || 'x', ...series.map((z) => z.name)], ...xvals.map((v) => [xFmt(v), ...series.map((z) => { const p = z.points.find((q) => q[0] === v); return p ? yFmt(p[1]) : ''; })])]);
  svg.addEventListener('pointermove', (e) => {
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const v = xvals.reduce((best, k) => (Math.abs(x(k) - px) < Math.abs(x(best) - px) ? k : best), xvals[0]);
    cross.setAttribute('x1', x(v)); cross.setAttribute('x2', x(v)); cross.style.display = '';
    fig.show(e, [`${xLabel || ''} ${xFmt(v)}`.trim(), ...series.flatMap((z) => {
      const p = z.points.find((q) => q[0] === v);
      if (!p) return [];
      const marks = (z.marks || []).filter((m) => m[0] === v && m[2]).map((m) => m[2]);
      return [`${z.name}: ${yFmt(p[1])}`, ...marks];
    })]);
  });
  svg.addEventListener('pointerleave', () => { cross.style.display = 'none'; fig.hide(); });
  return fig;
}

/** Grouped columns. series: [{name, values:[], colour}] */
export function barChart({ name, categories, series, xLabel, yLabel, yFmt = (v) => fmt(v, Number.isInteger(v) ? 0 : 2), marks }) {
  if (!categories.length) return h('p', { class: 'empty' }, 'Nothing to plot.');
  const max = Math.max(1, ...series.flatMap((z) => z.values.map((v) => v || 0)));
  const min = Math.min(0, ...series.flatMap((z) => z.values.map((v) => v || 0)));
  const yt = ticks(min, max);
  const y = (v) => H - M.b - ((v - yt[0]) / (yt.at(-1) - yt[0])) * (H - M.t - M.b);
  const band = (W - M.l - M.r) / categories.length;
  const bw = Math.min(24, (band * 0.8) / series.length - 2);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': name });
  axes(svg, yt, y, xLabel, yLabel);
  const every = Math.ceil(categories.length / 14);
  const fig = frame(name, svg, series, [[xLabel || 'Category', ...series.map((z) => z.name)], ...categories.map((c, i) => [c, ...series.map((z) => (z.values[i] == null ? '' : yFmt(z.values[i])))])]);
  categories.forEach((cat, i) => {
    const left = M.l + band * i + (band - series.length * (bw + 2)) / 2;
    series.forEach((z, k) => {
      const v = z.values[i];
      if (v == null) return;
      const top = Math.min(y(v), y(0)), ht = Math.abs(y(v) - y(0)), bx = left + k * (bw + 2), r = Math.min(4, bw / 2, ht);
      const d = v >= 0
        ? `M${bx} ${top + ht}V${top + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${top + ht}Z`
        : `M${bx} ${top}V${top + ht - r}q0 ${r} ${r} ${r}h${bw - 2 * r}q${r} 0 ${r} ${-r}V${top}Z`;
      svg.append(s('path', { d, style: `fill:${z.colour || colour(k)}` }));
      const dots = marks?.[k]?.[i] || 0;
      for (let j = 0; j < dots; j++) svg.append(s('circle', { cx: bx + bw / 2, cy: top - 7 - j * 9, r: 4, style: 'fill:var(--ink);stroke:var(--surface);stroke-width:2' }));
    });
    if (i % every === 0) svg.append(s('text', { x: M.l + band * (i + 0.5), y: H - M.b + 14, 'text-anchor': 'middle' }, String(cat)));
    const hit = s('rect', { x: M.l + band * i, y: M.t, width: band, height: H - M.t - M.b, style: 'fill:transparent' });
    hit.addEventListener('pointermove', (e) => fig.show(e, [String(cat), ...series.map((z, k) => `${z.name}: ${z.values[i] == null ? '–' : yFmt(z.values[i])}${marks?.[k]?.[i] ? ` (${marks[k][i]} wkt)` : ''}`)]));
    hit.addEventListener('pointerleave', () => fig.hide());
    svg.append(hit);
  });
  return fig;
}

/** axesDef: [labels]; series: [{name, values 0..100}] (max 3 stays readable) */
export function radarChart({ name, axes: labels, series }) {
  const w = 520, ht = 340, cx = w / 2, cy = ht / 2, R = 120;
  const pt = (i, v) => { const a = (Math.PI * 2 * i) / labels.length - Math.PI / 2; return [cx + Math.cos(a) * R * (v / 100), cy + Math.sin(a) * R * (v / 100)]; };
  const poly = (vals) => vals.map((v, i) => pt(i, v ?? 0).map((n) => n.toFixed(1)).join(',')).join(' ');
  const svg = s('svg', { viewBox: `0 0 ${w} ${ht}`, class: 'chart', role: 'img', 'aria-label': name, style: 'max-width:560px;margin:auto' });
  for (const ring of [25, 50, 75, 100]) svg.append(s('polygon', { points: poly(labels.map(() => ring)), style: 'fill:none;stroke:var(--grid)' }));
  labels.forEach((l, i) => {
    const [x, y] = pt(i, 100), [lx, ly] = pt(i, 118);
    svg.append(s('line', { x1: cx, y1: cy, x2: x, y2: y, style: 'stroke:var(--grid)' }),
      s('text', { x: lx, y: ly + 4, 'text-anchor': Math.abs(lx - cx) < 10 ? 'middle' : lx > cx ? 'start' : 'end' }, l));
  });
  series.forEach((z, i) => {
    svg.append(s('polygon', { points: poly(z.values), style: `fill:${colour(i)};fill-opacity:.1;stroke:${colour(i)};stroke-width:2` }));
    z.values.forEach((v, k) => { const [x, y] = pt(k, v ?? 0); svg.append(s('circle', { cx: x, cy: y, r: 4, style: `fill:${colour(i)};stroke:var(--surface);stroke-width:2` }, s('title', {}, `${z.name}, ${labels[k]}: percentile ${fmt(v, 0)}`))); });
  });
  return frame(name, svg, series, [['Measure', ...series.map((z) => z.name)], ...labels.map((l, i) => [l, ...series.map((z) => fmt(z.values[i], 0))])]);
}
