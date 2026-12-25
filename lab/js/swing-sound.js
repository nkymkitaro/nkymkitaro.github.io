// swing-sound.js: 素振りの音(2026-12-25 試作。lab/suburi-oto.html で使う)。
// 録音された音源(lab/sounds/。出どころは同じ場所の README.txt)を鳴らす。計算で作った音は、中山さん「音がクソすぎる」でやめた。
export const KINDS = { kazetaiko: '風と太鼓', taiko: '太鼓', take: '風と竹', kaze: '風' };
const LEAD = 0.1; // 音のいちばん強い所が、鳴り始めから何秒後か。ここが手の下り切りに合うように、その分だけ早く鳴らし始める
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class SwingSound {
  // src: 音の名前 → 読み込む場所
  constructor(src = (n) => `./sounds/${n}.wav`) { this.ctx = null; this.buf = {}; this.last = null; this.src = src; this.raw = {}; for (const k in KINDS) for (const n of [k, `${k}-hibiki`]) this.raw[n] = fetch(src(n)).then((r) => { if (!r.ok) throw new Error(n); return r.arrayBuffer(); }).catch(() => null); }
  // 音は、画面を押したときに一度これを呼ばないと鳴らない(スマホの決まり)。戻り値: 音の準備ができたら終わる
  unlock() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* 対応しない端末 */ } // iPhone の消音スイッチが入っていても鳴らす
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      const c = this.ctx.createDynamicsCompressor(); c.threshold.value = -6; c.ratio.value = 4; c.connect(this.ctx.destination); this.bus = c; // 音が重なっても割れないように
      this.ready = Promise.all(Object.entries(this.raw).map(async ([n, p]) => { const a = await p; if (a) this.buf[n] = await this.ctx.decodeAudioData(a); }));
    }
    this.ctx.resume(); return this.ready;
  }
  // 鳴らすと決めてから耳に届くまでの秒数(端末が知らせる値。知らせない端末では目安)
  get out() { const c = this.ctx; return c ? clamp(c.outputLatency || (c.baseLatency || 0.01) + 0.03, 0.01, 0.4) : 0.04; }
  // wait 秒後に、いちばん強い所が来るように鳴らす。間に合わない分は、音の頭を飛ばす。big: 振りの大きさ(1 = いつもどおり)
  play(kind, wait = 0, big = 1) {
    const c = this.ctx; if (!c || !this.buf[kind]) return;
    const b = clamp(big, 0.7, 1.3), rate = 1 - (b - 1) * 0.2 + (Math.random() - 0.5) * 0.03, d = wait - LEAD / rate; // 大きい振りほど少し低く。毎回わずかに変えて、同じ音のくり返しに聞こえないように
    const one = (n, vol) => { const g = c.createGain(); g.gain.value = vol; g.connect(this.bus); if (this.buf[n]) { const s = c.createBufferSource(); s.buffer = this.buf[n]; s.playbackRate.value = rate; s.connect(g); s.start(c.currentTime + Math.max(0, d), Math.max(0, -d) * rate); } return g; };
    one(kind, 0.7 * b); this.last = one(`${kind}-hibiki`, 0.18);
  }
  // 速さが分かったら(打った少しあと)、いま鳴っている音の響きを伸ばす。毎回かかり、速く振るほど広く響く。power: その人のふだんの速さに対する割合
  ring(power = 1) { if (this.last) this.last.gain.setTargetAtTime(0.12 + 0.88 * clamp((power - 0.7) / 0.6, 0, 1) ** 1.5, this.ctx.currentTime, 0.04); }
}
