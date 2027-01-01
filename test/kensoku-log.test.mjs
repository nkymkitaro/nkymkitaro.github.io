// kensoku-log.test.mjs: 素振ログのまとめ(lab/js/kensoku-log.js)のテスト。測り方が変わっても、本数が変わらず、速さを違う測り方どうしで比べないこと
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../lab/js/kensoku-log.js';

const TOOL = '竹刀 一般 120';
const rows = (d, v, m, n = 20, h = 10) => Array.from({ length: n }, (_, i) => ({ at: new Date(`2027-01-${d}T${h}:00:${String(i).padStart(2, '0')}`).toISOString(), tool: TOOL, tip: v + (i % 5) * 0.1, mono: v * 0.72, hand: 3, m, ok: 1 }));
const day = (d) => `2027-01-${d}`;
// 2027-01-01 までの版と同じ、印で分けないまとめ
const before = (log) => K.summarize(log.map((r) => ({ ...r, m: 'hit60' })));
const same = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

test('測り方が変わった日は、自己ベストにも「前回から」にもしない', () => {
  const days = K.summarize([...rows('01', 16, 'hit60'), ...rows('02', 17, 'peak')]);
  assert.equal(K.bestBefore(days, TOOL, day('02')), 0);
  assert.deepEqual(K.sameHow(days, TOOL, day('02')).map((s) => s.d), [day('02')]);
  assert.notEqual(K.insight(days, TOOL, day('02')).tone, 'pb');
});
test('同じ測り方なら、自己ベストを比べる', () => {
  for (const m of ['hit60', 'peak']) {
    const days = K.summarize([...rows('01', 16, m), ...rows('02', 17, m)]);
    assert.equal(K.bestBefore(days, TOOL, day('02')), 16.4);
    assert.equal(K.insight(days, TOOL, day('02')).tone, 'pb');
  }
  const days = K.summarize([...rows('01', 16, 'peak'), ...rows('02', 20, 'hit60'), ...rows('03', 17, 'peak')]);
  assert.equal(K.bestBefore(days, TOOL, day('03')), 16.4, '間に前の測り方の日があっても、飛ばして比べる');
});
test('前の日を開いたときは、その日と同じ測り方の前の日と比べる', () => {
  const days = K.summarize([...rows('01', 15, 'hit60'), ...rows('02', 16, 'hit60'), ...rows('03', 17, 'peak')]);
  assert.deepEqual(K.sameHow(days, TOOL, day('02')).map((s) => s.d), [day('02'), day('01')]);
  assert.equal(K.daysFor(days, TOOL).length, 3, '一覧には、どの日も出る');
});
test('端末に残っているまとめがあっても、日の本数は変わらない', () => {
  const a = rows('01', 16, 'hit60'), b = rows('01', 17, 'peak', 30, 11), stored = before(a);
  assert.equal(K.countOn(K.mergeDays(stored, K.summarize(a)), day('01')), 20);
  let days = K.mergeDays(stored, K.summarize([...a, ...b])); assert.equal(K.countOn(days, day('01')), 50, '同じ日に両方の測り方');
  for (let i = 0; i < 3; i++) days = K.mergeDays(days, K.summarize([...a, ...b])); assert.equal(K.countOn(days, day('01')), 50, '何度開いても同じ');
  assert.equal(K.countOn(K.mergeDays(days, {}), day('01')), 50, '1本ごとの記録が消えたあとも残る');
});
test('前の版の画面が、新しい測り方の振りまでまとめていても、2回数えない', () => {
  const a = rows('01', 16, 'hit60'), b = rows('01', 17, 'peak', 30, 11), fresh = K.summarize([...a, ...b]);
  assert.equal(K.countOn(K.mergeDays(before([...a, ...b]), fresh), day('01')), 50);
  assert.equal(K.countOn(K.mergeDays(before(b), K.summarize(b)), day('01')), 30);
});
test('バックアップを読み込んでも、本数は変わらない', () => {
  const a = rows('01', 16, 'hit60'), b = rows('02', 17, 'peak'), old = K.makeBackup(a, before(a), {}), cur = { log: [...a, ...b], days: K.summarize([...a, ...b]), goal: {}, hand: [] };
  const r = K.mergeBackup(cur, old); same(r.days, cur.days); assert.equal(r.added, 0);
  const back = K.mergeBackup({ log: [], days: {}, goal: {}, hand: [] }, K.makeBackup(cur.log, cur.days, {})); same(back.days, cur.days);
});
