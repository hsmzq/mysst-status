// Semak setiap laman, kemas kini data/status.json, dan hantar notifikasi bila status berubah.
// Tiada pakej luar diperlukan (Node 20+).
import { readFile, writeFile } from 'node:fs/promises';

const ROOT = new URL('..', import.meta.url);
const CONFIG = JSON.parse(await readFile(new URL(process.env.SITES_FILE || 'sites.json', ROOT), 'utf8'));
const STATUS_FILE = new URL(process.env.STATUS_FILE || 'data/status.json', ROOT);
const TIMEOUT = CONFIG.timeoutMs ?? 10000;
const RETRY_DELAY = Number(process.env.RETRY_DELAY_MS ?? 20000);
const RECENT_KEEP_MS = 7 * 24 * 3600 * 1000; // simpan semakan terperinci 7 hari
const DAILY_KEEP = 120;                       // simpan ringkasan harian 120 hari
const INCIDENT_KEEP = 300;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const myDate = (t) => new Date(t + 8 * 3600 * 1000).toISOString().slice(0, 10); // tarikh waktu Malaysia

async function probe(url) {
  const start = Date.now();
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MySST-Uptime-Monitor)' },
    });
    await res.arrayBuffer(); // pastikan seluruh halaman dimuat dalam had masa
    const ms = Date.now() - start;
    if (res.status >= 400) return { up: false, ms, code: res.status, reason: `Ralat HTTP ${res.status}` };
    return { up: true, ms, code: res.status };
  } catch (e) {
    const ms = Date.now() - start;
    if (e.name === 'TimeoutError' || e.name === 'AbortError')
      return { up: false, ms, code: null, reason: `Terlalu lambat (lebih ${TIMEOUT / 1000} saat)` };
    const cause = e.cause?.code || e.cause?.message || e.message;
    if (/CERT|SIGNATURE|SSL|TLS/i.test(String(cause)))
      return { up: false, ms, code: null, reason: `Masalah sijil SSL (${cause})` };
    return { up: false, ms, code: null, reason: `Tidak dapat dicapai (${cause})` };
  }
}

async function checkSite(url) {
  let r = await probe(url);
  if (!r.up && RETRY_DELAY >= 0) {
    // Cuba sekali lagi untuk elak amaran palsu
    await sleep(RETRY_DELAY);
    const r2 = await probe(url);
    if (r2.up) r = r2;
  }
  return r;
}

async function notify(title, message, isDown) {
  const tasks = [];
  const topic = process.env.NTFY_TOPIC;
  if (topic) {
    const server = (process.env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/$/, '');
    tasks.push(
      fetch(server, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic,
          title,
          message,
          priority: isDown ? 5 : 3,
          ...(process.env.DASHBOARD_URL ? { click: process.env.DASHBOARD_URL } : {}),
        }),
      }).then((r) => console.log(`ntfy: ${r.status}`)),
    );
  }
  const tgToken = process.env.TELEGRAM_BOT_TOKEN, tgChat = process.env.TELEGRAM_CHAT_ID;
  if (tgToken && tgChat) {
    tasks.push(
      fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tgChat, text: `${title}\n${message}` }),
      }).then((r) => console.log(`telegram: ${r.status}`)),
    );
  }
  if (!tasks.length) console.log('Tiada saluran notifikasi ditetapkan (NTFY_TOPIC / TELEGRAM_*).');
  const results = await Promise.allSettled(tasks);
  results.filter((x) => x.status === 'rejected').forEach((x) => console.error('Notifikasi gagal:', x.reason));
}

function fmtDuration(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'kurang 1 minit';
  if (m < 60) return `${m} minit`;
  const h = Math.floor(m / 60);
  return `${h} jam ${m % 60} minit`;
}

function fmtTime(t) {
  return new Date(t).toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium', timeStyle: 'short' });
}

let status;
try {
  status = JSON.parse(await readFile(STATUS_FILE, 'utf8'));
} catch {
  status = { sites: {} };
}

const now = Date.now();
const results = await Promise.all(CONFIG.sites.map((s) => checkSite(s.url)));

for (const [i, site] of CONFIG.sites.entries()) {
  const r = results[i];
  const s = (status.sites[site.id] ??= { recent: [], daily: {}, incidents: [] });
  s.name = site.name;
  s.url = site.url;

  // Kira masa sejak semakan terakhir (dihadkan 15 minit supaya jurang besar tidak dikira)
  const prev = s.lastCheck ? Math.min(now - s.lastCheck, 15 * 60000) : 0;
  const day = (s.daily[myDate(now)] ??= { checks: 0, up: 0, downMs: 0, msTotal: 0 });
  day.checks++;
  if (r.up) { day.up++; day.msTotal += r.ms; }
  else if (s.state === 'down') day.downMs += prev;

  s.recent.push({ t: now, up: r.up, ms: r.ms, code: r.code, ...(r.reason ? { reason: r.reason } : {}) });
  s.recent = s.recent.filter((x) => now - x.t <= RECENT_KEEP_MS);
  const days = Object.keys(s.daily).sort();
  for (const d of days.slice(0, Math.max(0, days.length - DAILY_KEEP))) delete s.daily[d];

  const was = s.state;
  const nowState = r.up ? 'up' : 'down';
  if (was !== 'down' && nowState === 'down') {
    s.incidents.unshift({ start: now, end: null, reason: r.reason });
    s.incidents = s.incidents.slice(0, INCIDENT_KEEP);
    if (was) await notify(`🔴 ${site.name} DOWN`, `${r.reason}\nMasa: ${fmtTime(now)}\n${site.url}`, true);
  } else if (was === 'down' && nowState === 'up') {
    const inc = s.incidents.find((x) => x.end === null);
    if (inc) inc.end = now;
    const dur = inc ? fmtDuration(now - inc.start) : '';
    await notify(`🟢 ${site.name} pulih`, `Laman kembali normal${dur ? ` selepas ${dur}` : ''}.\nMasa: ${fmtTime(now)}\n${site.url}`, false);
  }
  s.state = nowState;
  s.lastCheck = now;
  s.lastResult = r;
  console.log(`${site.name}: ${nowState.toUpperCase()} ${r.code ?? ''} ${r.ms}ms ${r.reason ?? ''}`);
}

// Buang laman yang tidak lagi dalam sites.json
for (const id of Object.keys(status.sites)) if (!CONFIG.sites.some((s) => s.id === id)) delete status.sites[id];
status.order = CONFIG.sites.map((s) => s.id);
status.updated = now;
status.timeoutMs = TIMEOUT;
await writeFile(STATUS_FILE, JSON.stringify(status));
