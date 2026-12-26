// swing-recount.test.mjs: 振り終わってから本数を数え直す計算(lab/js/swing-recount.js)のテスト
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wristHeight, recount, finalCount } from '../lab/js/swing-recount.js';

// 手首の高さの列を作る。at: 振りかぶりの頂点の時刻、h: 上がる大きさ
function track(tops, { hz = 10, end = tops[tops.length - 1][0] + 1, wide = 0.35 } = {}) {
  const P = [];
  for (let i = 0; i <= end * hz; i++) { const t = i / hz; P.push([t, -0.6 + tops.reduce((m, [a, h]) => Math.max(m, h * Math.max(0, 1 - Math.abs(t - a) / wide)), 0)]); }
  return P;
}
const every = (n, gap, h = 1.4) => Array.from({ length: n }, (_, i) => [1 + i * gap, h]);

test('1秒に1本を30本: 30本', () => assert.equal(recount(track(every(30, 1))).length, 30));
test('間にはさまる小さな動きは数えない', () => {
  const S = every(12, 2.3), small = [[S[4][0] + 1.1, 0.4], [S[8][0] + 1.1, 0.4]];
  assert.equal(recount(track([...S, ...small].sort((a, b) => a[0] - b[0]))).length, 12);
});
test('最後に竹刀を下ろして止めに来る動きは外す。竹刀で数えていれば残す', () => {
  const S = every(12, 1), P = track([...S, [14, 0.6]]), seen = S.map((s) => s[0] + 0.3);
  assert.equal(recount(P, seen).length, 12);
  assert.equal(recount(P, [...seen, 14.3]).length, 13);
});
test('最初に位置について構える動きは外す。竹刀で数えていれば残す', () => {
  const S = every(12, 1).map(([t, h]) => [t + 4, h]), P = track([[1.5, 0.7], [3, 0.7], ...S]), seen = S.map((s) => s[0] + 0.3);
  assert.equal(recount(P, seen).length, 12);
  assert.equal(recount(P, [1.8, 3.3, ...seen]).length, 14);
});
test('見えないコマ(null)があっても数える', () => assert.equal(recount(track(every(20, 1)).map((p, i) => (i % 7 ? p : [p[0], null]))).length, 20));
test('骨格が少ない・人が写らないときは、竹刀の数えのまま', () => {
  const S = every(20, 1), seen = S.slice(0, 15).map((s) => s[0] + 0.3);
  assert.deepEqual(finalCount(track(S, { hz: 2 }), seen), { n: 15, T: null });
  assert.deepEqual(finalCount(track(S).map((p) => [p[0], null]), seen), { n: 15, T: null });
  assert.equal(finalCount(track(S), seen).n, 20);
});
test('骨格が1秒2.5〜5回: 竹刀の数えより多いときだけ、手首の数えを使う', () => {
  const S = every(20, 1);
  assert.equal(finalCount(track(S, { hz: 4 }), S.slice(0, 10).map((s) => s[0] + 0.3)).n, 20); // 竹刀が速い振りを落とした(2026-12-26 道場: 竹刀10本・手首32本)
  assert.deepEqual(finalCount(track(S, { hz: 4 }), [...S, ...S].map((s, i) => s[0] + (i < 20 ? 0.3 : 0.5))), { n: 40, T: null }); // 竹刀のほうが多ければ、竹刀のまま
});
test('手首の高さ: 肩が0、胴の長さが1、上が+', () => {
  const kp = Array.from({ length: 17 }, () => [0, 0, 0]); for (const i of [5, 6]) kp[i] = [0, 100, 0.9]; for (const i of [11, 12]) kp[i] = [0, 200, 0.9]; for (const i of [9, 10]) kp[i] = [0, 50, 0.9];
  assert.equal(wristHeight(kp), 0.5); kp[11][2] = kp[12][2] = 0; assert.equal(wristHeight(kp), null);
});
