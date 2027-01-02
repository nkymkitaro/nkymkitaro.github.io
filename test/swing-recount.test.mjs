// swing-recount.test.mjs: 振り終わってから本数を数え直す計算(lab/js/swing-recount.js)のテスト
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countFrom, wristHeight, recount, finalCount, inKamae } from '../lab/js/swing-recount.js';

// 手首の高さの列を作る。at: 振りかぶりの頂点の時刻、h: 上がる大きさ
function track(tops, { hz = 10, end = tops[tops.length - 1][0] + 1, wide = 0.35 } = {}) {
  const P = [];
  for (let i = 0; i <= end * hz; i++) { const t = i / hz; P.push([t, -0.6 + tops.reduce((m, [a, h]) => Math.max(m, h * Math.max(0, 1 - Math.abs(t - a) / wide)), 0)]); }
  return P;
}
const every = (n, gap, h = 1.4) => Array.from({ length: n }, (_, i) => [1 + i * gap, h]);

test('1秒に1本を30本: 30本', () => assert.equal(recount(track(every(30, 1))).length, 30));
test('速い早素振り(0.2〜0.3秒に1本)も、1本ずつ数える(2026-12-31)', () => {
  for (const gap of [0.3, 0.25, 0.22]) assert.equal(recount(track(every(40, gap), { hz: 30, wide: gap / 2 })).length, 40);
});
test('間にはさまる小さな動きは数えない', () => {
  const S = every(12, 2.3), small = [[S[4][0] + 1.1, 0.4], [S[8][0] + 1.1, 0.4]];
  assert.equal(recount(track([...S, ...small].sort((a, b) => a[0] - b[0]))).length, 12);
});
test('最後に竹刀を下ろして止めに来る動きは外す。竹刀で数えていれば残す', () => {
  const S = every(12, 1), P = track([...S, [14, 0.6]]), seen = S.map((s) => s[0] + 0.3);
  assert.equal(recount(P, seen).length, 12);
  assert.equal(recount(P, [...seen, 14.3]).length, 13);
});
test('2本続けて打って間をおく技(連続左右面): 2本とも数える。頂点が割れただけの1本は1本のまま', () => {
  const pairs = every(10, 1.8).flatMap(([t, h]) => [[t, h], [t + 0.5, h]]);
  assert.equal(recount(track(pairs, { hz: 14, wide: 0.24 })).length, 20);
  const split = every(10, 1.8).flatMap(([t, h], i) => (i % 3 ? [[t, h]] : [[t, h], [t + 0.3, h]])); // ときどき頂点が2つに割れる(間で手首が半分も戻らない)
  assert.equal(recount(track(split, { hz: 14, wide: 0.35 })).length, 10);
});
test('始めに位置につく動き(大きく間があいて、低い)は外す。ゆっくり始めた本物の1本目は数える', () => {
  const S = every(12, 0.5).map(([t, h]) => [t + 4, h]);
  assert.equal(recount(track([[2, 0.9], ...S], { hz: 14, wide: 0.24 })).length, 12);
  assert.equal(recount(track([[3.9, 0.9], ...S], { hz: 14, wide: 0.24 })).length, 13); // 間が短い
  assert.equal(recount(track([[2, 1.4], ...S], { hz: 14, wide: 0.24 })).length, 13); // 間があいても、ふだんと同じ高さまで上がっている
});
test('始めに竹刀を持ち直して構える動き(低い動きが3つ続き、大きく間があく)は、まとめて外す。同じ高さの続いた振りは残す', () => {
  const S = every(12, 0.5).map(([x, h]) => [x + 9, h]), head = (h) => [[1, h], [2.9, h], [3.5, h]]; // 1つ目と2つ目の間も、2つ目と3つ目の間も、ふだんの3倍に届く所と届かない所がある
  assert.equal(recount(track([...head(0.7), ...S], { hz: 14, wide: 0.24 })).length, 12);
  assert.equal(recount(track([[2, 0.7], [2.6, 0.7], [3.2, 0.7], ...S], { hz: 14, wide: 0.24 })).length, 12);
  assert.equal(recount(track([[2, 1.4], [2.6, 1.4], [3.2, 1.4], ...S], { hz: 14, wide: 0.24 })).length, 15);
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

test('最後の1本: 間があいても、肩より上まで振りかぶっていれば数える。肩より下の動きは外す(2026-12-26 夜の5本)', () => {
  const P = []; let t = 0;
  const swing = (top, dur) => { for (let i = 0; i <= 4; i++) P.push([t + dur * i / 8, -0.5 + (top + 0.5) * i / 4]); for (let i = 1; i <= 4; i++) P.push([t + dur * (4 + i) / 8, top - (top + 0.5) * i / 4]); t += dur; };
  for (let k = 0; k < 9; k++) swing(0.2, 0.4);
  t += 0.3; swing(0.35, 0.6); // 最後: 大きく、間もあく
  assert.equal(recount(P, []).length, 10);
  t += 1; swing(-0.15, 0.6); // 止めに来る動き(肩より下)
  assert.equal(recount(P, []).length, 10);
});

test('早く始めた回: sure からあとは前と同じに数え、それより前は同じ拍子・高さの振りだけ足す', () => {
  const S = every(12, 1), full = recount(track(S)), P = track(S), sure = full[2] - 0.5;
  assert.deepEqual(countFrom(P, [], null), finalCount(P, []));
  assert.equal(finalCount(P.filter((p) => p[0] >= sure), []).n, 10);
  assert.equal(countFrom(P, [], sure).n, 12); // 早い始まりのあとの2本も数える
  const K = []; for (let i = 0; i <= 8; i++) K.push([i / 10, -0.8 + i * 0.07]); for (let i = 1; i <= 5; i++) K.push([0.8 + i / 10, -0.24 - i * 0.1]); // 構えに入る動き(低い)
  const Q = [...K, ...P.map(([t, y]) => [t + 2, y])];
  assert.equal(countFrom(Q, [], 1.6).n, 12);
  assert.equal(countFrom(P.slice(0, 25), [], Infinity).n, 0); // 始めてすぐとめた回
  assert.equal(countFrom(track(every(6, 1)), [], 4.5).n, 6); // 境目のあとが少ない短い回
});

test('手首の高さ: 片方が竹刀の先に飛んだら、もう片方だけを使う(2026-12-31)', () => {
  const kp = Array.from({ length: 17 }, () => [0, 0, 0]); for (const i of [5, 6]) kp[i] = [0, 100, 0.9]; for (const i of [11, 12]) kp[i] = [0, 200, 0.9]; for (const i of [7, 8]) kp[i] = [20, 140, 0.9]; for (const i of [9, 10]) kp[i] = [40, 170, 0.9];
  assert.equal(wristHeight(kp), -0.7); kp[9] = [100, 60, 0.9]; assert.equal(wristHeight(kp), -0.7);
});

test('最後の1本の前に小さな偽の頂点があっても、最後の1本は消えない(2026-12-31)', () => {
  const S = every(12, 1), P = track([...S.slice(0, -1), [11.6, 0.5], [12, 1.4]], { hz: 14, wide: 0.2 });
  const T = recount(P, []); assert.equal(T.length, 12); assert.ok(Math.abs(T[11] - 12) < 0.1);
});

test('始めに、振りかぶった高さからゆっくり下ろして構える動きは数えない。同じ速さで下ろした1本目は数える(2026-12-31)', () => {
  const S = every(12, 1).map(([t, h]) => [t + 2, h]), P = track(S, { hz: 14, wide: 0.24 });
  const kamae = (sec) => P.map(([t, y]) => [t, t < 0.6 ? -0.6 + t / 0.6 * 1.3 : t < 0.6 + sec ? 0.7 - (t - 0.6) / sec * 1.3 : y]);
  assert.equal(recount(kamae(1)).length, 12); assert.equal(recount(kamae(0.24)).length, 13);
});

test('振りかぶって止めている間に手首が一瞬だけ低く読めても、1本のまま(2026-12-31)', () => {
  const S = every(10, 1), P = track(S, { hz: 14, wide: 0.24 }).map(([t, y]) => [t, t > 4.9 && t < 5.6 ? (t > 5.15 && t < 5.3 ? 0.45 : 0.8) : y]);
  assert.equal(recount(P).length, 10);
});

test('構えて止まったら合図を出す。歩いている・振りかぶっている・人が見えない間は出さない(2026-12-31)', () => {
  const P = (f) => Array.from({ length: 10 }, (_, i) => [i / 14, f(i)]);
  assert.ok(inKamae(P((i) => -0.6 + 0.03 * (i % 2)))); assert.ok(!inKamae(P((i) => -0.8 + 0.05 * i))); assert.ok(!inKamae(P(() => 0.6))); assert.ok(!inKamae(P(() => null))); assert.ok(!inKamae([]));
  assert.ok(!inKamae(P((i) => -0.6 + 0.2 * (i % 2)))); assert.ok(inKamae(P((i) => -0.6 + 0.2 * (i % 2)), true));
});

test('ゆっくりと早素振りを1回に続けて撮っても、早素振りを消さない(2027-01-02 TSUBAMEと比べて42本中38〜39本だった)', () => {
  const P = []; let t = 0;
  const swing = (top, low, dur) => { for (let i = 0; i < 6; i++) P.push([t + dur * i / 12, low + (top - low) * i / 6]); for (let i = 0; i < 6; i++) P.push([t + dur * (6 + i) / 12, top - (top - low) * i / 6]); t += dur; };
  for (let k = 0; k < 10; k++) swing(0.5, -0.5, 1.0);
  for (let k = 0; k < 10; k++) swing(0.25, -0.2, 0.4); // 早素振り: 間0.4秒、上下は半分
  for (let k = 0; k < 10; k++) swing(0.5, -0.5, 1.0);
  P.push([t, -0.5]);
  assert.equal(recount(P, []).length, 30);
});

// 審査で足した形(2027-01-02)。山の列 [時刻, 頂点, 幅] から手首の高さを作る。dips: 頂点の途中のへこみ [時刻, 深さ, 幅]
const mk = (M, { hz = 30, dips = [], low = -0.5 } = {}) => { const end = Math.max(...M.map((m) => m[0])) + 1, P = []; for (let t = 0; t < end; t += 1 / hz) { let y = low; for (const [a, h, w] of M) y = Math.max(y, low + (h - low) * Math.max(0, Math.cos(Math.min(1, Math.abs(t - a) / w) * Math.PI / 2))); for (const [a, d, w] of dips) y -= d * Math.max(0, 1 - Math.abs(t - a) / w); P.push([t, y]); } return P; };
const row = (n, g, h = 0.5, w = 0.42, t0 = 1) => Array.from({ length: n }, (_, i) => [t0 + i * g, h, w * g]);
test('休みの間の小さな動き(汗をふく・持ち直す)が続いても数えない', () => {
  for (const hz of [14, 30]) {
    const a = row(10, 1), z = a[9][0] + 1.6, b = Array.from({ length: 6 }, (_, i) => [z + i * 0.7, -0.5 + 0.34, 0.3]), c = row(10, 1, 0.5, 0.42, z + 6 * 0.7 + 1.2);
    assert.equal(recount(mk([...a, ...b, ...c], { hz }), []).length, 20, `骨格${hz}回/秒`);
  }
});
test('頂点が深く割れた振りが続いても、2本に数えない', () => {
  for (const hz of [14, 30]) {
    const M = row(24, 1, 0.6, 0.45), dips = M.slice(8, 18).map((m) => [m[0], 0.6, 0.12]);
    assert.equal(recount(mk(M, { hz, dips }), []).length, 24, `骨格${hz}回/秒`);
  }
});
