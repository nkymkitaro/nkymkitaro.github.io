// swing-fx.js: 素振りの画のエフェクト(2026-12-26 試作。中山さん「振ってる間のエフェクト(音と画)の作り込み頼んだ」「振ってるときは、気持ちよく振ってもらうことにしよう」)。
// 筆の跡で返す。段階は swing-beat.js の level と同じ: 0 = 振りの跡、1 = 輪、2 = 赤い輪と揺れ、3 = 画面いっぱい。数字と文字は出さない。
// 骨格の計算のじゃまをしないこと: 絵は最初に1回だけ描いておき、振っている間は transform と opacity だけを動かす(1コマごとの処理はない)。
// カメラの映像の上に重ねるだけで、録画には入らない。
const INK = '12,22,54', WHITE = '255,255,255', RED = '214,35,27', PI = Math.PI;
const rnd = (a, b) => a + Math.random() * (b - a);
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
// 筆の跡を、毛の1本ずつの弧で描く。x,y: 弧の中心。hair(): { r: 半径, a: 描き始め, b: 描き終わり, w: 太さ, c: 色, o: 濃さ }。毛は入りと終わりが細く、ところどころかすれる
function hairs(x, cx, cy, n, hair) {
  x.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const { r, a, b, w, c, o, bend = 0 } = hair(i), N = Math.max(8, Math.ceil(Math.abs(b - a) * 22)), dry = rnd(0.35, 1.3), hole = rnd(0.03, 0.14); x.strokeStyle = `rgba(${c},${o})`;
    for (let j = 0; j < N; j++) {
      const u = j / N; if (u > dry && u < dry + hole) continue;
      const p = (v) => { const t = a + (b - a) * v, q = r + bend * v; return [cx + Math.cos(t) * q, cy + Math.sin(t) * q]; };
      x.lineWidth = Math.max(0.4, w * Math.min(1, u * 5 + 0.15, (1 - u) * 6 + 0.1)); x.beginPath(); x.moveTo(...p(u)); x.lineTo(...p(u + 1.15 / N)); x.stroke();
    }
  }
}
const shade = (c) => { const d = canvas(c.width, c.height), x = d.getContext('2d'); x.shadowColor = `rgba(${INK},.95)`; x.shadowBlur = 14; x.drawImage(c, 0, 0); return d; }; // 明るい道場でも白い筆が見えるように、描き終えた跡の下に紺の影を1回だけ敷く
// 振りの跡: 肩を中心に、頭の後ろから前へ、竹刀の先が通る弧。外側ほど濃く、内側は風の筋
const SL = { w: 700, h: 620, x: 220, y: 460, r: 420, a: -PI * 0.64, b: PI * 0.07 };
function drawSlash() {
  const c = canvas(SL.w, SL.h), x = c.getContext('2d');
  hairs(x, SL.x, SL.y, 26, (i) => ({ r: SL.r - i * 1.7, a: SL.a + rnd(0, 0.25) + i * 0.012, b: SL.b - rnd(0, 0.05) - i * 0.004, w: rnd(3, 6), c: WHITE, o: rnd(0.8, 1), bend: rnd(-3, 5) }));
  hairs(x, SL.x, SL.y, 70, () => { const d = Math.random() ** 1.5; return { r: SL.r - 30 - d * 170, a: SL.a + rnd(0.3, 1.3) + d * 0.35, b: SL.b - rnd(0, 0.35), w: rnd(1, 4.5) * (1.2 - d), c: Math.random() < 0.12 ? RED : WHITE, o: rnd(0.35, 0.95) * (1 - d * 0.45) }; });
  return shade(c);
}
// 輪: ひと筆で書いた円。入りは太く、終わりはかすれる
function drawRing(rgb, dark) {
  const c = canvas(520, 520), x = c.getContext('2d'), a0 = rnd(0, 6);
  hairs(x, 260, 260, 95, () => { const k = rnd(-1, 1), far = Math.random() < 0.55; return { r: 205 + k * 24, a: a0 + rnd(0, 0.12) + k * 0.05, b: a0 + (far ? rnd(5.2, 6.1) : rnd(2.5, 5.2)), w: rnd(1.5, 5.5), c: Math.random() < 0.25 ? dark : rgb, o: rnd(0.6, 1), bend: -k * 13 + 8 }; });
  return shade(c);
}
// ドカーンのときの、まわりから中心へ集まる線と、外へ飛ぶ墨
function drawBurst() {
  const c = canvas(720, 720), x = c.getContext('2d'), n = 190;
  for (let i = 0; i < n; i++) { const a = i / n * PI * 2 + rnd(-0.02, 0.02), w = rnd(0.004, 0.022), r = rnd(200, 330); x.fillStyle = `rgba(${i % 5 === 0 ? WHITE : i % 5 === 1 ? INK : RED},${rnd(0.75, 1)})`; x.beginPath(); x.moveTo(360 + Math.cos(a) * r, 360 + Math.sin(a) * r); for (const s of [-w, w]) x.lineTo(360 + Math.cos(a + s) * 520, 360 + Math.sin(a + s) * 520); x.fill(); }
  for (let i = 0; i < 130; i++) { const a = rnd(0, 6.3), r = 130 + Math.random() ** 0.7 * 210, z = rnd(0.8, 4) * (Math.random() < 0.1 ? 1.8 : 1); x.fillStyle = `rgba(${i % 3 ? RED : WHITE},1)`; x.beginPath(); x.ellipse(360 + Math.cos(a) * r, 360 + Math.sin(a) * r, z * rnd(1.5, 5), z, a, 0, 6.3); x.fill(); }
  return c;
}
const LAYER = 'position:absolute;left:0;top:0;opacity:0;will-change:transform,opacity;pointer-events:none;';
const FULL = 'position:absolute;inset:0;opacity:0;will-change:opacity;pointer-events:none;';

export class SwingFx {
  // stage: 映像の上に重ねる要素(画面いっぱい)、cam: 揺らす要素(映像の入れ物)
  constructor(stage, cam) {
    this.stage = stage; this.cam = cam; this.still = matchMedia('(prefers-reduced-motion: reduce)').matches; this.size = null; this.dir = 0; this.reach = 0; this.heat = 0; this.i = 0;
    stage.style.cssText += ';overflow:hidden;pointer-events:none;contain:strict';
    const add = (el, css) => { el.style.cssText = css + (el.width ? `;width:${el.width}px;height:${el.height}px` : ''); stage.append(el); return el; };
    this.warm = add(document.createElement('div'), `${FULL}transition:opacity 1.2s;background:radial-gradient(ellipse at center,transparent 52%,rgba(${RED},.75) 100%)`);
    this.edge = [WHITE, RED].map((c) => add(document.createElement('div'), `${FULL}box-shadow:inset 0 0 36px 10px rgb(${c})`));
    this.flash = add(document.createElement('div'), `${FULL}background:rgb(${RED})`);
    this.burst = add(drawBurst(), LAYER);
    // 跡は、入れ物を下へ、中身を同じだけ上へ動かして、上から順に現れるようにする
    const art = drawSlash(); this.slash = [0, 1].map(() => { const w = add(document.createElement('div'), LAYER + 'overflow:hidden'), c = canvas(art.width, art.height); c.getContext('2d').drawImage(art, 0, 0); c.style.cssText = 'display:block;width:100%;height:100%;will-change:transform'; w.append(c); return w; });
    this.rings = [drawRing(WHITE, '176,184,208'), drawRing(RED, '150,16,12'), drawRing(WHITE, '176,184,208')].map((c) => add(c, LAYER));
    const video = cam.matches('video') ? cam : cam.querySelector('video'); // left: 映像を横のどこに寄せて映しているか(0 = 左、0.5 = 中央)
    this.fit = () => { this.W = stage.clientWidth; this.H = stage.clientHeight; this.left = video ? (parseFloat(getComputedStyle(video).objectPosition) || 0) / 100 : 0.5; };
    new ResizeObserver(this.fit).observe(stage); this.fit();
  }
  reset() { this.size = null; this.reach = this.dir = this.heat = 0; clearTimeout(this.cool); this.warm.style.opacity = 0; for (const a of [this.stage, this.cam].flatMap((e) => e.getAnimations({ subtree: true }))) a.cancel(); }
  // 骨格が届くたびに呼ぶ。kp: 17点、w・h: その絵の大きさ、mirror: 左右を返して映しているか。体の位置と、手が前に出る向きを覚えるだけ
  pose(kp, w, h, mirror) {
    const m = (a, b) => (kp[a][2] > 0.2 && kp[b][2] > 0.2 ? [(kp[a][0] + kp[b][0]) / 2, (kp[a][1] + kp[b][1]) / 2] : null), S = m(5, 6), B = m(11, 12), A = m(9, 10); if (!S || !B) return;
    const k = Math.min(this.W / w, this.H / h), T = (B[1] - S[1]) * k; if (T < 8) return;
    const x = (this.W - w * k) * this.left + (mirror ? w - S[0] : S[0]) * k, y = (this.H - h * k) / 2 + S[1] * k; this.size = { x, y, T };
    if (A && A[1] > S[1] - (B[1] - S[1]) * 0.3 && A[1] < B[1]) { const r = (A[0] - S[0]) * k / T * (mirror ? -1 : 1); this.dir += (r - this.dir) * 0.25; } // 前に伸ばした手の向き。正面を向いていれば 0 に近い
  }
  _at() { const { W, H } = this, s = this.size || { x: W / 2, y: H * 0.45, T: Math.min(W, H) * 0.2 }; return { ...s, T: Math.max(s.T, Math.min(W, H) * 0.17) }; } // 遠くに立っても見える大きさにする
  _run(el, frames, duration, delay, easing = 'linear') { for (const a of el.getAnimations()) a.cancel(); el.animate(frames, { duration, delay: Math.max(0, delay), easing }); }
  // wait 秒後に手が下り切る。毎回の「ビュッ」
  swing(wait = 0) {
    const { x, y, T } = this._at(), f = this.dir < 0 ? -1 : 1, k = T * 2.3 / SL.r, thin = Math.max(0.3, Math.min(1, Math.abs(this.dir) * 1.6)), el = this.slash[this.i ^= 1], d = wait * 1000 - 100; // 正面を向いて振る人には、縦に細い跡
    el.style.width = `${SL.w * k}px`; el.style.height = `${SL.h * k}px`; el.style.transformOrigin = `${SL.x * k}px ${SL.y * k}px`;
    const p = `translate(${x - SL.x * k}px,${y - SL.y * k}px) scaleX(${f * thin})`, down = 'cubic-bezier(.45,0,.75,1)';
    this._run(el, [{ transform: `${p} translateY(-100%)`, opacity: 1, easing: down }, { transform: p, opacity: 1, offset: 0.25 }, { transform: p, opacity: 1, offset: 0.4, easing: 'ease-out' }, { transform: `${p} scale(1.07)`, opacity: 0 }], 480, d);
    this._run(el.firstChild, [{ transform: 'translateY(100%)', easing: down }, { transform: 'none', offset: 0.25 }, { transform: 'none' }], 480, d);
    this._run(this.edge[0], [{ opacity: 0.85 }, { opacity: 0 }], 320, wait * 1000);
    this.heat = Math.min(1, this.heat + 0.04); this.warm.style.opacity = this.heat * 0.7; // 続けるほど、まわりが熱くなる。休むと引く
    clearTimeout(this.cool); this.cool = setTimeout(() => { this.heat = 0; this.warm.style.opacity = 0; }, 3500);
  }
  // 振りのよさが分かったあとに続く画。wait 秒後
  after(level, wait = 0) {
    if (!level) return; const { x, y, T } = this._at(), d = wait * 1000, cx = x + Math.max(-1, Math.min(1, this.dir)) * T * 1.2, cy = y - T * 0.1;
    const ring = (n, size, ms, delay) => { const el = this.rings[n], p = `translate(${cx - 260}px,${cy - 260}px) rotate(${rnd(0, 360)}deg)`, s = size / 430; this._run(el, [{ transform: `${p} scale(${s * 0.3})`, opacity: 1, easing: 'cubic-bezier(.1,.7,.3,1)' }, { transform: `${p} scale(${s * 0.92})`, opacity: 1, offset: 0.45 }, { transform: `${p} scale(${s})`, opacity: 0 }], ms, delay); };
    if (level === 1) { ring(0, T * 2.6, 480, d); this._shake(d, 3, 180); return; }
    ring(1, T * (level > 2 ? 6.5 : 4), level > 2 ? 1000 : 640, d); ring(2, T * (level > 2 ? 4.2 : 2.4), level > 2 ? 800 : 520, d + 70);
    this._run(this.edge[1], [{ opacity: 1 }, { opacity: 0 }], level > 2 ? 1100 : 600, d); this._shake(d, level > 2 ? 16 : 8, level > 2 ? 560 : 300);
    if (level < 3) return;
    const q = (z) => `scale(${this.W / 720 * z},${this.H / 720 * z})`, p = `translate(${this.W / 2 - 360}px,${this.H / 2 - 360}px)`;
    this._run(this.flash, [{ opacity: this.still ? 0.3 : 0.75 }, { opacity: 0 }], 420, d);
    this._run(this.burst, [{ transform: `${p} ${q(1.7)}`, opacity: 1, easing: 'ease-out' }, { transform: `${p} ${q(1.12)}`, opacity: 1, offset: 0.12 }, { transform: `${p} ${q(1.2)}`, opacity: 1, offset: 0.55 }, { transform: `${p} ${q(1.6)}`, opacity: 0 }], 1300, d);
  }
  _shake(d, px, ms) { // 映像が、下へ打たれて戻る
    if (this.still) return; const s = 1 + px / 200, q = (a, b, k) => ({ transform: `translate(${a * px}px,${b * px}px) scale(${k})` });
    this._run(this.cam, [q(0, 0, 1), q(-0.3, 1, s), q(0.6, -0.6, s), q(-0.4, 0.4, 1 + px / 400), q(0, 0, 1)], ms, d, 'ease-out');
  }
}
