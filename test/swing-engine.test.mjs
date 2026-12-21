// swing-engine.test.mjs: ケンソク！の計算の芯(lab/js/swing-engine.js)の自動テスト。ブラウザもカメラも使わない
// 動かし方: リポジトリの一番上で `node --test test/`(Node 22 以上)。全部で30秒ほど
// 合成した素振り(test/synth.mjs)を1コマずつ流し、「数えた本数」と「打つ瞬間の剣先の速さ」を正解と比べる。
// 数え方・速さの出し方を変えたら、これが通ることを確かめる。わざと変えたときは、ここの期待値も一緒に直し、コミットに理由を書く。
// 実機の映像(ぶれ・暗さ・骨格のずれ)は入っていないので、精度の答え合わせは今まで通り実機の動画で行う。ここで守るのは「壊していないか」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, program, menSwing, run, match } from './synth.mjs';

installFakeDom();
const { SwingEngine } = await import('../lab/js/swing-engine.js');
const newEngine = () => new SwingEngine({ lengthCm: 101.5, color: 'wood', width: 320 }); // lab/speedometer.html と同じ

// 振り下ろしの長さ(秒)を変えた10本。剣先の正解は 約9.8〜14.2 m/秒
const TEN = [0.22, 0.25, 0.28, 0.3, 0.24, 0.26, 0.32, 0.23, 0.27, 0.29].map((down) => menSwing({ down }));

function check(name, swings, opt = {}, setup) {
  const eng = newEngine(); if (setup) setup(eng);
  const prog = program(swings, { lead: opt.lead }), r = run(eng, prog, opt), m = match(r.downs, prog.truth);
  return { eng, prog, r, m, name };
}
const ratios = (m, maxTruth = Infinity) => m.pairs.filter((p) => p.want.v <= maxTruth).map((p) => (p.got.v / p.want.v));

test('60コマ/秒: 10本を10本と数え、余計に数えない', () => {
  const { r, m } = check('60', TEN, { fps: 60 });
  assert.equal(r.pending.length, 0, '決める前の1本が残っている');
  assert.equal(m.missed.length, 0, `数え落とし ${m.missed.length}本`);
  assert.equal(m.extra.length, 0, `余計 ${m.extra.length}本`);
  assert.equal(r.downs.length, 10);
});

test('60コマ/秒: はずれ除けにかからない速さ(12.5m/秒以下)では、剣先の速さが正解の0.85〜1.10倍', () => {
  const { m } = check('60', TEN, { fps: 60 });
  const rs = ratios(m, 12.5); assert.ok(rs.length >= 6);
  for (const k of rs) assert.ok(k > 0.85 && k < 1.10, `速さの比 ${k.toFixed(3)}`);
});

test('30コマ/秒: 10本を10本と数え、速さは0.85〜1.10倍(12.5m/秒以下)', () => {
  const { r, m } = check('30', TEN, { fps: 30 });
  assert.equal(m.missed.length, 0); assert.equal(m.extra.length, 0); assert.equal(r.downs.length, 10);
  for (const k of ratios(m, 12.5)) assert.ok(k > 0.85 && k < 1.10, `速さの比 ${k.toFixed(3)}`);
});

test('15コマ/秒でも数える(5コマ/秒未満だけ捨てる。2026-12-14)。速さは低めでよい', () => {
  const { r, m } = check('15', TEN, { fps: 15 });
  assert.equal(m.missed.length, 0); assert.equal(m.extra.length, 0); assert.equal(r.downs.length, 10);
  for (const p of m.pairs) assert.ok(p.got.v > 4 && p.got.v < p.want.v * 1.1);
});

// 始めの30コマは数えない(背景づくりの間)。12コマ/秒では2.5秒になるので、最初の1本をそれより後に置く(lead: 3秒)
test('12コマ/秒(コマの間隔0.07秒超)でも数え、1本に lowFps の印を付ける', () => {
  const { r, m } = check('12', TEN.slice(0, 5), { fps: 12, lead: 3 });
  assert.equal(m.missed.length, 0); assert.equal(m.extra.length, 0); assert.equal(r.downs.length, 5);
  assert.ok(r.downs.every((s) => s.lowFps), 'lowFps の印がない');
});

test('14・12コマ/秒で振り下ろしの速いところがぶれて写らなくても(2〜3コマ)、10本を数え、打つ瞬間を取る(2026-12-14)', () => {
  // 実機 kensoku-20261214-0848.mp4(約14コマ/秒)で、見えないコマの穴が0.13秒を超えて速さも打つ瞬間も出ず、数え落としていた。直す前はここで10本中1本
  for (const fps of [14, 12]) {
    const { r, m } = check(`blur${fps}`, TEN, { fps, blur: 500, lead: 3 });
    assert.equal(m.pairs.length, 10, `${fps}コマ/秒: 合う ${m.pairs.length}本`);
    assert.equal(m.extra.length, 0);
    assert.ok(r.downs.every((d) => d.hitT != null), `${fps}コマ/秒: 打つ瞬間が取れない1本がある`);
    // 穴をはさんだ平均や、振り全体にまたがる曲線から出すので低めに出る(約0.6〜0.85倍)。多めに出ないことだけ守る
    for (const x of ratios(m)) assert.ok(x > 0.5 && x < 1.1, `${fps}コマ/秒: 速さ ${x.toFixed(2)}倍`);
  }
});

test('4コマ/秒では数えない', () => {
  const { r } = check('4', TEN.slice(0, 5), { fps: 4 });
  assert.equal(r.downs.length, 0);
});

test('コマが2割飛んでも(処理が追いつかない端末)、本数は変わらない', () => {
  const { r, m } = check('drop', TEN, { fps: 60, drop: (i) => (i * 7919) % 5 === 0 });
  assert.equal(m.missed.length, 0); assert.equal(m.extra.length, 0); assert.equal(r.downs.length, 10);
});

test('骨格が0.25秒遅れて届いても、本数は変わらない', () => {
  const { r, m } = check('lag', TEN, { fps: 30, poseLag: 0.25 });
  assert.equal(m.missed.length, 0); assert.equal(m.extra.length, 0); assert.equal(r.downs.length, 10);
});

test('速く続けて振る(振りかぶり0.2秒・振り下ろし0.15秒、間を空けない)10本を10本と数える', () => {
  const fast = Array.from({ length: 10 }, () => menSwing({ kamae: -5, hold: 0, up: 0.2, stay: 0, down: 0.15, back: 0.05 }));
  const { r, m } = check('fast', fast, { fps: 60 });
  assert.equal(m.missed.length, 0); assert.equal(m.extra.length, 0); assert.equal(r.downs.length, 10);
});

test('小さな振り(素早く32度までしか振りかぶらない)は数えない(案B: 見えた角度40度未満。2026-12-12)', () => {
  const { r, eng } = check('small', TEN.slice(0, 5).map((s) => menSwing({ kamae: -10, top: 32, up: 0.1, down: s.down })), { fps: 60 });
  assert.equal(r.downs.length, 0);
  assert.ok(eng.why && eng.why.noRaise >= 1, '数えなかった理由が「振りかぶりなし」になっていない');
});

test('骨格を使う設定で人がいなければ、竹刀が動いても数えない', () => {
  const { r } = check('noPerson', TEN.slice(0, 5), { fps: 30, person: false }, (e) => { e.needPerson = true; });
  assert.equal(r.downs.length, 0);
});

test('竹刀を構えたまま動かさなければ、1本も数えない', () => {
  const still = [menSwing({ top: 15, end: 15, down: 0.3 }), menSwing({ top: 15, end: 15, down: 0.3 })];
  const { r } = check('still', still, { fps: 30 });
  assert.equal(r.all.length, 0);
});

test('100本を超えても数え続ける(約100本で止まっていた不具合。2026-12-14)', () => {
  const many = Array.from({ length: 110 }, (_, i) => menSwing({ hold: 0.1, down: 0.22 + (i % 5) * 0.02 }));
  const { r, m } = check('long', many, { fps: 30 });
  assert.equal(m.missed.length, 0); assert.equal(m.extra.length, 0); assert.equal(r.downs.length, 110);
});

// 振りかぶりの頂点で、竹刀の色の腕が手元を囲み、竹刀は手元から少し離れて見える(実機 kensoku-20261214-0916.mp4 の取り違え。test/synth.mjs の arm)
// 直す前(2026-12-14): 30コマで10本を20本と数え、速さが1.1〜1.7倍に出ていた
test('振りかぶりの頂点で腕を竹刀と取り違えない(手元を囲むかたまり)', () => {
  for (const fps of [30, 60]) {
    const { r, m } = check('arm', TEN, { fps, arm: true });
    assert.equal(m.missed.length, 0, `${fps}コマ: 数え落とし`); assert.equal(m.extra.length, 0, `${fps}コマ: 余計 ${m.extra.length}本`); assert.equal(r.downs.length, 10);
    assert.ok(r.downs.every((s) => s.hitT != null), `${fps}コマ: 打つ瞬間が取れていない1本がある`);
    for (const k of ratios(m, 12.5)) assert.ok(k > 0.8 && k < 1.10, `${fps}コマ: 速さの比 ${k.toFixed(3)}`);
  }
});

test('先に読み取った絵(grab)を渡しても、映像を渡したときと本数・速さがまったく同じ(ページの AI の経路。2026-12-21)', () => {
  for (const fps of [30, 15]) {
    const a = check('direct', TEN, { fps }), b = check('grab', TEN, { fps, grab: true });
    assert.equal(b.r.all.length, a.r.all.length, `${fps}コマ/秒: 本数`);
    a.r.all.forEach((s, i) => { assert.equal(b.r.all[i].t, s.t); assert.equal(b.r.all[i].v, s.v); });
  }
});
