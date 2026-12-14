// speed-report.mjs: 剣先の速さが、正解に対して何倍に出るかの一覧(合成した素振り)。合否は出さない。数え方・速さの出し方を変える前後で見比べる用
// 動かし方: リポジトリの一番上で `node test/speed-report.mjs`(1分ほど)
// 行 = 振り下ろしの長さ(秒。短いほど速い振り)、列 = コマ数/秒。値 = 数えた本数/4本、速さの比(数えた速さ ÷ 正解の平均)。
// 「はずれ除けなし」は guardOn=false(_guard の頭打ちと25m/秒の切り捨てをしない)で同じことをしたもの
import { installFakeDom, program, menSwing, run, match } from './synth.mjs';

installFakeDom();
const { SwingEngine } = await import('../lab/js/swing-engine.js');
const DOWNS = [0.15, 0.18, 0.22, 0.26, 0.32], FPS = [60, 30, 15];

for (const guard of [true, false]) {
  console.log(`\n## はずれ除け ${guard ? 'あり(今の設定)' : 'なし'}`);
  console.log(['振り下ろし', '正解(m/秒)', ...FPS.map((f) => `${f}コマ/秒`)].join('\t'));
  for (const down of DOWNS) {
    const prog = program(Array.from({ length: 4 }, () => menSwing({ down })), { lead: 3 }), cells = [];
    for (const fps of FPS) {
      const eng = new SwingEngine({ lengthCm: 101.5, color: 'wood', width: 320 }); eng.guardOn = guard;
      const r = run(eng, prog, { fps }), m = match(r.downs, prog.truth);
      const k = m.pairs.length ? m.pairs.reduce((a, p) => a + p.got.v / p.want.v, 0) / m.pairs.length : NaN;
      cells.push(`${r.downs.length}/4 ×${k.toFixed(2)}`);
    }
    console.log([`${down}秒`, prog.truth[0].v.toFixed(1), ...cells].join('\t'));
  }
}
