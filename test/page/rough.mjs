// rough.mjs: でたらめな操作で壊しにいく点検(2026-12-27 yuta「色んな操作をするユーザーに対して、デバッガーはそれを超えていかないといけない」)
//   node test/page/rough.mjs --runs 20 [--seed 1] [--steps 12] [--only 直接|撮影] [--jobs 2] [--root 場所] [--verbose] [--shots フォルダ]
// 1回ごとに、押せるものを手当たり次第に押す・連打・回転・別のアプリへ・カメラが止まる・人がいなくなる・開き直す などを混ぜ、そのあと「ふつうに戻って6本振ったら、6本と数えて残るか」を見る。
// 落ちた回は番号(seed)が出る。--seed その番号 --runs 1 --verbose で、同じ順の操作をもう一度できる(待ち時間のゆれまでは同じにならない)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from './server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const RUNS = +opt('--runs', 20), SEED = +opt('--seed', 1), STEPS = +opt('--steps', 12), JOBS = +opt('--jobs', 2), ONLY = opt('--only', ''), LOUD = args.includes('--verbose'), SHOTS = opt('--shots', ''), ROOT = resolve(opt('--root', new URL('../../', import.meta.url).pathname));
const CAMERA = new URL('./camera.js', import.meta.url).pathname, sleep = (ms) => new Promise((z) => setTimeout(z, ms));
const PAGES = [['直接', '/lab/speedometer.html'], ['撮影', '/lab/mitori-suburog.html']].filter(([n]) => n.includes(ONLY));
const dice = (seed) => { let a = seed * 2654435761 >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
const TALL = { width: 412, height: 860 }, WIDE = { width: 860, height: 412 };
// 前の日の記録。何をしても消えてはいけない(記録を消すボタンだけは押さない)
const OLD = JSON.stringify([0, 1, 2].map((i) => ({ at: new Date(Date.now() - 864e5 * 2 + i * 1000).toISOString(), tool: '竹刀 一般 120', tip: 12 + i, mono: 8, hand: 3, m: 1, ok: 1, ss: 'old' })));
const NEVER = /消す|消去|削除|clearlog|clearall|bOneOff/i;

const site = await serve(ROOT), browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

async function one(seed) {
  const R = dice(seed), pick = (a) => a[Math.floor(R() * a.length)], [name, path] = PAGES[seed % PAGES.length], url = site.url + path, did = [], errors = [];
  const ctx = await browser.newContext({ viewport: TALL, locale: 'ja-JP', hasTouch: true, acceptDownloads: true });
  await ctx.route((u) => !u.href.startsWith(site.url) && !/^(blob|data):/.test(u.href), (r) => r.abort());
  await ctx.addInitScript({ path: CAMERA });
  await ctx.addInitScript((old) => {
    if (!/^http/.test(location.protocol)) return; // 戻りすぎて空のページに来たとき
    Element.prototype.requestFullscreen = async () => {}; // 全画面にすると、点検の側から画面の向きを変えられない
    if (localStorage.getItem('mitori.speedo.log') == null) localStorage.setItem('mitori.speedo.log', old);
    let hid = false; Object.defineProperty(document, 'hidden', { get: () => hid }); Object.defineProperty(document, 'visibilityState', { get: () => (hid ? 'hidden' : 'visible') });
    window.__hide = (on) => { hid = on; document.dispatchEvent(new Event('visibilitychange')); };
  }, OLD);
  const page = await ctx.newPage(); page.on('pageerror', (e) => { if (!errors.includes(e.message)) errors.push(e.message); }); page.on('dialog', (d) => d.accept().catch(() => {})); page.on('popup', (x) => x.close().catch(() => {}));
  const all = (fn, a) => Promise.all(page.frames().map((f) => f.evaluate(fn, a).catch(() => null)));
  const say = (t) => { did.push(t); if (LOUD) console.log(`   ${t}`); };
  // いま本当に押せるもの(画面に見えていて、ほかの物に隠れていない)
  const buttons = async () => (await all(() => {
    let ox = 0, oy = 0; for (let w = window; w !== w.top; w = w.parent) { const r = w.frameElement.getBoundingClientRect(); ox += r.left; oy += r.top; if (getComputedStyle(w.frameElement).visibility === 'hidden') return []; }
    return [...document.querySelectorAll('button, a[href], summary, select, [role=option], .mw-wheel, label')].flatMap((e) => {
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; if (r.width < 4 || r.height < 4 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return [];
      const top = document.elementFromPoint(x, y); if (!top || !(e.contains(top) || top.contains(e))) return [];
      let w = window; for (let px = x, py = y; w !== w.top; w = w.parent) { const q = w.frameElement.getBoundingClientRect(); px += q.left; py += q.top; if (w.parent.document.elementFromPoint(px, py) !== w.frameElement) return []; }
      return [{ x: x + ox, y: y + oy, t: `${e.id || ''} ${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 18)}`.trim(), key: /btnCam|mw-main|pSkip/.test(e.id + e.className) }];
    });
  })).flat().filter((b) => b && !NEVER.test(b.t));
  const tap = async (b, n = 1) => { for (let i = 0; i < n; i++) { await page.mouse.click(b.x, b.y); if (n > 1) await sleep(40 + R() * 120); } };
  const ACTS = [
    [6, async () => { const B = await buttons(); if (!B.length) return; const b = pick(B); say(`押す: ${b.t}`); await tap(b); }],
    [4, async () => { const b = (await buttons()).find((x) => x.key); if (!b) return; say(`押す: ${b.t}`); await tap(b); }],
    [2, async () => { const B = await buttons(); if (!B.length) return; const b = B.find((x) => x.key && R() < 0.6) || pick(B), n = 2 + Math.floor(R() * 5); say(`${n}回連打: ${b.t}`); await tap(b, n); }],
    [3, async () => { const n = 1 + Math.floor(R() * 5); say(`${n}本振る`); await page.evaluate((k) => __cam.swing(k), n).catch(() => {}); await sleep(R() * n * 1000); }],
    [2, async () => { const v = page.viewportSize().width < 500 ? WIDE : TALL; say(v === WIDE ? '横にする' : '縦にする'); await page.setViewportSize(v); }],
    [2, async () => { const lost = R() < 0.6; say(`別のアプリへ${lost ? '(カメラを取られる)' : ''}`); await all(() => window.__hide(true)); if (lost) await all(() => window.__cam.kill()); await sleep(200 + R() * 2500); await all(() => window.__hide(false)); }],
    [1, async () => { say('カメラが急に止まる'); await all(() => window.__cam.kill()); }],
    [1, async () => { const k = pick(['away', 'dark', 'frozen']); say({ away: '画面の外へ出る', dark: '暗くなる', frozen: '映像が固まる' }[k]); await all((x) => { window.__cam[x] = !window.__cam[x]; }, k); }],
    [1, async () => { say('カメラの許可を外す'); await all(() => { window.__cam.deny = true; }); }],
    [1, async () => { say('開き直す'); await page.reload({ waitUntil: 'load' }).catch(() => {}); }],
    [1, async () => { say('戻る'); await page.goBack({ timeout: 3000 }).catch(() => {}); if (!page.url().startsWith(site.url)) await page.goto(url).catch(() => {}); }],
    [2, async () => { const v = page.viewportSize(), a = [R() * v.width, R() * v.height], b = [R() * v.width, R() * v.height]; say('指でなぞる'); await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move(...b, { steps: 5 }); await page.mouse.up(); }],
  ];
  const bag = ACTS.flatMap(([w, f]) => Array(w).fill(f)), bad = [];
  try {
    await page.goto(url, { waitUntil: 'load' }); await sleep(R() * 2500);
    for (let i = 0; i < STEPS; i++) { await pick(bag)(); await sleep(R() < 0.35 ? R() * 80 : R() * 1800); }
    // ---- ふつうに戻る ----
    await all(() => { window.__cam.calm(); window.__hide(false); }); await page.setViewportSize(TALL); await sleep(800);
    if (new URL(page.url()).pathname !== path) { say('— 元のページへ'); await page.goto(url); await sleep(1500); }
    let r = await recover(page, name).catch((e) => ({ why: e.message.split('\n')[0] }));
    if (r.why) { bad.push(r.why); if (SHOTS) await page.screenshot({ path: `${SHOTS}/${seed}.png` }).catch(() => {}); await page.goto(url).catch(() => {}); await sleep(1500); r = await recover(page, name).catch((e) => ({ why: e.message.split('\n')[0] })); bad.push(r.why ? `開き直してもだめ: ${r.why}` : '開き直せば動く'); }
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('mitori.speedo.log') || '[]').filter((x) => x.ss === 'old').length); if (kept !== 3) bad.push(`前の日の記録が3本中${kept}本になった`);
  } catch (e) { bad.push(`点検そのものの失敗: ${e.message.split('\n')[0]}`); }
  for (const e of errors) bad.push(`画面のエラー: ${e}`);
  await ctx.close(); return { seed, name, did, bad };
}

// 使う人がふつうにできる操作だけで、6本振って数えるところまで行けるか
async function recover(page, name) {
  const why = (t) => ({ why: t }); let f = page.mainFrame();
  if (name === '直接') {
    await page.evaluate(() => { document.querySelectorAll('details[open]').forEach((d) => { d.open = false; }); });
    const st = await page.evaluate(() => document.querySelector('#btnCam').textContent); if (!/はじめる|もう一度/.test(st)) { await page.click('#btnCam', { timeout: 4000 }); await sleep(700); }
    await page.evaluate(() => { window.__n0 = JSON.parse(localStorage.getItem('mitori.kensoku.sess') || '[]').length; }); await page.click('#btnCam', { timeout: 4000 });
  } else {
    for (let i = 0; i < 8; i++) { // 重なっている画面を閉じ、最初の画面なら始め直す。いちばん上に出ている物だけを押す(閉じてある物も、画面の外に置いてあるだけなので)
      await sleep(600); if (await page.locator('iframe.mw-log-sheet').count()) { await page.goBack().catch(() => {}); continue; }
      const hit = await page.evaluate(() => { for (const id of ['btnCloseHelp', 'btnCloseSettings', 'btnRoleClose', 'btnJoinedClose', 'labCloseSheet', 'labBackSheet', 'btnPrepSolo', 'btnJoinBack', 'btnStartMonitor']) { const e = document.getElementById(id); if (!e) continue; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(), t = r.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (t && e.contains(t)) { e.click(); return id; } } return ''; });
      if (!hit) break;
    }
    await page.evaluate(() => { if (document.getElementById('monitorArea').classList.contains('replaying')) document.getElementById('btnGoLive').click(); }); await sleep(800); // VARで見ている途中なら、LIVEに戻る
    const seat = page.locator('.mw-slot.dl .bx, .mw-slot.rc .bx[aria-label="録画を止める"]').locator('visible=true').first(); if (await seat.count()) { await seat.click({ timeout: 2000 }).catch(() => {}); await sleep(1500); } // ディレイ・録画が動いている間は測れない(画面にもそう出る)
    await sleep(1500); const main = page.locator('.mw-main'), label = () => main.getAttribute('aria-label', { timeout: 4000 });
    if (/止める|終える/.test(await label())) { await main.click({ timeout: 4000 }); await sleep(2500); }
    await page.evaluate(() => { window.__n0 = JSON.parse(localStorage.getItem('mitori.kensoku.sess') || '[]').length; });
    const on = () => page.evaluate(() => { const s = window.__mitoriSub; return { open: s.open, running: s.running, busy: s.busy }; });
    if (!(await on()).open) { // 横向きの名前は絵なので、文字でなく場所で回す
      for (let i = 0; i < 4 && !/素振り/.test(await label()); i++) { const r = await page.locator('.mw-wheel').boundingBox(), land = r.height > r.width; await page.mouse.click(r.x + r.width / 2 + (land ? 0 : 112), r.y + r.height / 2 + (land ? 56 : 0)); await sleep(900); }
      await sleep(2500);
    }
    for (let i = 0; i < 20 && (await on()).busy; i++) await sleep(300);
    if (!(await on()).running) { await main.click({ timeout: 4000 }); await sleep(1000); }
    f = page.frames().find((x) => /speedometer\.html/.test(x.url())); if (!f) return why('測る画面が開かない');
  }
  await f.waitForFunction(() => document.body.classList.contains('calm'), null, { timeout: 30000, polling: 100 }).catch(() => null);
  if (!(await f.evaluate(() => document.body.classList.contains('calm')))) return why(`30秒たっても始まらない。画面の言葉「${(await f.locator('#prep').innerText().catch(() => '')).trim().split('\n')[0]}」${(await f.evaluate(() => document.querySelector('#stat').textContent).catch(() => ''))}`);
  await sleep(600); const sec = await page.evaluate(() => __cam.swing(6)); await sleep(sec * 1000);
  await page.click(name === '直接' ? '#btnCam' : '.mw-main', { timeout: 4000 }); await sleep(900);
  const g = await page.evaluate(() => { const S = JSON.parse(localStorage.getItem('mitori.kensoku.sess') || '[]'); return { more: S.length - window.__n0, n: S.length ? S[S.length - 1].n : 0, live: window.__cam.live }; });
  if (g.more !== 1) return why(`記録が${g.more}回分ふえた(1回のはず)`); if (g.n !== 6) return why(`6本振って ${g.n}本`);
  if (name === '直接' && g.live) return why(`とめてもカメラが${g.live}つ開いたまま`);
  if (name === '撮影' && g.live > 1) return why(`カメラが${g.live}つ開いたまま`);
  return {};
}

if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const t0 = Date.now(), seeds = Array.from({ length: RUNS }, (_, i) => SEED + i); let ng = 0;
await Promise.all(Array.from({ length: JOBS }, async () => { while (seeds.length) { const r = await one(seeds.shift()); if (r.bad.length) ng++; console.log(`${r.bad.length ? '✗' : '✓'} ${r.seed} ${r.name}${r.bad.length ? ` ${r.bad.join(' / ')}\n     ${r.did.join(' → ')}` : ''}`); } }));
await browser.close(); site.close();
console.log(`${RUNS}回中 ${ng}回で不具合。${((Date.now() - t0) / 1000).toFixed(0)}秒`); process.exit(ng ? 1 : 0);
