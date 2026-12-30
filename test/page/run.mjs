// run.mjs: ケンソク！を実際のブラウザ(Chromium)で通す点検。使い方は test/README.md
//   node test/page/run.mjs          軽い点検(直すたびに)
//   node test/page/run.mjs --full   公開前の点検(遅い・届かない回線、遅い端末、正解つきの動画)。動画は --videos フォルダ
//   でたらめな操作の点検は rough.mjs
//   ほかに: --only 名前  --shots フォルダ(終わりの画面を残す)  --root 別の場所の中身を点検する  --base /try(その下に置いた形で点検する)
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { serve } from './server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const ROOT = resolve(opt('--root') || new URL('../../', import.meta.url).pathname), BASE = opt('--base') || '', FULL = args.includes('--full'), ONLY = opt('--only'), SHOTS = opt('--shots'), VIDEOS = opt('--videos');
const CAMERA = new URL('./camera.js', import.meta.url).pathname, KENSOKU = `${BASE}/lab/speedometer.html`, MITORI = `${BASE}/lab/mitori-suburog.html`;
const sleep = (ms) => new Promise((z) => setTimeout(z, ms));
const must = (ok, why) => { if (!ok) throw new Error(why); };

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

// 1つの点検: 新しい端末のつもりで開く(前の記録も、残したAIのファイルもない)
async function open(path, { net, file, slow } = {}) {
  const extra = file ? { '/__video.webm': file } : {}, site = await serve(ROOT, { ...net, slow }, { base: BASE, extra });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, locale: 'ja-JP' }), page = await ctx.newPage(), errors = [];
  await ctx.route((u) => !u.href.startsWith(site.url), (r) => r.abort()); // 外(文字の形・計測など)へは出ない
  page.on('pageerror', (e) => errors.push(e.message));
  if (file) await ctx.addInitScript('window.__camFile = "/__video.webm";');
  await ctx.addInitScript({ path: CAMERA });
  if (slow) await throttle(page, slow);
  await page.goto(site.url + path, { waitUntil: 'load' });
  return { page, errors, site, close: async () => { await ctx.close(); site.close(); } };
}
// 遅い端末のつもり: 画面はブラウザの機能で、AIの計算役は server.mjs が先頭に足す待ちで、rate 倍遅くする
async function throttle(page, rate) {
  const s = await page.context().newCDPSession(page); await s.send('Emulation.setCPUThrottlingRate', { rate });
}
const started = (f, ms) => f.waitForFunction(() => document.body.classList.contains('calm'), null, { timeout: ms, polling: 100 });
const words = async (f) => (await f.locator('#prep').innerText()).trim().split('\n')[0];

// 始める → 準備OK → 振る → とめる → 本数が合う・記録に残る
async function whole(o, f, go, stop, { flip = false, n = 6, wait = 40000, slack = 0 } = {}) {
  const t0 = Date.now(); await go();
  await started(f, wait).catch(async () => { throw new Error(`${wait / 1000}秒たっても始まらない。画面の言葉「${await words(f)}」`); });
  const ready = (Date.now() - t0) / 1000;
  await sleep(1000 * await (flip ? f : o.page).evaluate((k) => __cam.swing(k), n));
  await stop();
  const got = await result(f, 6000);
  must(Math.abs(got.n - n) <= slack, `${n}本振って ${got.n}本`); must(got.log === got.n, `記録に残ったのは ${got.log}本`); must(!o.errors.length, `画面のエラー: ${o.errors[0]}`);
  return `準備 ${ready.toFixed(1)}秒、${n}本中${got.n}本`;
}
async function result(f, ms) { // 画面の本数と、素振ログに残った今日の本数
  await f.waitForSelector('.sum, .cs', { timeout: ms }).catch(() => { throw new Error('とめても結果が出ない'); });
  await sleep(300);
  return f.evaluate(async () => {
    const K = await import(new URL('js/kensoku-log.js', location.href).href), J = (k) => JSON.parse(localStorage.getItem(k) || '[]');
    const S = J(K.SESS_KEY), days = K.withHand(K.summarize(J(K.LOG_KEY)), J(K.HAND_KEY));
    return { n: S.length ? S[S.length - 1].n : 0, log: Object.values(days).reduce((a, d) => a + d.n, 0), text: document.querySelector('.sum, .cs').innerText.replace(/\s+/g, ' ').slice(0, 160) };
  });
}
const direct = (o, more) => whole(o, o.page, () => o.page.click('#btnCam'), () => o.page.click('#btnCam'), more);


// 撮影画面の中の素振ログ(みんなが使う入口): モードを回すと測り始める
async function inside(o, more) {
  const p = o.page, frame = async () => { for (let i = 0; i < 100; i++) { const f = p.frames().find((x) => /speedometer\.html/.test(x.url())); if (f) return f; await sleep(100); } throw new Error('測る画面が開かない'); };
  await p.waitForSelector('.mw-wheel'); await sleep(1500); let f = null;
  const turn = async () => { await p.getByText('素振ログ', { exact: true }).first().click({ force: true }); f = await frame(); await f.waitForLoadState(); };
  await turn();
  if (more && more.flip) { await p.waitForSelector('.mw-log-flip', { timeout: 40000 }); await p.click('#mwFlip', { timeout: 3000 }); await sleep(300); await f.waitForFunction(() => mitoriEmbed.running, null, { timeout: 8000 }); }
  return whole(o, f, async () => {}, () => p.click('.mw-main'), more);
}
// 素振りの途中で別のアプリへ移り、カメラも取られた: そこまでの本数が記録に残り、戻ると結果が見え、もう一度押すと続きを測れること
async function away(o) {
  const p = o.page, hide = (x) => p.evaluate((h) => { for (const k of ['hidden', 'visibilityState']) Object.defineProperty(document, k, { configurable: true, get: () => (k === 'hidden' ? h : h ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); }, x);
  await p.click('#btnCam'); await started(p, 40000); await sleep(1000 * await p.evaluate(() => __cam.swing(6)));
  await hide(true); await p.evaluate(() => __cam.kill());
  const kept = await p.evaluate(() => (JSON.parse(localStorage.getItem('mitori.kensoku.sess') || '[]').pop() || {}).n); must(kept === 6, `離れた時に残ったのは ${kept}本`);
  await sleep(2000); await hide(false); await p.getByText('ここまでの6本を残しました').waitFor({ timeout: 3000 });
  await p.click('#btnCam'); await started(p, 40000); await sleep(1000 * await p.evaluate(() => __cam.swing(6))); await p.click('#btnCam');
  const got = await result(p, 6000); must(got.n === 6 && got.log === 12, `続きは ${got.n}本、今日の合計 ${got.log}本`); must(!o.errors.length, `画面のエラー: ${o.errors[0]}`); return '6本を残し、続きの6本と合わせて12本';
}
// AIのファイルが届かない: 「構える」のまま黙らず、理由が画面に出ること
async function says(o, want, ms) {
  await o.page.click('#btnCam'); const t0 = Date.now(); let last = '';
  while (Date.now() - t0 < ms) { last = await words(o.page); if (want.test(last)) return `${((Date.now() - t0) / 1000).toFixed(0)}秒で「${last}」`; await sleep(300); }
  throw new Error(`${ms / 1000}秒待っても知らせが出ない。画面の言葉「${last}」`);
}
// カメラを許可しなかった: 何をすればよいかが出て、許可して押し直せば測れること
async function denied(o) {
  const p = o.page; await p.evaluate(() => { __cam.deny = true; }); await p.click('#btnCam');
  await p.getByText('カメラを開けませんでした').waitFor({ timeout: 4000 }).catch(() => { throw new Error('カメラを開けないときの案内が出ない'); });
  await p.evaluate(() => { __cam.deny = false; }); return direct(o);
}
// 始まらないとき: 「状況を送る」が出て、版と画面の言葉が文字で送れること
async function report(o) {
  const p = o.page; await p.evaluate(() => { navigator.share = async (d) => { window.__sent = d.text; }; }); await p.click('#btnCam');
  await p.click('#prepRep', { timeout: 35000 }).catch(() => { throw new Error('「状況を送る」が出ない'); }); const t = await p.evaluate(() => window.__sent || '');
  must(/版 \d{8}/.test(t) && /読み込んでいます/.test(t), `送る文が足りない: ${t.slice(0, 80)}`); if (SHOTS) await p.waitForTimeout(100); return `${t.length}文字`;
}
// 正解つきの動画: 始まるまで最初のコマで待ち、数え始めたら流す
async function video(o, want) {
  const p = o.page; await p.click('#btnCam'); await started(p, 40000).catch(async () => { throw new Error(`始まらない。画面の言葉「${await words(p)}」`); });
  await p.evaluate(() => __cam.play()); await p.waitForFunction(() => __cam.ended, null, { timeout: 180000, polling: 200 }); await sleep(500);
  await p.click('#btnCam'); const got = await result(p, 6000), slack = Math.max(1, Math.round(want * 0.05)); // 同じ動画でも1回ごとに±1本ゆれる
  must(Math.abs(got.n - want) <= slack, `正解 ${want}本に ${got.n}本(許すずれは${slack}本)`); must(!o.errors.length, `画面のエラー: ${o.errors[0]}`);
  return `正解 ${want}本に ${got.n}本`;
}
function videos() { // 「○○.mp4」と「○○.truth.json」の組。Chromium が読める形に一度だけ直す
  if (!VIDEOS) return []; const tmp = mkdtempSync(join(tmpdir(), 'kensoku-'));
  return readdirSync(VIDEOS).filter((x) => x.endsWith('.truth.json')).flatMap((x) => {
    const id = x.replace('.truth.json', ''), src = readdirSync(VIDEOS).find((y) => y.startsWith(id) && y.endsWith('.mp4')); if (!src) return [];
    const T = JSON.parse(readFileSync(join(VIDEOS, x), 'utf8')), want = T.swings ? T.swings.length : T.n;
    return [[`動画 ${id}`, async () => { const out = join(tmp, `${id}.webm`); if (!existsSync(out)) execFileSync('ffmpeg', ['-v', 'error', '-i', join(VIDEOS, src), '-an', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '4M', '-g', '60', out]); const o = await open(KENSOKU, { file: out }); return [o, () => video(o, want)]; }]];
  });
}

const LIGHT = [
  ['撮影画面の中の素振ログ', async () => { const o = await open(MITORI); return [o, () => inside(o)]; }],
  ['ケンソク！を直接開く', async () => { const o = await open(KENSOKU); return [o, () => direct(o)]; }],
];
const HEAVY = [
  ['撮影画面の中で、カメラを替えてから振る', async () => { const o = await open(MITORI); return [o, () => inside(o, { flip: true })]; }],
  ['素振りの途中で別のアプリへ', async () => { const o = await open(KENSOKU); return [o, () => away(o)]; }],
  ['撮影画面の中で、4本だけ振っても結果が出る', async () => { const o = await open(MITORI); return [o, () => inside(o, { n: 4, slack: 1 })]; }],
  ['AIのファイルが遅い(1秒3MB)', async () => { const o = await open(KENSOKU, { net: { rate: 3e6 } }); return [o, () => direct(o)]; }],
  ['AIのファイルが途中で止まり、つなぎ直すと届く', async () => { const o = await open(KENSOKU, { net: { stall: 1 } }); return [o, () => direct(o)]; }],
  ['AIのファイルがずっと届かない', async () => { const o = await open(KENSOKU, { net: { stall: Infinity } }); return [o, () => says(o, /通信|時間がかかって|読み込めません/, 50000)]; }],
  ['AIのファイルがない', async () => { const o = await open(KENSOKU, { net: { missing: true } }); return [o, () => says(o, /通信|時間がかかって|読み込めません/, 60000)]; }],
  ['カメラを許可しなかった', async () => { const o = await open(KENSOKU); return [o, () => denied(o)]; }],
  ['始まらないときに、状況を送る', async () => { const o = await open(KENSOKU, { net: { stall: Infinity } }); return [o, () => report(o)]; }],
  ['遅い端末(3倍遅い)', async () => { const o = await open(KENSOKU, { slow: 3 }); return [o, () => direct(o)]; }],
  ...videos(),
];

const list = [...LIGHT, ...(FULL ? HEAVY : [])].filter(([name]) => !ONLY || name.includes(ONLY)); let bad = 0; const T0 = Date.now();
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
for (const [i, [name, make]] of list.entries()) {
  const t0 = Date.now(); let o = null;
  try { const [o1, job] = await make(); o = o1; const note = await job(); console.log(`✓ ${name}(${((Date.now() - t0) / 1000).toFixed(0)}秒) ${note || ''}`); } catch (e) { bad++; console.log(`✗ ${name}(${((Date.now() - t0) / 1000).toFixed(0)}秒) ${e.message.split('\n')[0]}`); }
  if (o) { if (SHOTS) await o.page.screenshot({ path: join(SHOTS, `${i + 1}.png`) }).catch(() => {}); await o.close(); }
}
await browser.close();
console.log(`${list.length}件中 ${list.length - bad}件が通りました。${((Date.now() - T0) / 1000).toFixed(0)}秒`);
process.exit(bad ? 1 : 0);
