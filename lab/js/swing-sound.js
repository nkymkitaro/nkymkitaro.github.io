// swing-sound.js: 素振りの音(2026-12-25 試作。lab/suburi-oto.html で使う)。音のファイルは使わず、その場で計算して作る。
// スマホのスピーカーは低い音(約300Hzより下)がほとんど出ないので、太鼓も200〜800Hzの響きを足してある。
export const KINDS = { taiko: '太鼓', kaze: '風を切る音', men: '面の音' };
// 音のいちばん強い所が、鳴り始めから何秒後か。ここが手の下り切りに合うように、その分だけ早く鳴らし始める
export const LEAD = { taiko: 0, kaze: 0.09, men: 0, fushi: 0, hibiki: 0 };

// いつも同じ音になるように、乱数は決まった並びを使う
function noise(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2147483648 - 1; }; }
function level(a, peak = 0.9) { let m = 0; for (const x of a) m = Math.max(m, Math.abs(x)); for (let i = 0; i < a.length; i++) a[i] *= peak / (m || 1); return a; }

function drum(sr, { sec = 0.7, f = 170, seed = 7 } = {}) {
  const a = new Float32Array(Math.round(sr * sec)), r = noise(seed), M = [[1, 0.6, 6], [1.59, 0.75, 8], [2.14, 0.7, 10], [2.65, 0.5, 12], [3.6, 0.35, 18]]; // 皮の響き: [高さの比, 強さ, 消える速さ]
  let ph = 0, lp = 0;
  for (let i = 0; i < a.length; i++) {
    const t = i / sr; ph += 2 * Math.PI * f * (1 + 0.45 * Math.exp(-t * 28)) / sr; // 打った瞬間だけ高く、すぐ落ち着く
    let x = 0; for (const [k, g, d] of M) x += g * Math.exp(-t * d) * Math.sin(ph * k);
    lp += (r() - lp) * 0.35; x += lp * 1.6 * Math.exp(-t * 90); // ばちの当たり
    a[i] = Math.tanh(x * 1.5) * Math.min(1, t * 800) * Math.min(1, (sec - t) * 20);
  }
  return level(a);
}
function whoosh(sr) {
  const sec = 0.24, a = new Float32Array(Math.round(sr * sec)), r = noise(21); let lo = 0, bp = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < a.length; i++) {
    const t = i / sr, u = t - LEAD.kaze, env = u < 0 ? Math.exp(-((u / 0.04) ** 2)) : Math.exp(-((u / 0.03) ** 2)); // ふくらんで、すぱっと切れる
    const fc = 500 + 2300 * Math.exp(-((u / 0.05) ** 2)), g = 2 * Math.sin(Math.PI * Math.min(0.2, fc / sr)); // 近づくほど高い音
    const hi = r() - lo - 0.55 * bp; bp += g * hi; lo += g * bp; y1 += (bp - y1) * 0.22; y2 += (y1 - y2) * 0.22; a[i] = y2 * env; // 耳ざわりな高い「シャー」を落とす
  }
  return level(a);
}
function strike(sr) {
  const sec = 0.45, a = new Float32Array(Math.round(sr * sec)), r = noise(33), M = [[820, 0.7, 45], [1430, 0.8, 60], [2280, 0.5, 80], [3350, 0.25, 110]]; // 竹の響き
  let lp = 0;
  for (let i = 0; i < a.length; i++) {
    const t = i / sr, n = r(); lp += (n - lp) * 0.45; let x = lp * 2.2 * Math.exp(-t * 120); // 当たった瞬間の「パッ」
    for (const [f, g, d] of M) x += g * Math.exp(-t * d) * Math.sin(2 * Math.PI * f * t);
    a[i] = Math.tanh(x * 1.6);
  }
  // 道場の響きを少し
  for (const [d, g] of [[0.023, 0.3], [0.041, 0.24], [0.067, 0.17], [0.097, 0.12], [0.139, 0.08]]) { const k = Math.round(d * sr); for (let i = a.length - 1; i >= k; i--) a[i] += a[i - k] * g; }
  for (let i = 0; i < a.length; i++) a[i] *= Math.min(1, (sec - i / sr) * 15);
  return level(a);
}
function roll(sr) { // 始まりの合図の「ドドン」
  const one = drum(sr, { sec: 0.7, f: 200, seed: 3 }), two = drum(sr, { sec: 0.95, f: 160, seed: 5 }), k = Math.round(0.16 * sr), a = new Float32Array(k + two.length);
  for (let i = 0; i < one.length; i++) a[i] += one[i] * 0.7; for (let i = 0; i < two.length; i++) a[i + k] += two[i];
  return level(a, 0.95);
}
function ring(sr) { // 毎回の音に重ねる「キーン」。打った音のあとに、澄んだ響きが伸びる
  const sec = 1.1, a = new Float32Array(Math.round(sr * sec)), M = [[1320, 0.8, 4], [1327, 0.5, 4.5], [1980, 0.6, 5.5], [2640, 0.45, 7], [3960, 0.2, 11]]; // 少しずらした2つの音で、うなりを作る
  for (let i = 0; i < a.length; i++) { const t = i / sr; let x = 0; for (const [f, g, d] of M) x += g * Math.exp(-t * d) * Math.sin(2 * Math.PI * f * t); a[i] = x * Math.min(1, t * 120) * Math.min(1, (sec - t) * 10); }
  return level(a);
}
export const wave = (kind, sr) => ({ taiko: drum, kaze: whoosh, men: strike, fushi: roll, hibiki: ring })[kind](sr);

export class SwingSound {
  constructor() { this.ctx = null; this.buf = {}; }
  // 音は、画面を押したときに一度これを呼ばないと鳴らない(スマホの決まり)
  unlock() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* 対応しない端末 */ } // iPhone の消音スイッチが入っていても鳴らす
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      for (const k of [...Object.keys(KINDS), 'fushi', 'hibiki']) { const w = wave(k, this.ctx.sampleRate), b = this.ctx.createBuffer(1, w.length, this.ctx.sampleRate); b.copyToChannel(w, 0); this.buf[k] = b; }
      const c = this.ctx.createDynamicsCompressor(); c.threshold.value = -8; c.ratio.value = 6; c.connect(this.ctx.destination); this.bus = c; // 音が重なっても割れないように
    }
    return this.ctx.resume();
  }
  // 鳴らすと決めてから耳に届くまでの秒数(端末が知らせる値。知らせない端末では目安)
  get out() { const c = this.ctx; return c ? Math.max(0.01, Math.min(0.4, c.outputLatency || (c.baseLatency || 0.01) + 0.03)) : 0.04; }
  // 打った音のあとに伸びる響き。毎回鳴り、速く振るほど大きく・高く・長く伸びる。power: その人のふだんの速さに対する割合
  ring(power = 1, wait = 0) { const u = Math.max(0, Math.min(1, (power - 0.7) / 0.7)); this._ring(wait, 0.9 + 0.3 * u, 0.06 + 0.5 * u * u); }
  _ring(wait, rate, vol) { const c = this.ctx; if (!c) return; const s = c.createBufferSource(), g = c.createGain(); s.buffer = this.buf.hibiki; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g).connect(this.bus); s.start(c.currentTime + Math.max(0, wait)); }
  // wait 秒後に、いちばん強い所が来るように鳴らす。間に合わない分は、音の頭を飛ばす。big: 振りの大きさ(1 = いつもどおり)
  play(kind, wait = 0, big = 1) {
    const c = this.ctx; if (!c || !this.buf[kind]) return;
    const s = c.createBufferSource(), g = c.createGain(), b = Math.max(0.7, Math.min(1.3, big)), rate = 1 - (b - 1) * 0.45, d = wait - LEAD[kind] / rate; // 大きい振りほど、低く、大きく
    s.buffer = this.buf[kind]; s.playbackRate.value = rate; g.gain.value = Math.min(1, 0.75 * b); s.connect(g).connect(this.bus);
    s.start(c.currentTime + Math.max(0, d), Math.max(0, -d) * rate);
  }
}
