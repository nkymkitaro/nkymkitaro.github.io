// suburi-oto.js: 見本ページ lab/suburi-oto.html の動き(2026-12-25)。カメラ → 手首の高さ(pose-worker.js) → 合図(swing-beat.js) → 音(swing-sound.js)
import { SwingBeat } from './swing-beat.js';
import { SwingSound, KINDS } from './swing-sound.js';
import { wristHeight, finalCount } from './swing-recount.js';

const $ = (id) => document.getElementById(id), v = $('v');
const load = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } }, save = (k, x) => { try { localStorage.setItem(k, x); } catch (e) { /* 残せなくても動く */ } };
const mid = (a) => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : 0);
const sound = new SwingSound(), beat = new SwingBeat();
let kind = load('mitori.oto.kind', 'taiko'); if (!KINDS[kind]) kind = 'taiko';
let voice = load('mitori.oto.voice', '1') === '1', facing = load('mitori.cameraFacing', 'user');

// ---- はじめの画面 ----
const SPK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a8 8 0 0 1 0 11"/></svg>';
for (const [k, name] of Object.entries(KINDS)) {
  const b = document.createElement('button'); b.setAttribute('role', 'radio'); b.dataset.k = k; b.innerHTML = `<i></i><span>${name}</span>${SPK}`;
  b.onclick = () => { kind = k; save('mitori.oto.kind', k); paint(); sound.unlock(); sound.play(k, 0.1); b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 350); };
  $('kinds').append(b);
}
function paint() { for (const b of $('kinds').children) b.setAttribute('aria-checked', String(b.dataset.k === kind)); $('voice').setAttribute('aria-checked', String(voice)); }
$('voice').onclick = () => { voice = !voice; save('mitori.oto.voice', voice ? '1' : '0'); paint(); if (voice) say('いまの、速いです！'); else if (window.speechSynthesis) speechSynthesis.cancel(); };
paint();
function show(id) { for (const x of ['home', 'live', 'result']) $(x).hidden = x !== id; scrollTo(0, 0); }
function fail(text) { $('msg').textContent = text; $('msg').hidden = false; show('home'); }

// ---- 声。見えたことだけを言う(数は言わない: おわったあとの本数とずれることがあるため) ----
function say(text) {
  if (!voice || !window.speechSynthesis) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'ja-JP'; u.rate = 1.15; u.pitch = 1.05; const j = speechSynthesis.getVoices().find((x) => /^ja/i.test(x.lang)); if (j) u.voice = j; speechSynthesis.speak(u); } catch (e) { /* 読み上げのない端末は音だけ */ }
}
let hits = [], saidAt = 0, turn = 0; // hits: 音を鳴らした時刻
function cheer(best) { // 1本ごとに、振り終わってから呼ぶ
  const n = hits.length; if (n - saidAt < 5) return;
  let t = '';
  if (best) t = 'いまの、速いです！';
  else if (n - saidAt >= 10) {
    const g = hits.slice(-9).slice(1).map((x, i) => x - hits.slice(-9)[i]), m = g.reduce((a, b) => a + b, 0) / g.length, sd = Math.sqrt(g.reduce((a, b) => a + (b - m) ** 2, 0) / g.length);
    t = sd < m * 0.15 ? 'いいリズムです！' : (turn++ % 2 ? 'いい音、鳴っています！' : 'どんどんいきましょう！');
  }
  if (t) { saidAt = n; say(t); }
}

// ---- 骨格 ----
let worker = null, ready = false, busy = false, sentAt = 0, box = null, boxAt = 0;
function startWorker() {
  if (worker) return;
  worker = new Worker('./js/pose-worker.js?v=20261220b&pw=192&pm=single');
  worker.onerror = () => broke(); worker.onmessage = (e) => got(e.data);
}
function broke() { if (worker) worker.terminate(); worker = null; ready = busy = false; if (on) { stopCamera(); fail('うまく読み込めませんでした。ページを開き直してください'); } }
const small = document.createElement('canvas'), sx = small.getContext('2d');
async function send(t) {
  const now = performance.now(); if (!worker || !ready || busy || now - sentAt < 48) return; // 1秒20回まで(熱くなりすぎないように)
  busy = true; sentAt = now; const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight)), W = Math.round(v.videoWidth * k), H = Math.round(v.videoHeight * k);
  if (small.width !== W || small.height !== H) { small.width = W; small.height = H; box = null; }
  sx.drawImage(v, 0, 0, W, H); let crop = null;
  if (box) { const bw = box[2] - box[0], bh = box[3] - box[1], cx = (box[0] + box[2]) / 2, w = Math.max(bw * 2, bh * 1.2), y0 = Math.max(0, box[1] - bh * 0.6), y1 = Math.min(H, box[3] + bh * 0.15), x0 = Math.max(0, cx - w / 2); crop = [x0, y0, Math.min(W, cx + w / 2) - x0, y1 - y0]; }
  try { const bitmap = await createImageBitmap(small); worker.postMessage({ bitmap, t, crop, prefer: box }, [bitmap]); } catch (e) { busy = false; }
}

// ---- 振っている間 ----
let on = false, log = [], lag = [], late = [], seenAt = 0, lostAt = 0, opened = false, best = 0, speeds = [];
function got(d) {
  if (d.error) { broke(); return; } if (d.ready) { ready = true; return; }
  busy = false; if (!on) return; const now = performance.now();
  if (d.kp) { box = d.box; boxAt = now; } else if (now - boxAt > 1500) box = null;
  const y = d.kp ? wristHeight(d.kp) : null;
  guide(y != null, now); if (!opened) return;
  log.push([d.t, y]); lag.push(now / 1000 - d.t);
  const hit = beat.push(d.t, y, now / 1000, sound.out, (s) => { speeds.push(s.speed); if (s.best) best = hits.length; cheer(s.best); });
  if (!hit) return;
  hits.push(hit.hit); late.push(hit.late); const wait = hit.at - now / 1000, fushi = hits.length % 10 === 0;
  sound.play(kind, wait, hit.big); if (fushi) sound.play('fushi', wait + (kind === 'taiko' ? 0.16 : 0.05));
  setTimeout(() => { const g = $('glow'); g.className = ''; void g.offsetWidth; g.className = fushi ? 'red on' : 'on'; }, Math.max(0, (wait + sound.out) * 1000));
}
// 体が見えたら始める。見えなくなったら、立つ場所を伝える
function guide(see, now) {
  if (see) { lostAt = 0; if (!seenAt) seenAt = now; if (!opened && now - seenAt > 1200) { opened = true; tell('どうぞ！'); sound.play('fushi', 0.05); setTimeout(() => { if (opened) tell(''); }, 1500); } return; }
  if (!opened) { if (now - boxAt > 600) seenAt = 0; return; }
  if (!lostAt) lostAt = now; else if (now - lostAt > 2500) { opened = false; seenAt = 0; tell(PLACE); }
}
const PLACE = '頭から腰まで映る所で、構えてください';
const tell = (t) => { $('tell').textContent = t; };
let ask = 0;
async function openCamera() {
  const my = ++ask; stopCamera(); box = null; seenAt = 0; opened = false; tell('カメラを開いています');
  let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } }); } catch (e) { if (my === ask) { on = false; ask++; fail('カメラを使えるようにしてから、もう一度押してください'); } return; }
  if (my !== ask || !on) { s.getTracks().forEach((x) => x.stop()); return; } // 開いている間に、おわる・切り替えるが押された
  v.srcObject = s; v.classList.toggle('me', (s.getVideoTracks()[0].getSettings().facingMode || facing) !== 'environment');
  try { await v.play(); } catch (e) { /* 自動で始まる */ } if (my !== ask) return;
  tell(PLACE); v.requestVideoFrameCallback(frame);
}
function frame(now, m) { if (!on || !v.srcObject) return; v.requestVideoFrameCallback(frame); const c = m.captureTime; send((c && c <= now && now - c < 500 ? c : now) / 1000); } // 撮った時刻が分かる端末では、それを使う
function stopCamera() { if (v.srcObject) v.srcObject.getTracks().forEach((x) => x.stop()); v.srcObject = null; }
let lock = null; async function awake() { try { lock = await navigator.wakeLock.request('screen'); } catch (e) { lock = null; } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && on) { sound.unlock(); awake(); const t = v.srcObject && v.srcObject.getVideoTracks()[0]; if (!t || t.readyState !== 'live') openCamera(); else v.play().catch(() => {}); } });

function start() {
  if (!navigator.mediaDevices || !v.requestVideoFrameCallback) { fail('ブラウザを新しくしてから、もう一度開いてください'); return; }
  sound.unlock(); if (voice && window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance('')); // 声も、押したときに一度呼んでおく(スマホの決まり)
  $('msg').hidden = true; on = true; log = []; lag = []; late = []; hits = []; speeds = []; saidAt = 0; best = 0; beat.reset(); show('live'); startWorker(); openCamera(); awake();
}
function stop() {
  on = false; ask++; stopCamera(); if (lock) lock.release().catch(() => {}); if (window.speechSynthesis) speechSynthesis.cancel();
  if (!hits.length) { show('home'); return; }
  const n = finalCount(log, hits).n, F = [['いちばん速かったのは', best ? `${best}本目あたり` : ''], ['いちばん長く続いたのは', streak()]].filter((x) => x[1]);
  $('n').textContent = n; $('facts').replaceChildren(...F.map(([a, b]) => { const d = document.createElement('div'), t = document.createElement('dt'), x = document.createElement('dd'); t.textContent = a; x.textContent = b; d.append(t, x); return d; }));
  $('copy').textContent = COPY; show('result');
}
function streak() { let a = 0, m = 0; for (let i = 1; i <= hits.length; i++) if (i === hits.length || hits[i] - hits[i - 1] > 4) { m = Math.max(m, hits[i - 1] - hits[a]); a = i; } return m >= 5 ? `${Math.round(m)}秒間` : ''; }
const COPY = '音の早さをコピーする';
function numbers() { const ms = (x) => Math.round(x * 1000), g = log.slice(1).map((p, i) => p[0] - log[i][0]); return `素振りの音: ${hits.length}回鳴った / 数え直し${$('n').textContent}本 / 骨格 1秒${(1 / (mid(g) || 1)).toFixed(1)}回 / 計算まで${ms(mid(lag))} / 音が出るまで${ms(sound.out)} / 下り切りから${ms(mid(late))}(ミリ秒) / ${navigator.userAgent}`; }
$('copy').onclick = async () => { const t = numbers(); try { await navigator.clipboard.writeText(t); $('copy').textContent = 'コピーしました'; } catch (e) { $('copy').textContent = t; } };
$('start').onclick = $('again').onclick = start; $('stop').onclick = stop; $('back').onclick = () => show('home');
$('flip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; openCamera(); };
startWorker(); // 押したらすぐ始まるように、先に読んでおく
if (new URLSearchParams(location.search).has('dev')) window.__oto = { numbers, get s() { return { hits, late, lag, log, ready, opened }; } };
