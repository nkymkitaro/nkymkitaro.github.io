// swing-live.js: 振っている間の演出をひとまとめにしたもの(2026-12-26)。骨格が届くたびに pose() を呼ぶだけで、音と画が返る。
// 合図は手首の動きだけ(swing-beat.js)。竹刀の検出は使わない。本数の数えにも、録画にも関わらない。
import { SwingBeat } from './swing-beat.js?v=20261226m';
import { SwingSound } from './swing-sound.js?v=20261226m';
import { SwingFx } from './swing-fx.js?v=20261226m';
import { wristHeight } from './swing-recount.js?v=20261226k';

export class SwingLive {
  // stage: 映像の上に重ねる空の要素、cam: ドンのときに揺らす要素、sound: 使い回すとき
  constructor(stage, cam, sound = new SwingSound()) { this.sound = sound; this.beat = new SwingBeat(); this.fx = new SwingFx(stage, cam); this.on = false; this.lates = []; }
  unlock() { return this.sound.unlock(); } // 画面を押した操作の中で呼ぶ
  start(cue = true) { this.lates = []; this.beat.reset(); this.fx.reset(); this.on = true; if (cue) this.sound.start(); }
  stop() { this.on = false; this.fx.reset(); }
  info() { const a = this.lates.slice().sort((x, y) => x - y), ms = (q) => Math.round((a[Math.floor((a.length - 1) * q)] || 0) * 1000); return `${a.length}回 音のずれ 真ん中${ms(0.5)}ms・大きいほう${ms(0.9)}ms 音が出るまで${Math.round(this.sound.out * 1000)}ms`; } // 「数字をコピー」用
  // t: 骨格に渡した絵を撮った時刻(秒、performance.now() と同じ時計)、kp: 17点(見えないときは null)、w・h: その絵の大きさ、mirror: 左右を返して映しているか
  // 戻り値: 振り下ろしを見つけたら { hit, late, … }(swing-beat.js)。done: 振り終わった1本の { speed, best, level }
  pose(t, kp, w, h, mirror = false, done = null) {
    if (kp) this.fx.pose(kp, w, h, mirror); if (!this.on) return null;
    const now = performance.now() / 1000, { sound, fx } = this;
    const hit = this.beat.push(t, kp ? wristHeight(kp) : null, now, sound.out, (s) => { if (s.level) { sound.after(s.level); fx.after(s.level, sound.out); } if (done) done(s); });
    if (hit) { this.lates.push(hit.late); const wait = hit.at - now; sound.swing(wait, fx.heat); fx.swing(wait + sound.out); }
    return hit;
  }
}
