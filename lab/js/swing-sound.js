// swing-sound.js: 素振りの音(2026-12-25 試作。lab/suburi-oto.html で使う)。
// 録音された風切り音(lab/sounds/。出どころは同じ場所の README.txt)を鳴らす。計算で作った音は、中山さん「音がクソすぎる」でやめた。
// 中山さん「風がいいらしい。でもメリハリというか」「ドカーンみたいなのもほしい。いきなりドカーンはいらないが、いい振りには」
// 「(ドカーンは)頻度減らそう。もっと間にあるでしょ。重い音のほうが好み」
// → 毎回、すぱっと切れる重い風。そのあとに、振りのよさ(swing-beat.js の level)で ドン・ズドン・ドカーン
export const LEVELS = [['kaze', 'ビュッ', 0.6], ['don', 'ドン', 0.6], ['zudon', 'ズドン', 0.85], ['dokan', 'ドカーン', 1]]; // [音, 呼び名, 大きさ]。並びは level(0〜3)
const LEAD = 0.1; // 音のいちばん強い所が、鳴り始めから何秒後か。ここが手の下り切りに合うように、その分だけ早く鳴らし始める

export class SwingSound {
  constructor() { this.ctx = null; this.mute = false; this.buf = {}; this.raw = {}; for (const n of ['hajime', ...LEVELS.map((x) => x[0])]) this.raw[n] = fetch(`./sounds/${n}.wav?v=2`).then((r) => { if (!r.ok) throw new Error(n); return r.arrayBuffer(); }).catch(() => null); }
  // 音は、画面を押したときに一度これを呼ばないと鳴らない(スマホの決まり)。戻り値: 音の準備ができたら終わる
  unlock() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* 対応しない端末 */ } // iPhone の消音スイッチが入っていても鳴らす
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      this.ready = Promise.all(Object.entries(this.raw).map(async ([n, p]) => { const a = await p; if (a) this.buf[n] = await this.ctx.decodeAudioData(a); }));
    }
    this.ctx.resume(); return this.ready;
  }
  // 鳴らすと決めてから耳に届くまでの秒数(端末が知らせる値。知らせない端末では目安)
  get out() { const c = this.ctx; return c ? Math.max(0.01, Math.min(0.4, c.outputLatency || (c.baseLatency || 0.01) + 0.03)) : 0.04; }
  // wait 秒後に、いちばん強い所が来るように鳴らす。間に合わない分は、音の頭を飛ばす
  // heat(0〜1): 続けて振っているほど、風を少し太く、低くする(画のふちの熱さと同じ値。2026-12-26)
  swing(wait = 0, heat = 0) { this._go('kaze', wait, LEVELS[0][2] * (0.85 + 0.35 * heat), 1.04 - 0.1 * heat + (Math.random() - 0.5) * 0.06); } // 毎回わずかに高さを変えて、同じ音のくり返しに聞こえないように
  after(level, wait = 0) { if (level > 0) this._go(LEVELS[level][0], wait, LEVELS[level][2], level > 2 ? 1 : 1 + (Math.random() - 0.5) * 0.05); } // 風のあとに続く音
  close() { if (this.ctx) this.ctx.close(); this.ctx = null; this.buf = {}; } // メモリを空ける。このあとは使わない
  start() { this._go('hajime', LEAD, 1, 1); }
  _go(n, wait, vol, rate) {
    const c = this.ctx; if (!c || this.mute || !this.buf[n]) return;
    const s = c.createBufferSource(), g = c.createGain(), d = wait - LEAD / rate; s.buffer = this.buf[n]; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g).connect(c.destination);
    s.start(c.currentTime + Math.max(0, d), Math.min(0.095, Math.max(0, -d)) * rate); // 遅い端末でも、音の山は必ず残す
  }
}
