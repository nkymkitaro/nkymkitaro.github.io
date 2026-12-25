// swing-sound.js: 素振りの音(2026-12-25 試作。lab/suburi-oto.html で使う)。
// 録音された風切り音(lab/sounds/。出どころは同じ場所の README.txt)を鳴らす。計算で作った音は、中山さん「音がクソすぎる」でやめた。
// 中山さん「風がいいらしい。でもメリハリというか」「ドカーンみたいなのもほしい。いきなりドカーンはいらないが、いい振りには」
// → ふだんは、すぱっと切れる風。いい振りの1本だけ、そのあとに「ドカーン」
export const KINDS = { surudoi: 'するどい風', omoi: '重い風' };
const LEAD = 0.1; // 音のいちばん強い所が、鳴り始めから何秒後か。ここが手の下り切りに合うように、その分だけ早く鳴らし始める

export class SwingSound {
  constructor() { this.ctx = null; this.buf = {}; this.raw = {}; for (const n of ['hajime', 'dokan', ...Object.keys(KINDS)]) this.raw[n] = fetch(`./sounds/${n}.wav`).then((r) => { if (!r.ok) throw new Error(n); return r.arrayBuffer(); }).catch(() => null); }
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
  swing(kind, wait = 0) { this._go(kind, wait, 0.6, 1 + (Math.random() - 0.5) * 0.06); } // 毎回わずかに高さを変えて、同じ音のくり返しに聞こえないように
  boom(wait = 0) { this._go('dokan', wait, 1, 1); } // いい振りの1本。風より大きく
  start() { this._go('hajime', LEAD, 0.8, 1); }
  _go(n, wait, vol, rate) {
    const c = this.ctx; if (!c || !this.buf[n]) return;
    const s = c.createBufferSource(), g = c.createGain(), d = wait - LEAD / rate; s.buffer = this.buf[n]; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g).connect(c.destination);
    s.start(c.currentTime + Math.max(0, d), Math.min(0.095, Math.max(0, -d)) * rate); // 遅い端末でも、音の山は必ず残す
  }
}
