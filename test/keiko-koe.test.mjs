// 聞き間違いを直すモデル(lab/js/keiko-koe.js)の確認。中山さんが実際に話したときの文字を含む
import test from 'node:test';
import assert from 'node:assert/strict';
import { readSay as readSay0, unjoin, OTHER } from '../lab/js/keiko-say.js';
import { withKoe } from '../lab/js/keiko-koe.js';
const readSay = withKoe(readSay0, unjoin, OTHER);
const V = { sk: ['正面', '上下', '左右面', '早素振り', '片手', '一挙動', '股割り', '小手', '開き足'], waza: ['切り返し', '打ち込み', '掛かり稽古', '面', '小手', '胴', '突き', '小手面', '返し胴', '小手面面'], own: [['o1', '足さばき', '分'], ['o2', '打ち込み台', '回']], menus: [] };
const read = t => { const q = readSay(t, V); return { ki: q.ki, ji: q.ji, sk: q.sk, kd: q.kd, min: q.min, own: q.own }; };
const none = { ki: 0, ji: 0, sk: {}, kd: {}, min: {}, own: {} };
const cases = {
  '左右面50本正面打ち30本一挙像100本上下すぐり30分': { sk: { 左右面: 50, 正面: 30, 一挙動: 100 }, min: { 上下素振り: 30 } },
  '左右免疫10本目打ち5本を': { kd: { 左右面: 10, 面: 5 } },
  '準備体操を10分。その後素振りを15分。それから基本稽古を15分しました': { ki: 15, min: { 素振り: 15 } },
  '基本30分、地稽古20分、面を50本': { ki: 30, ji: 20, kd: { 面: 50 } },
  '後素振り50本、打ち込み台30回、足さばき15分': { sk: { '': 50 }, own: { o1: 15, o2: 30 } },
  '固定面30本': { kd: { 小手面: 30 } },
};
for (const [t, w] of Object.entries(cases)) test('聞き間違い: ' + t, () => { const g = read(t); assert.deepEqual({ ...none, ...Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v || (k === 'ki' || k === 'ji' ? 0 : {})])) }, { ...none, ...w }); });
test('稽古でない言葉は、稽古にしない', () => { for (const t of ['お茶を3本', '昼寝30分', '会議を60分']) { const g = read(t); assert.deepEqual([g.sk, g.kd, g.ki || 0, g.ji || 0], [{}, {}, 0, 0], t); } });
