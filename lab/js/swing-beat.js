// swing-beat.js: 素振りの振り下ろしを、その場で見つけて「音を鳴らす時刻」を返す(2026-12-25 試作。lab/suburi-oto.html で使う)。
// 竹刀の数え(swing-engine.js)は決まるまで0.2〜0.6秒かかり、音には間に合わない。手首は竹刀より先に下り始めるので、
// 手首の高さ(swing-recount.js の wristHeight。0 = 肩、+ が上、胴の長さが1)だけを見て、下り始めを合図にする。
// 本数はここでは決めない(振り終わってから finalCount で数え直す)。
const RISE = 0.25; // これだけ上がったら、振りかぶったとみなす
const SMALL = 0.4; // その回のふつうの振りに対して、これより小さい上がりは鳴らさない(竹刀を持ち直す動きなど)
const GAP = 0.25; // 続けて鳴らす間の下限(秒)
// 振りのよさ(level)。その人のふだんの速さに対して決める。0 = 風だけ、1 = ドン、2 = ズドン、3 = ドカーン
// 初めの6本は、ふだんの速さを知る間なので 0。ドカーンは、ズドンの中でも直近30本でいちばん速い振りだけ。15本目からで、一度出たら25本は空ける
const DON = 1.08, ZUDON = 1.25, WARM = 6, TOP = { from: 15, last: 30, rest: 25 };
const mid = (a) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };

export class SwingBeat {
  constructor() { this.reset(); }
  reset() {
    this.up = false; this.low = Infinity; this.top = 0; this.from = 0; this.prev = null; this.lastAt = -9;
    this.rises = []; this.leads = [0.08]; // leads: 合図から、手が8割下りるまでの秒数(この人のこれまで)
    this.speeds = []; this.topAt = -99; this.fall = null;
  }
  // t: そのコマを撮った時刻(秒)、y: 手首の高さ(見えないときは null)、now: いまの時刻(同じ時計)、
  // out: 鳴らすと決めてからスピーカーに届くまでの秒数。
  // 戻り値: 振り下ろしを見つけたら { at: 鳴らす時刻(now 以降), hit: 手が下り切るころの時刻, late: 間に合わなかった秒数 }、なければ null
  // done に、振り終わった1本の { speed, best, level } を渡す。best: その回でいちばん速い。level: 振りのよさ(0〜3)
  // 振る速さは下り切るまで分からないので、打ってから約0.3秒後に届く
  push(t, y, now, out = 0, done = null) {
    const p = this.prev;
    if (y == null || (p && t <= p[0])) return null;
    if (p && t - p[0] > 0.6) { this.up = false; this.low = y; this.fall = null; this.prev = [t, y]; return null; } // 長く見えなかった
    this.prev = [t, y];
    this._fall(t, y, p, done);
    if (!this.up) {
      if (y < this.low) this.low = y;
      if (y > this.low + RISE) { this.up = true; this.top = y; this.from = this.low; }
      return null;
    }
    if (y > this.top) { this.top = y; return null; }
    const D = out + now - t > 0.17 ? 0.15 : 0.25; // 間に合いにくい端末では、下り始めで早めに合図を出す
    if (y > this.top - D) return null;
    this.up = false; this.low = y;
    const rise = this.top - this.from, usual = this.rises.length >= 4 ? mid(this.rises.slice(-20)) : 0;
    if (rise < usual * SMALL) return null;
    // コマの間を直線でつないで、D だけ下りた時刻を出す(コマの荒さで音がばらつかないように)
    const cut = this.top - D, tc = p && p[1] > y ? Math.min(t, Math.max(p[0], p[0] + (p[1] - cut) / (p[1] - y) * (t - p[0]))) : t;
    this.rises.push(rise);
    const hit = tc + mid(this.leads.slice(-9)), want = hit - out, at = Math.max(now, want);
    if (tc - this.lastAt < GAP) return null;
    this.lastAt = tc; this.fall = { tc, top: this.top, pts: p ? [p, [t, y]] : [[t, y]] };
    return { at, hit, late: at - want };
  }
  // 下り切るまで見て、次から使う「合図から8割までの時間」と、振りの速さを覚える
  _fall(t, y, p, done) {
    const f = this.fall; if (!f) return;
    if (y < p[1] && t - f.tc < 0.6) { f.pts.push([t, y]); return; }
    this.fall = null; const P = f.pts, end = P[P.length - 1][1], goal = f.top - 0.8 * (f.top - end);
    let v = 0; for (let i = 1; i < P.length; i++) {
      v = Math.max(v, (P[i - 1][1] - P[i][1]) / (P[i][0] - P[i - 1][0]));
      if (P[i - 1][1] >= goal && P[i][1] <= goal && P[i - 1][1] > P[i][1]) this.leads.push(Math.max(0, Math.min(0.25, P[i - 1][0] + (P[i - 1][1] - goal) / (P[i - 1][1] - P[i][1]) * (P[i][0] - P[i - 1][0]) - f.tc)));
    }
    const before = this.speeds, best = before.length >= 10 && v > Math.max(...before) * 1.05;
    const n = before.length, r = n >= WARM ? v / mid(before.slice(-20)) : 0; let level = r >= ZUDON ? 2 : r >= DON ? 1 : 0;
    if (level === 2 && v > Math.max(...before.slice(-TOP.last)) && n + 1 >= TOP.from && n - this.topAt > TOP.rest) { level = 3; this.topAt = n; }
    before.push(v); if (done) done({ speed: v, best, level });
  }
}
