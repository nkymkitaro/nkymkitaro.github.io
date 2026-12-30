// swing-words.test.mjs: とめたあとに、変わった所を言葉にする計算(lab/js/swing-words.js)のテスト
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeOf, wordsOf, studyOf, STUDIES } from '../lab/js/swing-words.js';

// S: [[前の振りからの間隔, 手の高さ, 胴の写る長さ], …] → 骨格の記録(1秒14回)と、振りの時刻。1本ごとに少しだけゆらす
function make(S) {
  let t = 1; const T = S.map(([gap], i) => (t += i ? gap + (i % 3 - 1) * 0.02 : 0)), P = [];
  for (let i = 0; i / 14 < t + 1; i++) { const s = i / 14, n = T.reduce((m, x, j) => (Math.abs(x - s) < Math.abs(T[m] - s) ? j : m), 0), h = S[n][1] + (n % 3 - 1) * 0.01; P.push([s, Math.max(-0.35, h - Math.abs(T[n] - s) * 3.5), S[n][2] || 0.3]); }
  return [P, T];
}
const rep = (n, ...x) => Array.from({ length: n }, () => x), say = (S) => { const c = changeOf(...make(S)); return c && wordsOf(c); };

test('途中でテンポが上がり、手の高さが下がった: 2つを一緒に言う。打ち終わりは同じ', () => {
  const c = changeOf(...make([...rep(9, 0.75, 0.38), ...rep(9, 0.45, 0.2)]));
  assert.equal(wordsOf(c), '10本目あたりからテンポが上がり、手の上がる高さが低くなっています。');
  assert.ok(c.same); assert.ok(c.see[0].n < 10 && c.see[1].n >= 10);
});
test('片方だけ変わったときは、変わったほうだけを言う', () => {
  assert.equal(say([...rep(10, 0.5, 0.3), ...rep(10, 0.8, 0.3)]), '11本目あたりからテンポがゆっくりになっています。');
  assert.equal(say([...rep(10, 0.7, 0.2), ...rep(10, 0.7, 0.4)]), '11本目あたりから手の上がる高さが高くなっています。');
});
test('変わっていない・少しだけ・本数が少ないときは、何も言わない', () => {
  assert.equal(say(rep(30, 0.7, 0.3)), null);
  assert.equal(say([...rep(10, 0.7, 0.3), ...rep(10, 0.64, 0.27)]), null);
  assert.equal(say([...rep(4, 0.8, 0.4), ...rep(4, 0.45, 0.2)]), null);
  assert.equal(changeOf([], null), null);
});
test('途中の休みは、テンポの変化にしない', () => assert.equal(say([...rep(10, 0.7, 0.3), [5, 0.3], ...rep(9, 0.7, 0.3)]), null));
test('休みのあとから変わったときは、休みのことも言う', () => assert.equal(say([...rep(10, 0.7, 0.4), [5, 0.2], ...rep(9, 0.7, 0.2)]), '5秒あけたあと、11本目から手の上がる高さが低くなっています。'));
test('立つ場所が変わって体の写る大きさが変わったら、手の高さは言わない', () => assert.equal(say([...rep(10, 0.7, 0.4, 0.3), ...rep(10, 0.7, 0.2, 0.24)]), null));
test('研究: 変わった所に合うものを1つ。手の高さのときは、前の回と違うほう。どれにも人数・年・出典がある', () => {
  assert.equal(studyOf({ gap: [1, 2], top: null }), 'same');
  assert.equal(studyOf({ gap: [1, 2], top: [1, 2] }), 'lift'); assert.equal(studyOf({ gap: [1, 2], top: [1, 2] }, 'lift'), 'fist');
  assert.equal(studyOf({ gap: null, top: [1, 2] }), 'fist'); assert.equal(studyOf({ gap: null, top: [1, 2] }, 'fist'), 'lift');
  for (const s of Object.values(STUDIES)) { assert.match(s.text, /\d+人/); assert.match(s.by, /\d{4}年/); assert.match(s.url, /^https:/); }
});
