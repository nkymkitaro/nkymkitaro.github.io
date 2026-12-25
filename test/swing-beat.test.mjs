// swing-beat.test.mjs: 素振りの音の合図(lab/js/swing-beat.js)のテスト
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SwingBeat } from '../lab/js/swing-beat.js';

// 手首の高さ: 0.45秒で上がり、0.25秒で下りて止まる。top は頂点の時刻
function run(tops, { hz = 12, lag = 0.1, out = 0.04, skip = () => false } = {}) {
  const b = new SwingBeat(), R = [], S = [];
  const y = (t) => -0.5 + tops.reduce((m, [a, h]) => Math.max(m, t < a ? h * Math.max(0, 1 - (a - t) / 0.45) : h * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, (t - a) / 0.25)))), 0);
  for (let i = 0; i < (tops[tops.length - 1][0] + 1.5) * hz; i++) { const t = i / hz, r = b.push(t, skip(i) ? null : y(t), t + lag, out, (s) => S.push(s)); if (r) R.push({ ...r, now: t + lag }); }
  return { R, S };
}
const every = (n, gap, h = 1.4) => Array.from({ length: n }, (_, i) => [1 + i * gap, h]);

test('1本に1回ずつ鳴る(7・12・20・30回/秒)', () => { for (const hz of [7, 12, 20, 30]) assert.equal(run(every(20, 1.03), { hz }).R.length, 20, `${hz}回/秒`); });
test('手が下り切るころ(頂点から0.17〜0.25秒)に、0.1秒以内で鳴る', () => {
  run(every(20, 1.03)).R.forEach((r, i) => { const heard = r.at + 0.04 - (1 + i * 1.03); assert.ok(heard > 0.07 && heard < 0.35, `${i}: ${heard}`); });
});
test('鳴らす時刻は、いまより前にならない', () => { for (const lag of [0.03, 0.1, 0.2]) for (const r of run(every(20, 1.03), { lag }).R) assert.ok(r.at >= r.now && r.late >= 0); });
test('ふだんの振りに比べて小さい動きでは鳴らない', () => { const T = every(8, 2); T.splice(6, 0, [12, 0.4]); T[6][0] = 12; T.forEach((x, i) => { if (i > 6) x[0] = 14 + (i - 7) * 2; }); assert.equal(run(T).R.length, 8); });
test('構えたまま・人が見えないときは鳴らない', () => { assert.equal(run([[1, 0.1], [2, 0.1]]).R.length, 0); assert.equal(run(every(5, 1), { skip: () => true }).R.length, 0); });
test('ときどき見えなくても続けて鳴る', () => assert.ok(run(every(20, 1.03), { skip: (i) => i % 9 === 0 }).R.length >= 18));
test('最初の10本では「いちばん速い」を出さない', () => { const { S } = run(every(10, 1.03)); assert.ok(S.length >= 9 && !S.some((s) => s.best)); });
function speeds(fast, n = 24) { // fast: 速く振る本(0から)
  const b = new SwingBeat(), S = [];
  for (let k = 0; k < n; k++) { const d = fast.includes(k) ? 0.15 : 0.3; for (let i = 0; i < 24; i++) { const t = i / 20, y = t < 0.5 ? t * 2.8 : Math.max(0, 1.4 - (t - 0.5) / d * 1.4); b.push(k * 1.2 + t, y, k * 1.2 + t + 0.08, 0.04, (s) => S.push(s.good)); } }
  return S.map((g, i) => (g ? i : -1)).filter((i) => i >= 0);
}
test('いい振り: ふだんより速い1本だけ', () => assert.deepEqual(speeds([9, 16]), [9, 16]));
test('いい振り: いきなりは鳴らない・続けては鳴らない', () => assert.deepEqual(speeds([1, 3, 10, 11, 12]), [10]));
