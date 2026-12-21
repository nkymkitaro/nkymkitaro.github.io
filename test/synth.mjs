// synth.mjs: swing-engine.js をブラウザなしで動かすための、合成した素振りの映像と、最小限の canvas の代わり(テスト専用)
// - 映像: 灰色の背景・紺の人(右向きに立つ)・橙の竹刀(手元を中心に回る)。手元は動かさない(剣先の速さ = 回る速さ × (全長 − 13cm) が正解になる)
// - 骨格: MoveNet と同じ17点の形で、1秒10回・少し遅れて届く(実機の pose-worker と同じ流れ)
// - 正解: 1本ごとの「打つ瞬間(竹刀が前60度まで下りた時刻)」の剣先の速さを、角度の式から直接出す
// 映像の中身はすべて作り物。端末の映像は使わない。

// ---- canvas の代わり(drawImage は面積の平均で縮める。ブラウザの縮小に近い) ----
class FakeCtx {
  constructor(cv) { this.cv = cv; this.fillStyle = '#000'; }
  fillRect(x, y, w, h) {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(this.fillStyle || '#000'); let r = 0, g = 0, b = 0;
    if (m) { const s = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]; r = parseInt(s.slice(0, 2), 16); g = parseInt(s.slice(2, 4), 16); b = parseInt(s.slice(4, 6), 16); }
    const { width: W, height: H, data: d } = this.cv;
    for (let yy = Math.max(0, y | 0); yy < Math.min(H, y + h); yy++) for (let xx = Math.max(0, x | 0); xx < Math.min(W, x + w); xx++) { const i = (yy * W + xx) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; }
  }
  drawImage(src, ...a) {
    const sW = src.videoWidth || src.width, sH = src.videoHeight || src.height, sd = src.data;
    let sx = 0, sy = 0, sw = sW, sh = sH, dx, dy, dw, dh;
    if (a.length === 2) { [dx, dy] = a; dw = sw; dh = sh; } else if (a.length === 4) { [dx, dy, dw, dh] = a; } else { [sx, sy, sw, sh, dx, dy, dw, dh] = a; }
    const { width: W, height: H, data: d } = this.cv, kx = sw / dw, ky = sh / dh;
    for (let y = 0; y < dh; y++) {
      const ty = Math.round(dy + y); if (ty < 0 || ty >= H) continue;
      const y0 = sy + y * ky, y1 = y0 + ky;
      for (let x = 0; x < dw; x++) {
        const tx = Math.round(dx + x); if (tx < 0 || tx >= W) continue;
        const x0 = sx + x * kx, x1 = x0 + kx; let r = 0, g = 0, b = 0, n = 0;
        for (let yy = Math.max(0, Math.floor(y0)); yy < Math.min(sH, Math.ceil(y1)); yy++) for (let xx = Math.max(0, Math.floor(x0)); xx < Math.min(sW, Math.ceil(x1)); xx++) { const i = (yy * sW + xx) * 4; r += sd[i]; g += sd[i + 1]; b += sd[i + 2]; n++; }
        if (!n) continue; const o = (ty * W + tx) * 4; d[o] = r / n; d[o + 1] = g / n; d[o + 2] = b / n; d[o + 3] = 255;
      }
    }
  }
  getImageData(x, y, w, h) {
    const { width: W, data: d } = this.cv, out = new Uint8ClampedArray(w * h * 4);
    for (let yy = 0; yy < h; yy++) out.set(d.subarray(((y + yy) * W + x) * 4, ((y + yy) * W + x + w) * 4), yy * w * 4);
    return { width: w, height: h, data: out };
  }
  putImageData(img, x, y) { for (let yy = 0; yy < img.height; yy++) this.cv.data.set(img.data.subarray(yy * img.width * 4, (yy + 1) * img.width * 4), ((y + yy) * this.cv.width + x) * 4); }
}
export class FakeCanvas {
  constructor(w = 300, h = 150) { this._w = w; this._h = h; this.data = new Uint8ClampedArray(w * h * 4); this._ctx = null; }
  get width() { return this._w; } set width(v) { if (v !== this._w) { this._w = v; this.data = new Uint8ClampedArray(v * this._h * 4); } }
  get height() { return this._h; } set height(v) { if (v !== this._h) { this._h = v; this.data = new Uint8ClampedArray(this._w * v * 4); } }
  getContext() { return this._ctx || (this._ctx = new FakeCtx(this)); }
}
export function installFakeDom() {
  if (!globalThis.document) globalThis.document = { createElement: (tag) => { if (tag !== 'canvas') throw new Error('synth: canvas だけ'); return new FakeCanvas(); } };
}

// ---- 場面 ----
export const SCENE = {
  W: 480, H: 270,
  bg: [96, 104, 112], // 灰色(道具の色ではない)
  body: [30, 40, 80], // 紺の稽古着(道具の色ではない)
  stick: [200, 130, 40], // 橙(竹刀の色。isToolColor の 'wood' に入る)
  hand: [255, 140], // 両手の真ん中(動かさない)
  stickPx: 100, // 手元〜剣先(画素)
  stickW: 5, // 竹刀の太さ(画素)
};
function put(d, W, x, y, c) { const i = (y * W + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
function rect(d, W, H, x0, y0, x1, y1, c) { for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) put(d, W, x, y, c); }
// 人(右向き): 頭・胴・脚。骨格の点も同じ寸法から作る
const P = { headC: [232, 78], headR: 13, sh: [[220, 98], [214, 98]], hip: [[220, 175], [214, 175]], knee: [[222, 215], [212, 215]], ank: [[224, 255], [210, 255]], elb: [[240, 120], [236, 122]] };
export function emptyFrame() { const { W, H } = SCENE, c = new FakeCanvas(W, H); const ctx = c.getContext(); ctx.fillStyle = '#' + SCENE.bg.map((v) => v.toString(16).padStart(2, '0')).join(''); ctx.fillRect(0, 0, W, H); return c; }
function personFrame() {
  const { W, H } = SCENE, c = emptyFrame(), d = c.data, b = SCENE.body;
  rect(d, W, H, 200, 95, 236, 180, b); rect(d, W, H, 204, 180, 232, 258, b);
  for (let y = -P.headR; y <= P.headR; y++) for (let x = -P.headR; x <= P.headR; x++) if (x * x + y * y <= P.headR * P.headR) put(d, W, P.headC[0] + x, P.headC[1] + y, b);
  rect(d, W, H, 230, 100, 258, 146, b); // 腕(手元まで)
  return c;
}
let PERSON = null;
// 竹刀の高さ e(度): 前に水平 0、真上 90、後ろに水平 180。右向きなので、画面の向きは (cos e, −sin e)
// arm: 実機(2026-12-14 kensoku-20261214-0916.mp4)の取り違えを真似る。振りかぶって竹刀が80度より上のとき、
//   ①竹刀の色の「腕」(長さ62・太さ8の横の帯)を、骨格の手元が端から約5分の1の所に来るように描く(実機の腕のかたまりと同じ形: 長さは竹刀の約0.9倍、手元は端の近く)(暖かい照明で肌・袖が木の色に入り、手元を囲むかたまりになった)
//   ②竹刀は、骨格の手元から20画素離れた所から描く(頂点では骨格の手元が遅れ、手・頭で竹刀の手元側が隠れた)
export function frameAt(e, { person = true, stick = true, arm = false } = {}) {
  PERSON = PERSON || personFrame();
  const { W, H } = SCENE, c = new FakeCanvas(W, H); c.data.set((person ? PERSON : emptyFrame()).data);
  c.videoWidth = W; c.videoHeight = H;
  const [hx, hy] = SCENE.hand, top = arm && e != null && e > 80;
  if (top) rect(c.data, W, H, hx - 50, hy - 3, hx + 12, hy + 5, SCENE.stick);
  if (stick && e != null) {
    const r = e * Math.PI / 180, ux = Math.cos(r), uy = -Math.sin(r), s0 = top ? 20 : 0, L = SCENE.stickPx + s0, hw = SCENE.stickW / 2;
    const x0 = Math.floor(Math.min(hx, hx + ux * L) - hw), x1 = Math.ceil(Math.max(hx, hx + ux * L) + hw), y0 = Math.floor(Math.min(hy, hy + uy * L) - hw), y1 = Math.ceil(Math.max(hy, hy + uy * L) + hw);
    for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
      const dx = x - hx, dy = y - hy, s = dx * ux + dy * uy; if (s < s0 || s > L) continue;
      if (Math.abs(dx * uy - dy * ux) <= hw) put(c.data, W, x, y, SCENE.stick);
    }
  }
  return c;
}
// 骨格(MoveNet の17点、[x, y, 確からしさ])と人の箱
export function poseKp() {
  const k = (p) => [p[0], p[1], 0.9], [hx, hy] = SCENE.hand;
  const kp = [k([P.headC[0] + 8, P.headC[1]]), k([P.headC[0] + 6, P.headC[1] - 4]), k([P.headC[0] + 2, P.headC[1] - 4]), k([P.headC[0], P.headC[1]]), k([P.headC[0] - 6, P.headC[1]]),
    k(P.sh[0]), k(P.sh[1]), k(P.elb[0]), k(P.elb[1]), k([hx, hy]), k([hx - 2, hy + 2]), k(P.hip[0]), k(P.hip[1]), k(P.knee[0]), k(P.knee[1]), k(P.ank[0]), k(P.ank[1])];
  return { kp, box: [196, 62, 262, 260] };
}

// ---- 動き(1本の面の素振り) ----
const smooth = (u) => u * u * (3 - 2 * u), dsmooth = (u) => 6 * u * (1 - u);
// 1本: 構え(kamae度)で hold 秒 → top 度まで up 秒で振りかぶる → 0.05秒 → end 度まで down 秒で振り下ろす → 構えに back 秒で戻る
export function menSwing({ kamae = 15, top = 130, end = -5, hold = 0.35, up = 0.45, stay = 0.05, down = 0.25, back = 0.3 } = {}) {
  return { kamae, top, end, hold, up, stay, down, back, dur: hold + up + stay + down + back };
}
// 動きの並び → 時刻 t の高さ(度)。正解も一緒に返す
export function program(swings, { lead = 1.0, tail = 1.0, lengthCm = 101.5, hitDeg = 60 } = {}) {
  const segs = []; let t = lead; const truth = [];
  for (const s of swings) {
    const tDown = t + s.hold + s.up + s.stay;
    segs.push({ t0: t, s });
    // 正解: 振り下ろしで高さが hitDeg になる時刻と、そのときの剣先の速さ(手元は動かないので 回る速さ × (全長 − 13cm))
    const u = solve((u) => s.top + (s.end - s.top) * smooth(u) - hitDeg), w = Math.abs(s.end - s.top) * dsmooth(u) / s.down * Math.PI / 180;
    truth.push({ tHit: tDown + u * s.down, v: w * (lengthCm - 13) / 100, small: s.top < 60 });
    t += s.dur;
  }
  const total = t + tail, k0 = swings.length ? swings[0].kamae : 15;
  const angleAt = (tt) => {
    if (tt < lead || !segs.length) return k0;
    for (const { t0, s } of segs) {
      const a = tt - t0; if (a < 0 || a >= s.dur) continue;
      if (a < s.hold) return s.kamae;
      if (a < s.hold + s.up) return s.kamae + (s.top - s.kamae) * smooth((a - s.hold) / s.up);
      if (a < s.hold + s.up + s.stay) return s.top;
      if (a < s.hold + s.up + s.stay + s.down) return s.top + (s.end - s.top) * smooth((a - s.hold - s.up - s.stay) / s.down);
      return s.end + (s.kamae - s.end) * smooth((a - s.hold - s.up - s.stay - s.down) / s.back);
    }
    return segs[segs.length - 1].s.kamae;
  };
  return { angleAt, total, truth };
}
function solve(f) { let lo = 0, hi = 1; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (f(lo) * f(m) <= 0) hi = m; else lo = m; } return (lo + hi) / 2; }

// ---- 流す: 映像を fps で1コマずつ、骨格を1秒 poseHz 回・poseLag 秒遅れで ----
export function run(engine, prog, { fps = 60, poseHz = 10, poseLag = 0.08, person = true, learnBg = true, drop = null, arm = false, blur = 0, grab = false } = {}) {
  installFakeDom();
  if (learnBg) engine.setBackground(emptyFrame());
  const { kp, box } = poseKp(), poseQ = []; let lastPoseT = -1e9;
  for (let i = 0; ; i++) {
    const t = i / fps; if (t > prog.total) break;
    if (drop && drop(i, t)) continue; // 処理が追いつかずに飛んだコマ
    while (poseQ.length && poseQ[0].at <= t) { const q = poseQ.shift(); engine.addPose(q.t, kp, SCENE.W, box, []); }
    if (person && t - lastPoseT >= 1 / poseHz - 1e-9) { lastPoseT = t; poseQ.push({ t, at: t + poseLag }); }
    // blur: 竹刀が1秒にこの角度(度)より速く回るコマでは、ぶれて竹刀が写らない(人は写る)
    const fast = blur > 0 && Math.abs(prog.angleAt(t + 0.004) - prog.angleAt(t - 0.004)) / 0.008 > blur;
    const fr = frameAt(prog.angleAt(t), { person, arm, stick: !fast }); engine.process(grab ? engine.grab(fr) : fr, t); // grab: ページの AI の経路と同じく、先に読み取った絵を渡す
  }
  // 最後に、決める前の1本を決める(ページでは時間が進めば決まる)
  for (let k = 0; k < 40; k++) { const t = prog.total + (k + 1) / fps; while (poseQ.length) { const q = poseQ.shift(); engine.addPose(q.t, kp, SCENE.W, box, []); } engine.process(frameAt(prog.angleAt(prog.total), { person, arm }), t); }
  const ds = engine.downSign();
  return { downs: engine.swings.filter((s) => s.sign === ds), pending: engine.pending.filter((q) => q.sign === ds), all: engine.swings };
}
// 数えた1本と正解を、時刻の近いもの同士で組にする(0.25秒以内)
export function match(downs, truth, tol = 0.25) {
  const used = new Set(), pairs = [], extra = [];
  for (const s of downs) {
    const tt = s.hitT != null ? s.hitT : s.t; let bi = -1, bd = tol;
    truth.forEach((g, j) => { if (!used.has(j) && Math.abs(g.tHit - tt) < bd) { bd = Math.abs(g.tHit - tt); bi = j; } });
    if (bi >= 0) { used.add(bi); pairs.push({ got: s, want: truth[bi] }); } else extra.push(s);
  }
  const missed = truth.filter((_, j) => !used.has(j));
  return { pairs, extra, missed };
}
