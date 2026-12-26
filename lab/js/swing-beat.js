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
// 拍子(骨格が1秒4〜7回しか取れないスマホのため。2026-12-26): 同じ間で続けて振っているときは、次に手が下りる時刻が前の振りから分かる。
// 手が上がっているのを見たうえで、下り始めを待つと間に合わないときだけ、その時刻に鳴らす。構えて待っている間や、間がそろわないときは使わない
const STEADY = 0.3, HIGH = 0.45; // 間のばらつきの上限(間に対する割合)、「手が上がっている」とみなす高さ(ふだんの上がりに対する割合)
const mid = (a) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };

export class SwingBeat {
  constructor() { this.reset(); }
  reset() {
    this.up = false; this.low = Infinity; this.top = 0; this.from = 0; this.prev = null; this.lastAt = -9;
    this.rises = []; this.leads = [0.08]; // leads: 合図から、手が8割下りるまでの秒数(この人のこれまで)
    this.speeds = []; this.topAt = -99; this.fall = null;
    this.downs = []; this.step = 0.1; this.told = null; // downs: 手が8割下りた時刻(見て確かめたもの)、step: 骨格の届く間隔、told: 拍子で先に鳴らした時刻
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
    if (p) this.step += (Math.min(0.4, t - p[0]) - this.step) * 0.2;
    this.prev = [t, y];
    this._fall(t, y, p, done);
    if (!this.up) {
      if (y < this.low) this.low = y;
      if (y > this.low + RISE) { this.up = true; this.top = y; this.from = this.low; return this._ahead(t, y, now, out); }
      return null;
    }
    if (y > this.top) { this.top = y; return this._ahead(t, y, now, out); }
    const D = out + now - t > 0.17 ? 0.15 : 0.25; // 間に合いにくい端末では、下り始めで早めに合図を出す
    if (y > this.top - D) return this._ahead(t, y, now, out);
    this.up = false; this.low = y;
    const rise = this.top - this.from, usual = this.rises.length >= 4 ? mid(this.rises.slice(-20)) : 0;
    if (rise < usual * SMALL) return null;
    // コマの間を直線でつないで、D だけ下りた時刻を出す(コマの荒さで音がばらつかないように)
    const cut = this.top - D, tc = p && p[1] > y ? Math.min(t, Math.max(p[0], p[0] + (p[1] - cut) / (p[1] - y) * (t - p[0]))) : t;
    this.rises.push(rise);
    const hit = tc + mid(this.leads.slice(-9)), want = hit - out, at = Math.max(now, want);
    if (tc - this.lastAt < GAP) return null;
    this.lastAt = tc; this.fall = { tc, top: this.top, pts: p ? [p, [t, y]] : [[t, y]] };
    const told = this.told; this.told = null; if (told != null && Math.abs(hit - told) < 0.45) return null; // もう鳴らしてある
    return { at, hit, late: at - want };
  }
  // 拍子から、次に手が下りる時刻を出す。間がそろっていなければ null
  next() {
    const d = this.downs.slice(-5), n = d.length; if (n < 3) return null;
    const gaps = d.slice(1).map((x, i) => x - d[i]), g = mid(gaps);
    if (g < 0.4 || g > 2.5 || gaps.some((x) => Math.abs(x - g) > Math.max(this.step * 0.6, g * STEADY))) return null;
    const m = (d[n - 1] - d[0]) / (n - 1); return d.reduce((a, x, i) => a + x + (n - i) * m, 0) / n; // 骨格の荒さをならすため、4〜5本の平均で出す
  }
  _ahead(t, y, now, out) {
    if (this.told != null) return null;
    const hit = this.next(); if (hit == null) return null;
    const want = hit - out; if (want < now - 0.05 || want > now + this.step * 1.3 + 0.02) return null; // まだ次の骨格を待てる
    if (y - this.from < mid(this.rises.slice(-20)) * HIGH) return null;
    this.told = hit; const at = Math.max(now, want); return { at, hit, late: at - want, ahead: true };
  }
  // 下り切るまで見て、次から使う「合図から8割までの時間」と、振りの速さを覚える
  _fall(t, y, p, done) {
    const f = this.fall; if (!f) return;
    if (y < p[1] && t - f.tc < 0.6) { f.pts.push([t, y]); return; }
    this.fall = null; const P = f.pts, end = P[P.length - 1][1], goal = f.top - 0.8 * (f.top - end);
    let v = 0; for (let i = 1; i < P.length; i++) {
      v = Math.max(v, (P[i - 1][1] - P[i][1]) / (P[i][0] - P[i - 1][0]));
      if (P[i - 1][1] >= goal && P[i][1] <= goal && P[i - 1][1] > P[i][1]) { const at = P[i - 1][0] + (P[i - 1][1] - goal) / (P[i - 1][1] - P[i][1]) * (P[i][0] - P[i - 1][0]); this.leads.push(Math.max(0, Math.min(0.25, at - f.tc))); this.downs.push(at); }
    }
    const before = this.speeds, best = before.length >= 10 && v > Math.max(...before) * 1.05;
    const n = before.length, r = n >= WARM ? v / mid(before.slice(-20)) : 0; let level = r >= ZUDON ? 2 : r >= DON ? 1 : 0;
    if (level === 2 && v > Math.max(...before.slice(-TOP.last)) && n + 1 >= TOP.from && n - this.topAt > TOP.rest) { level = 3; this.topAt = n; }
    before.push(v); if (done) done({ speed: v, best, level });
  }
}
