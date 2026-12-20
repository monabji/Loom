const $ = (selector) => document.querySelector(selector);
const state = { days: 30, data: null };
const number = new Intl.NumberFormat();
const regions = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    return null;
  }
})();

function esc(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function savedKey() {
  try {
    return localStorage.getItem('loom-dashboard-key') || '';
  } catch {
    return '';
  }
}

async function load() {
  const key = savedKey();
  let response;
  try {
    response = await fetch(`/api/stats?days=${state.days}` + (key ? `&key=${encodeURIComponent(key)}` : ''));
  } catch {
    $('#chart').innerHTML = '<p class="empty">Network error. Try again.</p>';
    return;
  }
  if (response.status === 401) {
    $('#key-form').hidden = false;
    return;
  }
  if (!response.ok) {
    $('#chart').innerHTML = '<p class="empty">Could not load statistics.</p>';
    return;
  }
  $('#key-form').hidden = true;
  state.data = await response.json();
  render();
}

function fillDays(rows, days) {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const out = [];
  const today = Date.now();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(today - offset * 86400000).toISOString().slice(0, 10);
    const row = byDay.get(day);
    out.push({ day, views: row?.views || 0, clicks: row?.clicks || 0, visitors: row?.visitors || 0 });
  }
  return out;
}

function renderCards(totals) {
  $('#visitors').textContent = number.format(totals.visitors);
  $('#views').textContent = number.format(totals.views);
  $('#clicks').textContent = number.format(totals.clicks);
  $('#rate').textContent = totals.views ? `${Math.round((totals.clicks / totals.views) * 100)}%` : '0%';
}

function renderChart(daily) {
  const host = $('#chart');
  const days = fillDays(daily, state.days);
  const hasData = days.some((day) => day.views || day.clicks || day.visitors);
  if (!hasData) {
    host.innerHTML = '<p class="empty">No traffic yet in this range. Visit the site and check back.</p>';
    return;
  }

  const width = 1000;
  const height = 280;
  const pad = { top: 14, right: 10, bottom: 26, left: 42 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(1, ...days.map((day) => Math.max(day.views, day.clicks, day.visitors)));
  const slot = innerW / days.length;
  const barW = Math.max(1, Math.min(14, slot * 0.42));
  const y = (value) => pad.top + innerH - (value / max) * innerH;

  const parts = [];
  for (let tick = 0; tick <= 4; tick += 1) {
    const value = (max / 4) * tick;
    parts.push(`<line class="gridline" x1="${pad.left}" x2="${width - pad.right}" y1="${y(value)}" y2="${y(value)}"/>`);
    parts.push(`<text class="axis" x="${pad.left - 6}" y="${y(value) + 3}" text-anchor="end">${number.format(Math.round(value))}</text>`);
  }

  days.forEach((day, index) => {
    const cx = pad.left + slot * index + slot / 2;
    parts.push(
      `<g><title>${day.day}: ${day.views} views, ${day.clicks} clicks, ${day.visitors} visitors</title>` +
        `<rect class="bar-views" x="${cx - barW - 1}" y="${y(day.views)}" width="${barW}" height="${Math.max(0, y(0) - y(day.views))}" rx="1"/>` +
        `<rect class="bar-clicks" x="${cx + 1}" y="${y(day.clicks)}" width="${barW}" height="${Math.max(0, y(0) - y(day.clicks))}" rx="1"/>` +
        `</g>`,
    );
  });

  const points = days.map((day, index) => `${pad.left + slot * index + slot / 2},${y(day.visitors)}`).join(' ');
  parts.push(`<polyline class="line-visitors" points="${points}"/>`);

  const labelEvery = Math.max(1, Math.ceil(days.length / 7));
  days.forEach((day, index) => {
    if (index % labelEvery !== 0 && index !== days.length - 1) return;
    const x = pad.left + slot * index + slot / 2;
    parts.push(`<text class="axis" x="${x}" y="${height - 6}" text-anchor="middle">${day.day.slice(5)}</text>`);
  });

  host.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily pageviews, clicks, and visitors">${parts.join('')}</svg>`;
}

function renderTable(host, rows, { label, empty, extra = [] }) {
  if (!rows.length) {
    host.innerHTML = `<p class="empty">${esc(empty)}</p>`;
    return;
  }
  const max = Math.max(...rows.map((row) => row.n));
  host.innerHTML = rows
    .map(
      (row) =>
        `<div class="row"><span class="label" title="${esc(label(row))}">${esc(label(row))}</span>` +
        `<span class="num">${number.format(row.n)}</span>` +
        `<span class="bar"><i style="width:${Math.max(2, (row.n / max) * 100)}%"></i></span></div>`,
    )
    .join('');
}

function render() {
  const { totals, daily, pages, targets, sources, countries } = state.data;
  renderCards(totals);
  renderChart(daily);
  renderTable($('#pages'), pages, { label: (row) => row.path || '/', empty: 'No pageviews yet.' });
  renderTable($('#targets'), targets, { label: (row) => row.target || '(unlabeled)', empty: 'No clicks yet.' });
  const direct = totals.views - sources.reduce((sum, row) => sum + row.n, 0);
  const sourceRows = direct > 0 ? [...sources, { referrer: 'Direct / no referrer', n: direct }] : sources;
  renderTable($('#sources'), sourceRows, { label: (row) => row.referrer, empty: 'No referrers yet.' });
  renderTable($('#countries'), countries, {
    label: (row) => (regions?.of(row.country) || row.country),
    empty: 'No country data yet.',
  });
}

document.querySelectorAll('.range button').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.range button').forEach((other) => other.classList.toggle('on', other === button));
    state.days = Number(button.dataset.days);
    load();
  });
});

$('#refresh').addEventListener('click', load);

$('#key-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const value = $('#key').value.trim();
  try {
    localStorage.setItem('loom-dashboard-key', value);
  } catch {}
  load();
});

load();
setInterval(load, 60000);
