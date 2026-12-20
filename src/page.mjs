export const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Virtual WLED</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; background:#0b0b0d; color:#e7e7ea; font:14px/1.5 ui-sans-serif,system-ui,-apple-system,sans-serif; padding:24px; }
  h1 { font-size:15px; font-weight:600; margin:0 0 2px; letter-spacing:-0.01em; }
  h2 { font-size:12px; font-weight:600; margin:22px 0 8px; color:#8b8b93; text-transform:uppercase; letter-spacing:0.04em; }
  .sub { color:#8b8b93; font-size:12px; margin-bottom:20px; }
  .strip { display:flex; flex-wrap:wrap; gap:2px; padding:14px; background:#151518; border-radius:10px; border:1px solid #232329; }
  .px { width:12px; height:22px; border-radius:2px; background:#000; box-shadow:none; }
  .banner { margin:16px 0 0; padding:11px 14px; border-radius:8px; font-size:13px; display:none; }
  .banner.dark { display:block; background:#2a1d0b; border:1px solid #6b4a12; color:#f0c775; }
  .banner.lit { display:block; background:#0e2418; border:1px solid #1d5537; color:#7fe0ac; }
  .meta { margin-top:16px; color:#8b8b93; font-size:12px; display:flex; gap:20px; flex-wrap:wrap; }
  .meta b { color:#e7e7ea; font-weight:500; }
  table { border-collapse:collapse; margin-top:14px; font-size:12px; width:100%; }
  td,th { padding:3px 14px 3px 0; text-align:left; color:#8b8b93; font-weight:400; vertical-align:top; }
  th { color:#5f5f66; font-size:11px; text-transform:uppercase; letter-spacing:0.04em; }
  textarea { width:100%; min-height:110px; box-sizing:border-box; background:#151518; color:#e7e7ea; border:1px solid #232329; border-radius:8px; padding:10px; font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace; }
  .row { display:flex; gap:8px; margin-top:8px; align-items:center; }
  button { background:#e7e7ea; color:#0b0b0d; border:0; border-radius:7px; padding:7px 12px; font:600 12px/1 ui-sans-serif,system-ui,sans-serif; cursor:pointer; }
  .hint { color:#8b8b93; font-size:12px; }
  .err { color:#f0c775; font-size:12px; }
  pre { margin:0; white-space:pre-wrap; word-break:break-word; color:#c8c8d0; font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace; }
</style></head><body>
<h1 id="name">Virtual WLED</h1>
<div class="sub" id="sub"></div>
<div class="strip" id="strip"></div>
<div class="banner" id="banner"></div>
<div class="meta">
  <span>power <b id="power">?</b></span>
  <span>brightness <b id="bri">?</b></span>
  <span>writes <b id="writes">0</b></span>
  <span>last write <b id="last">never</b></span>
  <span>firmware <b id="fw">?</b></span>
</div>
<table id="segs"><thead><tr><th>seg</th><th>range</th><th>on</th><th>effect</th></tr></thead><tbody></tbody></table>

<h2>Send JSON</h2>
<textarea id="payload">{ "on": true, "bri": 180, "seg": [{ "col": [[255, 80, 0]] }] }</textarea>
<div class="row">
  <button id="send" type="button">POST /json/state</button>
  <span class="hint">Watch the strip. A successful write can still show nothing.</span>
</div>
<div class="err" id="sendErr"></div>

<h2>Request log</h2>
<table id="log"><thead><tr><th>when</th><th>request</th><th>body</th></tr></thead><tbody></tbody></table>
<script>
const strip = document.getElementById('strip');
let cells = [];

function build(n) {
  strip.innerHTML = '';
  cells = Array.from({ length: n }, () => {
    const d = document.createElement('div');
    d.className = 'px';
    strip.appendChild(d);
    return d;
  });
}

function dim(channel, bri) {
  return Math.round(channel * (bri / 255));
}

async function tick() {
  let s;
  try { s = await (await fetch('/pixels')).json(); } catch { return; }

  if (cells.length !== s.leds) build(s.leds);
  document.getElementById('name').textContent = s.name;
  document.getElementById('sub').textContent = s.leds + ' LEDs on the strip' + (s.count !== s.leds ? ' · WLED set to ' + s.count : '');
  document.getElementById('fw').textContent = 'WLED ' + s.firmware + (s.rebooting ? ' — rebooting…' : '');

  const litCount = s.pixels.filter(p => p[0] + p[1] + p[2] > 0).length;

  s.pixels.forEach((p, i) => {
    const c = cells[i];
    if (!c) return;
    if (!s.on) { c.style.background = '#000'; c.style.boxShadow = 'none'; return; }
    const r = dim(p[0], s.bri), g = dim(p[1], s.bri), b = dim(p[2], s.bri);
    c.style.background = 'rgb(' + r + ',' + g + ',' + b + ')';
    c.style.boxShadow = (r + g + b > 30) ? '0 0 7px rgba(' + r + ',' + g + ',' + b + ',0.75)' : 'none';
  });

  const banner = document.getElementById('banner');
  if (!s.on && litCount > 0) {
    banner.className = 'banner dark';
    banner.textContent = litCount + ' of ' + s.leds + ' pixels have a colour written to them, and the strip is showing none of it. Master power is off. A colour, palette, effect or segment payload carries no "on", so it is accepted over a dark strip and displays nothing. Send {"on":true} first.';
  } else if (!s.on) {
    banner.className = 'banner dark';
    banner.textContent = 'Master power is off. Nothing sent to this controller will be visible until {"on":true}.';
  } else {
    banner.className = 'banner lit';
    banner.textContent = litCount + ' of ' + s.leds + ' pixels lit.';
  }

  document.getElementById('power').textContent = s.on ? 'on' : 'OFF';
  document.getElementById('bri').textContent = s.bri;
  document.getElementById('writes').textContent = s.writes;
  document.getElementById('last').textContent = s.lastWriteAt ? new Date(s.lastWriteAt).toLocaleTimeString() : 'never';

  const segsHtml = s.segments.map(g =>
    '<tr><td>' + g.id + '</td><td>' + g.start + '&ndash;' + g.stop + '</td><td>' +
    (g.on ? 'yes' : 'no') + '</td><td>' + g.fxName + '</td></tr>').join('');
  const segsBody = document.querySelector('#segs tbody');
  if (segsBody.innerHTML !== segsHtml) segsBody.innerHTML = segsHtml;

  const logHtml = (s.log || []).map(entry =>
    '<tr><td>' + new Date(entry.at).toLocaleTimeString() + '</td><td>' +
    entry.method + ' ' + entry.path + '</td><td><pre>' +
    (entry.body ? String(entry.body).replace(/[&<>]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[ch])) : '') +
    '</pre></td></tr>').join('');
  const logBody = document.querySelector('#log tbody');
  if (logBody.innerHTML !== logHtml) logBody.innerHTML = logHtml;
}

document.getElementById('send').addEventListener('click', async () => {
  const err = document.getElementById('sendErr');
  err.textContent = '';
  let body;
  try { body = JSON.parse(document.getElementById('payload').value); }
  catch (e) { err.textContent = 'JSON is not valid: ' + e.message; return; }

  try {
    const res = await fetch('/json/state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) err.textContent = 'Controller answered ' + res.status;
  } catch (e) {
    err.textContent = String(e);
  }
  tick();
});

build(0);
tick();
setInterval(tick, 250);
</script></body></html>`;
