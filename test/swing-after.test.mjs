// swing-after.test.mjs: とめたあとの速さ(lab/js/swing-after.js の swingSpeeds)のテスト。答えの分かっている角度の列を入れて、1本ごとの速さと本数を見る
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { swingSpeeds, onlyCounted, toFilm, peaksOf, N } from '../lab/js/swing-after.js';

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

// 構え直し・竹刀を下ろす動きに速さを出さない(onlyCounted)
const sw = (t, w = 800, top = 120) => ({ t, w, top }), at = (S) => S.map((s) => s.t);
test('数えた振りのあとに下ろした分だけ残る。小さい振り(70度)も残る', () => { assert.deepEqual(at(onlyCounted([sw(1.2), sw(2.3, 600, 70), sw(3.1)], [1, 2, 3])), [1.2, 2.3, 3.1]); });
test('振り終わってからの動き・始める前の動きは外れる', () => { assert.deepEqual(at(onlyCounted([sw(0.2), sw(2.2), sw(3.2), sw(7.2), sw(10.2, 1000)], [2, 3])), [2.2, 3.2]); });
test('1本の中に2つあれば、速いほうだけ', () => { assert.deepEqual(at(onlyCounted([sw(1.2), sw(1.8, 300, 70), sw(2.2)], [1, 2])), [1.2, 2.2]); assert.deepEqual(at(onlyCounted([sw(1.1, 300, 70), sw(1.4)], [1])), [1.4]); });
test('数えた時刻は、並んでいなくてもよい', () => { assert.deepEqual(at(onlyCounted([sw(1.2), sw(2.2)], [2, 1])), [1.2, 2.2]); });
test('手首の数えがない回は、大きく振りかぶった振りだけ', () => { for (const c of [null, []]) assert.deepEqual(at(onlyCounted([sw(1, 800, 90), sw(2, 800, 70)], c)), [1]); });
test('swingSpeeds の答えには、振りかぶりの高さが付く', () => { const r = swingSpeeds(swings({ peak: 800, n: 3, top: 100 })); assert.equal(r.length, 3); for (const s of r) assert.ok(Math.abs(s.top - 100) < 6, `${s.top}`); });
test('頂点のすぐ前(0.1秒)と1.1秒あとは残り、0.3秒前と1.3秒あとは外れる', () => { assert.deepEqual(at(onlyCounted([sw(4.9), sw(11.1), sw(19.7), sw(31.3)], [5, 10, 20, 30])), [4.9, 11.1]); });
// 撮っている間の時計と、録画の時計のずれ(toFilm)
const beat = (n, gap) => Array.from({ length: n }, (_, i) => 2 + i * gap + 0.04 * Math.sin(i * 7)), range = [[0, 100]];
for (const gap of [0.5, 1, 2]) for (const d of [0, -0.15, -0.3, -0.5, -0.8]) test(`間隔${gap}秒・録画の始まりが${-d}秒遅れ: 本物の16本は残り、あとの動きは外れる`, () => {
  const T = beat(16, gap), film = T.map((t) => t + d), g = toFilm(T, film, range); assert.ok(g);
  const S = film.map((t) => sw(t + 0.1, 700, 70)), out = onlyCounted([...S, sw(film[15] + 3, 500, 100)], g);
  assert.ok(out.length >= 15, `${out.length}本`); assert.ok(!out.some((s) => s.t > film[15] + 2));
});
test('時計が少しずつずれても、合わせられる', () => { const T = beat(16, 2), film = T.map((t) => t * 0.992 - 0.3), g = toFilm(T, film, range); g.forEach((t, i) => assert.ok(Math.abs(t - film[i]) < 0.02)); });
test('録画で頂点が見えなかった振りは、近くの振りのずれで直す', () => { const T = beat(10, 1), film = T.map((t) => t - 0.3), g = toFilm(T, film.filter((_, i) => i % 4 !== 2), range); g.forEach((t, i) => assert.ok(Math.abs(t - film[i]) < 0.06)); });
test('頂点が重ならないときは、合わせない', () => { assert.equal(toFilm([1, 2, 3, 4, 5, 6], [], range), null); assert.equal(toFilm([1, 2.1, 3.5, 4.1, 5.9, 6.6, 8.3, 9.1], [20, 30], range), null); });
test('手首の高さの列から、頂点の時刻を出す。同じ時刻の重なりと、見ていない間があってもよい', () => {
  const P = []; for (const a of [0, 20]) for (let t = a; t < a + 6; t += 0.07) { P.push([t, -0.5 + 0.9 * Math.max(0, Math.sin((t - a) * 2 * Math.PI / 1.5))]); if (Math.round(t * 100) % 3 === 0) P.push(P[P.length - 1]); }
  const Q = peaksOf(P), want = [0, 20].flatMap((a) => [0, 1, 2, 3].map((k) => a + 0.375 + 1.5 * k)); assert.equal(Q.length, 8); Q.forEach((t, i) => assert.ok(Math.abs(t - want[i]) < 0.08));
});
