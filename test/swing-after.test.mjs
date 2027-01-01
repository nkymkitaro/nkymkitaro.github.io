// swing-after.test.mjs: とめたあとの速さ(lab/js/swing-after.js の swingSpeeds)のテスト。答えの分かっている角度の列を入れて、1本ごとの速さと本数を見る
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { swingSpeeds, N } from '../lab/js/swing-after.js';

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
// n 本振る。top 度まで上げ、peak 度/秒を最高にして bot 度まで下ろす
function swings({ n = 12, top = 130, bot = 5, peak, fps = 30, front = 1, per = 1.3 }) {
  const D = (top - bot) * 1.5 / peak, T = [], E = [], hands = [];
  const el = (t) => { const k = Math.floor(t / per), u = t - k * per, up = per - 0.3 - D; return k >= n ? bot : u < up ? bot + (top - bot) * smooth(u / up) : top - (top - bot) * smooth((u - up) / D); };
  for (let t = 0; t < n * per; t += 1 / fps) {
    const a = front > 0 ? -el(t) : 180 + el(t), e = new Float32Array(N); // 画面の向き(右が0度、上が-90度)
    for (let j = 0; j < N; j++) { const g = ((j * 360 / N - a) % 360 + 540) % 360 - 180; e[j] = Math.exp(-g * g / 40); }
    T.push(t); E.push(e); hands.push([0, 0]);
  }
  return { T, E, hands, front, mpp: 0.004, effM: 1.07, monoM: 0.77 };
}
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

for (const fps of [30, 60]) for (const peak of [500, 800, 1200]) test(`${fps}コマ・最高 ${peak}度/秒: 12本すべて測れて、速さが1割以内`, () => {
  const r = swingSpeeds(swings({ peak, fps }));
  assert.equal(r.length, 12);
  const k = median(r.map((s) => s.w)) / peak; assert.ok(k > 0.9 && k < 1.1, `比 ${k.toFixed(2)}`);
  for (const s of r) assert.ok(Math.abs(s.tip - s.w * Math.PI / 180 * 1.07) < 0.01, '手が止まっていれば、先の速さ = 回る速さ × 長さ');
});
test('左向きに振っても同じ', () => {
  const a = swingSpeeds(swings({ peak: 800 })), b = swingSpeeds(swings({ peak: 800, front: -1 }));
  assert.equal(b.length, a.length); assert.ok(Math.abs(median(b.map((s) => s.w)) / median(a.map((s) => s.w)) - 1) < 0.03);
});
test('小さく振りかぶる振り(70度まで)も測れる', () => { assert.equal(swingSpeeds(swings({ peak: 700, top: 70 })).length, 12); });
test('振りかぶらない動き(55度まで)は、振りにしない', () => { assert.equal(swingSpeeds(swings({ peak: 400, top: 55 })).length, 0); });
test('ゆっくり上げるだけでは、振りにしない', () => {
  const o = swings({ peak: 800, n: 1 }), cut = o.T.findIndex((t) => t > 0.6); // 上げる途中まで
  assert.equal(swingSpeeds({ ...o, T: o.T.slice(0, cut), E: o.E.slice(0, cut), hands: o.hands.slice(0, cut) }).length, 0);
});
