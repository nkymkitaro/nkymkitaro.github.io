// replay-video.mjs: 実機の動画を1コマずつ SwingEngine に流し、数えた1本ごとの時刻と速さを出す。正解のファイルがあれば答え合わせもする
// 動かし方(リポジトリの一番上で。ffmpeg と ffprobe が要る。骨格のために一度だけ `npm install`):
//   node test/replay-video.mjs 動画.mp4 [--truth 正解.json] [--debug 3.22,3.25] [--lag 0.08] [--rows 1コマごと.json] [--ai] [--every 2] [--pose-hz 10]
// - 骨格は lab/models の MoveNet を onnxruntime-node で動かす。前処理・後処理・切り出しは pose-worker.js と lab/speedometer.html の maybePose と同じ。
//   1秒10回、lag 秒遅れて届く(実機の流れと同じ)。onnxruntime-node がなければ骨格なしで動かす(結果は大きく変わる)
// - 設定はページの「動画で試す」と同じ(道具=木の色、101.5cm、骨格オン、背景は少しずつ覚える)。ただし処理の遅れで飛ぶコマはない(全部のコマを流す)
// - --debug: その時刻のコマで、エンジンが見ている絵(縮めた絵・道具の色の画素=水色・選んだ向き=赤・手元=青・かたまりの両端=黄)を test/out/ に PNG で書き出す
// - --rows: 1コマごとの [時刻, 竹刀の向き(度。画面の座標), 扇を使った(1), 剣先の速さ, 手元(処理の座標)] を JSON に書き出す。--ai のときは最後に [切り出し, 手元側の端, 剣先, 自信](映像の座標。モデルを使わなかったコマは null)
// - --ai: ページの見つけ方「AI」と同じく、竹刀のモデル(lab/models/swordnet_v1.onnx)の2点から向きを出す(sword-worker.js と lab/speedometer.html の aiCrop・aiDone と同じ。待ち時間は動画の時刻で数える)
// - --ai-every N: 処理するコマのうち N コマに1コマだけモデルを使い、ほかは色で探す(モデルの計算中のコマを捨てずに処理する案の試し)
// - --ai-only: AI が竹刀を見つけないコマでは、色で探した向きを使わない(エンジンの aiOnly。色をやめた場合の試し)
// - --ai-conf: AI の答えを使う自信のしきい値(ページは0.3)
// - --ai-orient: 骨格の手首に近い端を手元にする(AI の手元と剣先の入れ替わりを直す案の試し)
// - --ai-model: 竹刀のモデルのファイルを替える(学習し直したモデルの試し。省略で lab/models/swordnet_v1.onnx)
// - --old-eng: AI の答えのあるコマを「ゆれ・人なし」で捨てる、穴をはさんだ向きをそろえない(2026-12-15 より前のエンジン。比べる用)
// - --ai-flip: AI の半回転の取り違えを裏返す(エンジンの aiFlip。学習し直したモデル用)。--no-aikeep / --no-unwrap: 2026-12-15 の直しを1つずつ切る
// - --gap-miss N: 見えないコマをはさんで速さを出してよい、見えないコマの数(ふだん3)
// - --ai-guard: AI の向きの飛び・手元と剣先の取り違えを除く(エンジンの aiGuard。試し)
// - --every N: N コマに1コマだけ処理する(端末の処理が追いつかないときの再現。診断の「処理 ○コマ/秒」がカメラの半分なら 2)。--pose-hz: 骨格の回数(1秒。実機の診断の「骨格 ○回/秒」)
// 動画はどこにも送らない。結果は画面に出すだけ(--json で JSON)
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { installFakeDom, FakeCanvas } from './synth.mjs';

const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const FILE = args.find((a, i) => !a.startsWith('--') && (i === 0 || !args[i - 1].startsWith('--')));
if (!FILE) { console.error('使い方: node test/replay-video.mjs 動画.mp4 [--truth 正解.json] [--debug 秒,秒] [--lag 0.08] [--json]'); process.exit(2); }
const LAG = parseFloat(opt('--lag') || '0.08'), POSE_DT = 1 / parseFloat(opt('--pose-hz') || '10'), EVERY = parseInt(opt('--every') || '1', 10), AI = args.includes('--ai'), AI_EVERY = parseInt(opt('--ai-every') || '1', 10), AI_CONF = parseFloat(opt('--ai-conf') || '0.3'), AI_ORIENT = args.includes('--ai-orient'), DBG = (opt('--debug') || '').split(',').filter(Boolean).map(Number);
const STEADY = process.argv.includes('--crop-steady'), CSW = process.argv.includes('--crop-sword'), swLens = [];
const OUT = new URL('./out/', import.meta.url).pathname, ROWS = opt('--rows') ? [] : null;

installFakeDom();
const { SwingEngine } = await import('../lab/js/swing-engine.js');
let ort = null; try { ort = createRequire(import.meta.url)('onnxruntime-node'); } catch (e) { console.error('onnxruntime-node がないので、骨格なしで動かします(npm install で入る)'); }
const sess = ort ? await ort.InferenceSession.create(new URL('../lab/models/movenet_multipose_lightning_1.onnx', import.meta.url).pathname) : null;
const swSess = AI && ort ? await ort.InferenceSession.create(opt('--ai-model') || new URL('../lab/models/swordnet_v1.onnx', import.meta.url).pathname) : null;
if (AI && !swSess) { console.error('--ai には onnxruntime-node が要ります'); process.exit(2); }

const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'json', FILE]));
const VW = info.streams[0].width, VH = info.streams[0].height;
const pts = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', FILE]).toString().trim().split('\n').map((s) => parseFloat(s)); // parseFloat: ffprobe が「0.000,」のように後ろに , を付けることがある(iPhone の録画)

// pose-worker.js と同じ
async function pose(bitmap, crop, prefer) {
  const r = crop ? { x: crop[0], y: crop[1], w: crop[2], h: crop[3] } : { x: 0, y: 0, w: bitmap.width, h: bitmap.height };
  let W = 256, sc = W / r.w, ch = Math.round(r.h * sc), H = Math.ceil(ch / 32) * 32;
  if (H > 512) { W = Math.floor(W * 512 / H / 32) * 32 || 128; sc = W / r.w; ch = Math.round(r.h * sc); H = Math.ceil(ch / 32) * 32; }
  const cv = new FakeCanvas(W, H), cx = cv.getContext(); cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H); cx.drawImage(bitmap, r.x, r.y, r.w, r.h, 0, 0, W, ch);
  const px = cv.data, d = new Int32Array(W * H * 3); for (let i = 0, j = 0; i < px.length; i += 4) { d[j++] = px[i]; d[j++] = px[i + 1]; d[j++] = px[i + 2]; }
  const o = (await sess.run({ input: new ort.Tensor('int32', d, [1, H, W, 3]) })).output_0.data;
  let best = null, area = 0, bbox = null; const boxes = [];
  for (let p = 0; p < 6; p++) {
    const q = o.subarray(p * 56, p * 56 + 56); if (q[55] < 0.15) continue;
    const b = [q[52] * W / sc + r.x, q[51] * H / sc + r.y, q[54] * W / sc + r.x, q[53] * H / sc + r.y]; boxes.push(b);
    let a = (q[54] - q[52]) * (q[53] - q[51]);
    if (prefer) { const ph = prefer[3] - prefer[1], dc = Math.hypot((b[0] + b[2] - prefer[0] - prefer[2]) / 2, (b[1] + b[3] - prefer[1] - prefer[3]) / 2) / Math.max(1, ph), hr = (b[3] - b[1]) / Math.max(1, ph); a = 1 / (1 + dc * 3 + Math.abs(Math.log(Math.max(0.05, hr))) * 2); }
    if (a <= area) continue; area = a; bbox = b;
    best = []; for (let k = 0; k < 17; k++) best.push([q[k * 3 + 1] * W / sc + r.x, q[k * 3] * H / sc + r.y, q[k * 3 + 2]]);
  }
  return { kp: best, box: bbox, others: boxes.filter((b) => b !== bbox) };
}

function writeDebug(eng, t) { // エンジンの見ている絵を3倍にして PNG に
  const dd = eng.debug, W = dd.W, H = dd.H, img = eng.cx.getImageData(0, 0, W, H).data, S = 3, out = Buffer.alloc(W * S * H * S * 3);
  for (let y = 0; y < H * S; y++) for (let x = 0; x < W * S; x++) { const p = (y / S | 0) * W + (x / S | 0), o = (y * W * S + x) * 3, m = dd.mask[p]; out[o] = m ? 0 : img[p * 4]; out[o + 1] = m ? 255 : img[p * 4 + 1]; out[o + 2] = m ? 255 : img[p * 4 + 2]; }
  const dot = (q, c) => { if (!q) return; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const X = Math.round(q[0] * S) + dx, Y = Math.round(q[1] * S) + dy; if (X >= 0 && Y >= 0 && X < W * S && Y < H * S) out.set(c, (Y * W * S + X) * 3); } };
  if (dd.ang != null && dd.hand) for (let k = 0; k < 60; k++) dot([dd.hand[0] + Math.cos(dd.ang) * k, dd.hand[1] + Math.sin(dd.ang) * k], [255, 0, 0]);
  dot(dd.hand, [0, 0, 255]); dot(dd.p0, [255, 255, 0]); dot(dd.p1, [255, 255, 0]);
  mkdirSync(OUT, { recursive: true }); const ppm = `${OUT}dbg-${t.toFixed(3)}.ppm`;
  writeFileSync(ppm, Buffer.concat([Buffer.from(`P6 ${W * S} ${H * S} 255\n`), out]));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', ppm, ppm.replace(/\.ppm$/, '.png')]); rmSync(ppm);
}

// 竹刀のモデル(sword-worker.js と同じ): 元の映像の crop=[x0,y0,一辺] を192×192(外は灰色)にして、手元側の端・剣先と確からしさを返す
const SS = 192, SG = 48;
function swPeak(h, k) { let mx = -1e9; const o = k * SG * SG; for (let i = 0; i < SG * SG; i++) if (h[o + i] > mx) mx = h[o + i]; let sw = 0, sx = 0, sy = 0; for (let y = 0; y < SG; y++) for (let x = 0; x < SG; x++) { const w = Math.exp((h[o + y * SG + x] - mx) * 8); sw += w; sx += w * x; sy += w * y; } return [sx / sw * 4, sy / sw * 4, 1 / (1 + Math.exp(-mx))]; }
// 剣先の候補(熱の山)をいくつか出し、手元からまっすぐな棒でつながっている候補を選ぶ(--tip-pick)
const TIPPICK = process.argv.includes('--tip-pick'), TP_W = parseFloat(opt('--tp-w') || '1');
function lum(d, x, y) { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= SS || y >= SS) return null; const i = (y * SS + x) * 4; return [d[i], d[i + 1], d[i + 2]]; }
function rodScore(d, g, t) { // 線の上と、その両脇(±3px)の色の差が、線に沿ってずっと続くか
  const dx = t[0] - g[0], dy = t[1] - g[1], L = Math.hypot(dx, dy); if (L < 8) return 0; const nx = -dy / L, ny = dx / L; let n = 0, hit = 0;
  for (let s = 0.15; s <= 0.95; s += 0.05) {
    const x = g[0] + dx * s, y = g[1] + dy * s, c = lum(d, x, y), l = lum(d, x + nx * 4, y + ny * 4), r = lum(d, x - nx * 4, y - ny * 4); if (!c || !l || !r) continue; n++;
    const dl = Math.hypot(c[0] - l[0], c[1] - l[1], c[2] - l[2]), dr = Math.hypot(c[0] - r[0], c[1] - r[1], c[2] - r[2]); if (Math.min(dl, dr) > 18) hit++;
  }
  return n >= 5 ? hit / n : 0;
}
function lineScore(h, g, t) { // 3つ目の出力(竹刀の線)が、手元から候補までずっと続いているか(線の上の確からしさの、下から2割の値)
  const o = 2 * SG * SG, v = []; for (let s = 0.1; s <= 0.9; s += 0.05) { const x = Math.round((g[0] + (t[0] - g[0]) * s) / 4), y = Math.round((g[1] + (t[1] - g[1]) * s) / 4); if (x < 0 || y < 0 || x >= SG || y >= SG) continue; v.push(1 / (1 + Math.exp(-h[o + y * SG + x]))); }
  if (v.length < 5) return 0; v.sort((p, q) => p - q); return v[Math.floor(v.length * 0.2)];
}
function tipPick(h, a, d) {
  const o = SG * SG, pk = [];
  for (let y = 1; y < SG - 1; y++) for (let x = 1; x < SG - 1; x++) { const v = h[o + y * SG + x]; let m = true; for (let j = -1; j <= 1 && m; j++) for (let i = -1; i <= 1; i++) if ((i || j) && h[o + (y + j) * SG + x + i] > v) { m = false; break; } if (m) pk.push([v, x, y]); }
  pk.sort((p, q) => q[0] - p[0]); const top = pk.slice(0, 5).filter((p) => p[0] > pk[0][0] - 4);
  let best = null;
  for (const [v, x, y] of top) {
    let sw = 0, sx = 0, sy = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= SG || Y >= SG) continue; const w = Math.exp((h[o + Y * SG + X] - v) * 8); sw += w; sx += w * X; sy += w * Y; }
    const t = [sx / sw * 4, sy / sw * 4], cf = 1 / (1 + Math.exp(-v)), rs = h.length >= 3 * o ? lineScore(h, a, t) : rodScore(d, a, t), sc = cf * (0.2 + TP_W * rs);
    if (!best || sc > best.sc) best = { sc, t, cf };
  }
  return [best.t[0], best.t[1], best.cf];
}
async function sword(video, crop) {
  const [x0, y0, side] = crop, cv = new FakeCanvas(SS, SS), cx = cv.getContext(); cx.fillStyle = '#777'; cx.fillRect(0, 0, SS, SS); cx.drawImage(video, x0, y0, side, side, 0, 0, SS, SS);
  const d = cv.data, b = new Float32Array(SS * SS * 3); for (let i = 0, o = 0; i < d.length; i += 4) { b[o++] = d[i]; b[o++] = d[i + 1]; b[o++] = d[i + 2]; }
  const h = (await swSess.run({ image: new ort.Tensor('float32', b, [1, SS, SS, 3]) })).heat.data, a = swPeak(h, 0), k = side / SS;
  const c = TIPPICK ? tipPick(h, a, d) : swPeak(h, 1);
  return { grip: [x0 + a[0] * k, y0 + a[1] * k], tip: [x0 + c[0] * k, y0 + c[1] * k], conf: [a[2], c[2]] };
}
// lab/speedometer.html の aiCropFromPose・aiCrop と同じ(骨格は処理の座標 PW×PH で持つので、映像の座標に直す)
const aiTL = []; // AI が竹刀を見つけたか(時刻, 0/1)。1本ごとの確かさに使う
let aiSwapN = 0, aiRow = null, annoKp = null, lastAi = null, aiSide = 0, aiN = 0, aiOkN = 0;
function aiCrop(t) {
  let fromPose = null;
  if (annoKp && t - annoKp.at <= 1.5) {
    const sx = VW / PW, sy = VH / PH, k = (j) => annoKp.kp[j], ok = (j) => k(j) && k(j)[2] > 0.2, P = (j) => [k(j)[0] * sx, k(j)[1] * sy];
    const sh = [5, 6].filter(ok).map(P), hp = [11, 12].filter(ok).map(P), wr = [9, 10].filter(ok).map(P);
    if (sh.length) {
      const mean = (a) => [a.reduce((m, q) => m + q[0], 0) / a.length, a.reduce((m, q) => m + q[1], 0) / a.length], S = mean(sh);
      let T = hp.length ? Math.hypot(S[0] - mean(hp)[0], S[1] - mean(hp)[1]) : 0; if (sh.length === 2) T = Math.max(T, 2 * Math.hypot(sh[0][0] - sh[1][0], sh[0][1] - sh[1][1]));
      if (T >= 5) { const c = wr.length ? mean(wr) : S, side = 6 * T; fromPose = [c[0] - side / 2, c[1] - side / 2, side]; }
    }
  }
  if (fromPose) aiSide = aiSide ? aiSide * 0.8 + fromPose[2] * 0.2 : fromPose[2];
  if (CSW && aiSide) { // 竹刀の長さ(最近2秒の自信のある答えの中央値)から一辺を決め直す。縮めるだけ(骨格の一辺の 0.65〜1 倍)
    while (swLens.length && t - swLens[0][0] > 2) swLens.shift();
    if (swLens.length >= 5) { const L = swLens.map((q) => q[1]).sort((a, b) => a - b)[swLens.length >> 1]; aiSide = Math.min(aiSide, Math.max(L / 0.36, aiSide * 0.65)); }
  }
  if (lastAi && lastAi.ok && t - lastAi.at < 0.4 && aiSide) { const g = lastAi.grip; return [g[0] - aiSide / 2, g[1] - aiSide / 2, aiSide]; }
  if (fromPose && aiSide && STEADY) { const cx = fromPose[0] + fromPose[2] / 2, cy = fromPose[1] + fromPose[2] / 2; return [cx - aiSide / 2, cy - aiSide / 2, aiSide]; } // 骨格から決め直すときも、大きさはならした値(1コマの骨格の乱れで切り出しが急に小さくなり、腕を竹刀と取り違えていた。2026-12-15)
  return fromPose;
}

// ページと同じ設定
const eng = new SwingEngine({ lengthCm: 101.5, color: 'wood', width: 320 }); eng.needPerson = !!sess; if (args.includes('--ai-only')) eng.aiOnly = true; if (args.includes('--ai-guard')) eng.aiGuard = true; if (args.includes('--old-eng')) { eng.aiKeep = false; eng.unwrapGap = false; eng.aiFlip = false; } if (args.includes('--no-aikeep')) eng.aiKeep = false; if (args.includes('--no-unwrap')) eng.unwrapGap = false; if (args.includes('--ai-flip')) eng.aiFlip = true; if (opt('--gap-miss')) eng.gapMissMax = parseInt(opt('--gap-miss'), 10); if (opt('--ai-move')) eng.aiMoveMin = parseFloat(opt('--ai-move')); if (opt('--vcount')) eng.vCount = parseFloat(opt('--vcount')); if (opt('--ai-step')) eng.aiSpanStep = parseFloat(opt('--ai-step')); if (opt('--ai-still-n')) eng.aiStillMinN = parseInt(opt('--ai-still-n'), 10); if (args.includes('--win1')) eng.winMin1 = true; if (args.includes('--ai-lite')) eng.aiLite = true;
let cur = 0; const rej = []; { const r0 = eng._rej.bind(eng); eng._rej = (why) => { r0(why); rej.push([+cur.toFixed(3), why]); }; }
const ps = Math.min(1, 480 / Math.max(VW, VH)), PW = Math.round(VW * ps), PH = Math.round(VH * ps);
let lastPose = -1e9, prevBox = null, fi = 0; const poseQ = [];
const ff = spawn('ffmpeg', ['-v', 'error', '-i', FILE, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
const FB = VW * VH * 4; let buf = Buffer.alloc(0);
for await (const chunk of ff.stdout) {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length >= FB) {
    const f = Buffer.from(buf.subarray(0, FB)); buf = buf.subarray(FB);
    const t = pts[fi++]; cur = t;
    const video = new FakeCanvas(VW, VH); video.data = new Uint8ClampedArray(f.buffer, f.byteOffset, f.length); video.videoWidth = VW; video.videoHeight = VH;
    while (poseQ.length && poseQ[0].at <= t) { const q = poseQ.shift(); if (q.r.kp) { eng.addPose(q.t, q.r.kp, PW, q.r.box, q.r.others); prevBox = q.r.box; annoKp = { kp: q.r.kp, at: q.at }; } else prevBox = null; }
    if ((fi - 1) % EVERY) continue; // 処理が追いつかずに飛ぶコマ(--every)
    if (AI) { // ページの aiFrame・aiDone と同じ。切り出せないときは色で探す
      const crop = (fi - 1) % (EVERY * AI_EVERY) ? null : aiCrop(t); eng.aiAng = null; eng.aiTip = null; aiRow = null;
      if (crop) { const d = await sword(video, crop), ok = d.conf[0] > AI_CONF && d.conf[1] > AI_CONF && Math.hypot(d.tip[0] - d.grip[0], d.tip[1] - d.grip[1]) > 8; lastAi = { grip: d.grip, ok, at: t }; if (ok && d.conf[0] > 0.5 && d.conf[1] > 0.5) swLens.push([t, Math.hypot(d.tip[0] - d.grip[0], d.tip[1] - d.grip[1])]); aiRow = [crop.map((x) => Math.round(x)), d.grip.map((x) => +x.toFixed(1)), d.tip.map((x) => +x.toFixed(1)), d.conf.map((x) => +x.toFixed(3))]; aiN++; if (ok) aiOkN++; aiTL.push([t, ok ? 1 : 0]); let g = d.grip, tp = d.tip;
        if (ok && AI_ORIENT && annoKp) { // 骨格の手首に近い端を手元にする(手元と剣先の入れ替わりを直す)
          const sx = VW / PW, sy = VH / PH, w = [9, 10].map((j) => annoKp.kp[j]).filter((q) => q && q[2] > 0.2).map((q) => [q[0] * sx, q[1] * sy]);
          if (w.length) { const h = [w.reduce((m, q) => m + q[0], 0) / w.length, w.reduce((m, q) => m + q[1], 0) / w.length]; if (Math.hypot(tp[0] - h[0], tp[1] - h[1]) < Math.hypot(g[0] - h[0], g[1] - h[1])) { [g, tp] = [tp, g]; aiSwapN++; } }
        }
        eng.aiAng = ok ? Math.atan2(tp[1] - g[1], tp[0] - g[0]) : null; eng.aiTip = ok ? tp : null; }
    }
    const want = DBG.some((x) => Math.abs(x - t) < 0.017);
    eng.process(video, t, { keepDebug: want }); if (want && eng.debug) writeDebug(eng, t);
    if (ROWS) { const sm = eng.samples[eng.samples.length - 1]; ROWS.push([+t.toFixed(3), sm && sm.t === t && sm.ang != null ? +(sm.ang * 180 / Math.PI).toFixed(1) : null, sm && sm.t === t && sm.fan ? 1 : 0, +eng.speed.toFixed(2), eng.lastHand ? eng.lastHand.map((v) => +v.toFixed(1)) : null].concat(AI ? [aiRow] : [])); }
    if (sess && t - lastPose >= POSE_DT && !poseQ.length) { // 骨格は1秒10回。前の結果がまだなら送らない(ページと同じ)
      lastPose = t; const pc = new FakeCanvas(PW, PH); pc.getContext().drawImage(video, 0, 0, PW, PH);
      let crop = null;
      if (prevBox) { const bw = prevBox[2] - prevBox[0], bh = prevBox[3] - prevBox[1], cx = (prevBox[0] + prevBox[2]) / 2, w2 = Math.max(bw * 2, bh * 1.2), y0 = Math.max(0, prevBox[1] - bh * 0.6), y1 = Math.min(PH, prevBox[3] + bh * 0.15), x0 = Math.max(0, cx - w2 / 2); crop = [x0, y0, Math.min(PW, cx + w2 / 2) - x0, y1 - y0]; }
      poseQ.push({ t, at: t + LAG, r: await pose(pc, crop, prevBox) });
    }
  }
}
eng._flush(cur + 10); // 最後の決める前の1本を決める
const ds = eng.downSign(), downs = eng.swings.filter((s) => s.sign === ds).concat(eng.pending.filter((q) => q.sign === ds)).sort((a, b) => a.t - b.t);
const aiFrac = (t) => { const w = aiTL.filter((q) => q[0] >= t - 0.6 && q[0] <= t + 0.1); return w.length ? +(w.reduce((m, q) => m + q[1], 0) / w.length).toFixed(2) : null; };
const list = downs.map((s) => ({ t: +s.t.toFixed(3), hitT: s.hitT != null ? +s.hitT.toFixed(3) : null, v: +s.v.toFixed(2), capped: !!s.capped, lowFps: !!s.lowFps, aiFrac: aiFrac(s.hitT != null ? s.hitT : s.t) }));

let report = null;
const truthFile = opt('--truth');
if (truthFile) { // 打つ瞬間の時刻で組にする(0.2秒以内)
  const truth = JSON.parse(readFileSync(truthFile, 'utf8')).swings, used = new Set(), extra = [];
  for (const s of list) { const tt = s.hitT != null ? s.hitT : s.t; let bi = -1, bd = 0.2; truth.forEach((g, j) => { if (!used.has(j) && Math.abs(g.t - tt) < bd) { bd = Math.abs(g.t - tt); bi = j; } }); if (bi >= 0) { used.add(bi); s.truth = truth[bi].t; } else extra.push(s); }
  report = { truth: truth.length, hit: used.size, missed: truth.filter((_, j) => !used.has(j)).map((g) => g.t), extra: extra.map((s) => s.t) };
}
const result = { file: FILE.split('/').pop(), frames: fi, pose: !!sess, ai: AI ? { asked: aiN, ok: aiOkN, swapped: aiSwapN } : null, front: eng.front(), count: list.length, swings: list, report, why: eng.why, rejected: rej };
if (ROWS) writeFileSync(opt('--rows'), JSON.stringify(ROWS));
if (args.includes('--json')) console.log(JSON.stringify(result, null, 1));
else {
  console.log(`${result.file}: ${fi}コマ、骨格${sess ? 'あり' : 'なし'}、数えた本数 ${list.length}`);
  for (const s of list) console.log(`  ${s.t.toFixed(2)}秒 ${s.v.toFixed(1)}m/秒${s.hitT == null ? ' (打つ瞬間が取れず)' : ''}${s.capped ? ' (頭打ち)' : ''}${truthFile ? (s.truth != null ? ' ○' : ' × 正解にない') : ''}`);
  if (report) console.log(`答え合わせ: 正解 ${report.truth}本、合う ${report.hit}本、数え落とし ${report.missed.length}本 [${report.missed.join(', ')}]、余計 ${report.extra.length}本 [${report.extra.join(', ')}]`);
  console.log(`数えなかった理由: ${JSON.stringify(rej.reduce((m, [, w]) => ((m[w] = (m[w] || 0) + 1), m), {}))}`);
}
