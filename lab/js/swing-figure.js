// swing-figure.js: カメラなしで、振りの音と画を見せるための人の絵(2026-12-26 試作)。押すと1本振って、その段階の音と画が出る
import { SwingFx } from './swing-fx.js?v=20261226m';
const VW = 320, VH = 292, TOP = 62, /* 頭の上の、振りの跡が通る分 */ HIT = [172, 94, -17], UP = [124, 40, -148], RISE = 0.42, LATE = 0.28; // 手の位置と竹刀の角度(下り切り / 振りかぶり)、続く音までの間は本番と同じくらい
const DOWN = [0.24, 0.19, 0.15, 0.11]; // いい振りほど速く下りる
const PIC = `<div style="position:absolute;inset:0"><svg viewBox="0 ${-TOP} ${VW} ${VH}" role="img" aria-label="素振りをする人" style="display:block;width:100%;height:100%"><g stroke="#fff" stroke-linecap="round" stroke-linejoin="round" fill="none"><circle cx="120" cy="58" r="17" fill="#fff" stroke="none"/><path d="M118 82L114 146" stroke-width="26"/><path d="M104 146L84 212H112L118 172L132 212H158L128 146Z" fill="#fff" stroke-width="4"/><path stroke-width="10"/><path stroke="#e9c46a" stroke-width="6"/></g></svg></div><div style="position:absolute;inset:0"></div>`;

export class SwingFigure {
  // el: 高さの決まった、position が relative の要素
  constructor(el, sound) {
    el.innerHTML = PIC; this.el = el; this.sound = sound; const P = el.querySelectorAll('path'); this.arm = P[2]; this.shinai = P[3];
    this.fx = new SwingFx(el.lastChild, el.firstChild); this.n = 0; this._pose(0);
  }
  _pose(u) { // 0 = 下り切り、1 = 振りかぶり
    const m = (i) => HIT[i] + (UP[i] - HIT[i]) * u, x = m(0) + Math.sin(u * Math.PI) * 14, y = m(1), a = m(2) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    this.arm.setAttribute('d', `M122 88L${x} ${y}`); this.shinai.setAttribute('d', `M${x - c * 10} ${y - s * 10}L${x + c * 112} ${y + s * 112}`);
  }
  // 1本振る。戻り値: 振り終わるまでの秒数
  play(level) {
    const my = ++this.n, W = this.el.clientWidth, H = this.el.clientHeight, k = Math.min(W / VW, H / VH), dn = DOWN[level], hit = RISE + dn, out = this.sound.out, t0 = performance.now() + out * 1000;
    this.fx.fit(); this.fx.size = { x: (W - VW * k) / 2 + 120 * k, y: (H - VH * k) / 2 + (86 + TOP) * k, T: 62 * k }; this.fx.dir = 1;
    this.sound.swing(hit, this.fx.heat); this.sound.after(level, hit + LATE); this.fx.swing(hit + out); this.fx.after(level, hit + LATE + out);
    const ease = (v) => v * v * (3 - 2 * v), step = () => { if (my !== this.n) return; const t = Math.max(0, (performance.now() - t0) / 1000); this._pose(t < RISE ? ease(t / RISE) : t < hit ? 1 - ((t - RISE) / dn) ** 1.7 : 0); if (t < hit) requestAnimationFrame(step); }; step();
    return hit + LATE;
  }
  stop() { this.n++; this.fx.reset(); this._pose(0); }
}
