// kensoku-log.js: ケンソク！の記録(日ごとのまとめ・週ごと・続けた日数・目標・バックアップ)。仕様 claude/specs/kensoku-log-spec.md
// 1本ごとの記録は lab/speedometer.html が localStorage の LOG_KEY に残す(上限5,000本)。ここは読むだけで、日ごとのまとめを DAYS_KEY に別に残す。
// 記録は端末の外に出さない(バックアップは、本人が書き出すファイルだけ)。計測の出来事は送らない。

export const LOG_KEY = 'mitori.speedo.log';
export const DAYS_KEY = 'mitori.kensoku.days';
export const GOAL_KEY = 'mitori.kensoku.goal';
// 手で入れた本数(撮らずに振った日の分。速さはない)。[{ id, at, d, n }](中山さん 2026-12-12「手でポチポチいれることもできるし、撮って検出することもできる」)
export const HAND_KEY = 'mitori.kensoku.hand';
export const HAND_TOOL = '手で記録';
// 1回ごとの数え(AI の数え ai・本人の本数 n・直したか edited・確かな振り rel)。lab/speedometer.html が残す(2026-12-16)
export const SESS_KEY = 'mitori.kensoku.sess';
// 速さを「打つ瞬間(前60度)」で測るようにした時刻(8b764aa)。これより前で、測り方の印 m がない記録は「最速」で測った古い記録
export const HIT60_SINCE = Date.parse('2026-11-23T15:07:05+09:00');

// 角速度(度/秒)。設定で「角速度」を選んだときに見せる。TSUBAME との比較にも使う。竹刀の長さやしなりの仮定が入らない。
// 前の記録には w が無いので、同じ棒の上の2か所(剣先と、全長の1/4だけ手元寄りの物打ち)の速さの差 ÷ その間の長さ から出す。残す形(m/秒)は変えない
export const toolCm = (tool) => { const m = /(\d+(?:\.\d+)?)\s*$/.exec(tool || ''); return m ? Number(m[1]) : 101.5; }; // 木刀(形の大刀)は 101.5cm
export const degPerSec = (tip, mono, cm) => Math.max(0, tip - mono) / (cm * 0.0025) * 180 / Math.PI;
export const omegaOf = (r) => (r.w > 0 ? r.w : r.mono > 0 ? degPerSec(r.tip, r.mono, toolCm(r.tool)) : 0);

const pad = (n) => String(n).padStart(2, '0');
// 端末の時計の日付(0時で区切る)
export const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const isOld = (r) => !r.m && Date.parse(r.at) < HIT60_SINCE;
// 測り方の印 m: 'hit60'(水平から60度上を通る瞬間。〜2027-01-01)と 'peak'(振り下ろしの最高。それより後)。同じ振りでも peak のほうが高く出るので、速さはこの2つを比べない
// まとめの鍵は、hit60 を前のまま残し、peak だけに印を足す。端末に残っている前のまとめと重ならないので、本数は変わらない
export const PEAK = 'peak';
const howOf = (s) => s.how || '';
const keyOf = (day, tool, old, how) => `${day}|${tool}${old ? '|old' : ''}${how ? `|${how}` : ''}`;

// 1本ごとの記録 → 日ごとのまとめ { 'YYYY-MM-DD|道具[|old][|peak]': { d, tool, old, how, n, sum, best } }。確かでない振り(ok:0)は 'YYYY-MM-DD|道具|cnt'(本数だけ)
export function summarize(log) {
  const out = {};
  for (const r of log) {
    const v = Number(r.tip); if (!(v > 0) || !r.at) continue;
    const d = dayOf(r.at); const old = isOld(r); const tool = r.tool || '道具なし';
    if (r.ok === 0) { // 確かでない振り(2026-12-16): 本数だけに数え、速さ(平均・最高・自己ベスト)には入れない
      const kc = `${d}|${tool}|cnt`; const c = out[kc] || (out[kc] = { d, tool, old: false, cnt: true, n: 0, sum: 0, best: 0 }); c.n += 1; continue;
    }
    const how = r.m === PEAK ? PEAK : '', k = keyOf(d, tool, old, how);
    const s = out[k] || (out[k] = { d, tool, old, ...(how ? { how } : {}), n: 0, sum: 0, best: 0 });
    s.n += 1; s.sum += v; s.best = Math.max(s.best, v); const w = omegaOf(r); s.ws = (s.ws || 0) + w; s.wb = Math.max(s.wb || 0, w);
  }
  for (const s of Object.values(out)) { s.sum = +s.sum.toFixed(2); s.best = +s.best.toFixed(2); if (s.ws) { s.ws = Math.round(s.ws); s.wb = Math.round(s.wb); } }
  return out;
}

// 残してあるまとめと、今の記録から作ったまとめを合わせる。1本ごとの記録は古いものから消えるので、本数の多いほうを残す
export function mergeDays(stored, fresh) {
  const out = { ...(stored || {}) };
  // 公開の前から開いたままの画面は、peak の振りも前の鍵にまとめて残す。その分を2回数えないように、合計がぴったり同じなら前の鍵から除く
  for (const s of Object.values(fresh)) {
    if (howOf(s) !== PEAK) continue; const k = keyOf(s.d, s.tool, s.old), f = fresh[k];
    if (out[k] && out[k].n === (f ? f.n : 0) + s.n) { if (f) out[k] = f; else delete out[k]; }
  }
  for (const [k, s] of Object.entries(fresh)) if (!out[k] || s.n >= out[k].n) out[k] = s;
  return out;
}

// 画面に出す速さは時速(km/時)。2026-12-31 yuta がカードで「刀身の速度・時速」を選択。残す形は m/秒 のまま、見せるときだけ直す
export const KMH = 3.6;
// 設定で「角速度」を選んだ人には 度/秒 で見せる(2026-12-31 yuta「オプション的に入れとこうかな」)。角速度が分からない古いまとめは、本数だけにする
export const UNIT_KEY = 'mitori.speedo.unit';
export const useOmega = () => { try { return localStorage.getItem(UNIT_KEY) === 'w'; } catch (e) { return false; } };
export const unitName = () => (useOmega() ? '度/秒' : 'km/時');
export function inUnit(days) {
  const o = useOmega();
  return Object.fromEntries(Object.entries(days).map(([k, s]) => [k, s.hand || s.cnt ? s : !o ? { ...s, sum: s.sum * KMH, best: s.best * KMH } : s.ws > 0 ? { ...s, sum: s.ws, best: s.wb } : { ...s, cnt: true }]));
}

// 道具ごとの日の並び(古い測り方は除く)。新しい順。how('' か 'peak')を渡すと、その測り方の日だけ
// 渡さないと、日ごとに1つ(両方ある日は新しい測り方)。速さを日どうしで比べるときは、sameHow か how で測り方をそろえる
export function daysFor(days, tool, how) {
  const all = Object.values(days).filter((s) => !s.old && !s.hand && !s.cnt && s.tool === tool && (how == null || howOf(s) === how));
  return all.filter((s) => how != null || howOf(s) === PEAK || !all.some((x) => x.d === s.d && howOf(x) === PEAK)).sort((a, b) => (a.d < b.d ? 1 : -1));
}
// いちばん新しい日(d があれば、その日まで)と同じ測り方の日だけ
export function sameHow(days, tool, d) {
  const s = daysFor(days, tool).find((x) => !d || x.d <= d);
  return s ? daysFor(days, tool, howOf(s)) : [];
}
// 記録にある道具(古い測り方を除く)。多く振った順
export function tools(days) {
  const c = {};
  for (const s of Object.values(days)) if (!s.old && !s.hand && !s.cnt) c[s.tool] = (c[s.tool] || 0) + s.n;
  return Object.keys(c).sort((a, b) => c[b] - c[a]);
}
// 手で入れた本数を、日ごとのまとめに足す(本数だけ。平均・最高・自己ベストには入れない)。保存はしない(元は HAND_KEY)
// h.fix: 撮った本数の直し(AI の数えまちがいを本人が直した分。−もある。2026-12-15)。日の本数は、撮った本数 + 手で入れた本数 + 直し
export function withHand(days, hand) {
  const out = { ...days };
  for (const h of hand || []) { if (!(h && h.d && Number.isFinite(h.n) && h.n !== 0 && (h.n > 0 || h.fix))) continue; const k = `${h.d}|${HAND_TOOL}|hand`; const s = out[k] || (out[k] = { d: h.d, tool: HAND_TOOL, hand: true, old: false, n: 0, sum: 0, best: 0, typed: 0, fixed: 0 }); s.n += h.n; if (h.fix) s.fixed += h.n; else s.typed += h.n; }
  return out;
}
// その日の、撮った本数(道具・測り方すべて)
export function shotOn(days, d) { return Object.values(days).reduce((n, s) => n + (s.d === d && !s.hand ? s.n : 0), 0); }
// その日の、手で入れた記録と直し(新しい順)
export const handOn = (hand, d) => (hand || []).filter((h) => h && h.d === d && h.n !== 0).sort((a, b) => (a.at < b.at ? 1 : -1));
// その日の、すべての道具・測り方を合わせた本数(手で入れた分も)
export function countOn(days, d) { return Math.max(0, Object.values(days).reduce((n, s) => n + (s.d === d ? s.n : 0), 0)); }

// 続けた日数: 今日(まだ振っていなければ昨日)から、1本以上振った日が続いた数
export function streak(days, today) {
  const on = new Set(Object.values(days).filter((s) => s.n > 0 && countOn(days, s.d) > 0).map((s) => s.d));
  const t = new Date(`${today}T12:00:00`);
  if (!on.has(today)) t.setDate(t.getDate() - 1);
  let n = 0;
  while (on.has(dayOf(t))) { n += 1; t.setDate(t.getDate() - 1); }
  return n;
}

// その日より前の最高(同じ道具・その日と同じ測り方)
export function bestBefore(days, tool, d) {
  return sameHow(days, tool, d).filter((s) => s.d < d).reduce((m, s) => Math.max(m, s.best), 0);
}

// 日ごと: 今日から n 日ぶん(古い順)。振らなかった日は null
export function lastDays(days, tool, today, n = 14) {
  const by = Object.fromEntries(sameHow(days, tool, today).map((s) => [s.d, s]));
  const t = new Date(`${today}T12:00:00`); const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(t); x.setDate(t.getDate() - i); const d = dayOf(x); const s = by[d];
    out.push({ label: `${x.getMonth() + 1}/${x.getDate()}`, d, n: s ? s.n : 0, avg: s ? s.sum / s.n : null, best: s ? s.best : null });
  }
  return out;
}
// 週ごと(月曜はじまり): 今週から n 週ぶん(古い順)
export function lastWeeks(days, tool, today, n = 12) {
  const t = new Date(`${today}T12:00:00`); const mon = new Date(t); mon.setDate(t.getDate() - ((t.getDay() + 6) % 7));
  const list = sameHow(days, tool, today); const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const a = new Date(mon); a.setDate(mon.getDate() - i * 7); const b = new Date(a); b.setDate(a.getDate() + 6);
    const da = dayOf(a); const db = dayOf(b);
    const ss = list.filter((s) => s.d >= da && s.d <= db);
    const cnt = ss.reduce((m, s) => m + s.n, 0); const sum = ss.reduce((m, s) => m + s.sum, 0);
    out.push({ label: `${a.getMonth() + 1}/${a.getDate()}〜`, d: da, n: cnt, avg: cnt ? sum / cnt : null, best: cnt ? Math.max(...ss.map((s) => s.best)) : null });
  }
  return out;
}

// 目標 { count: 本数 or null, avg: m/秒 or null }
export const AVG_MIN_N = 10; // 平均の目標は10本から(少ない本数の平均はぶれるため)

// ---- バックアップ(本人が書き出す JSON。機種変更・ブラウザのデータ消去への備え) ----
export function makeBackup(log, days, goal, hand = []) {
  return { app: 'kensoku', v: 1, at: new Date().toISOString(), log, days, goal, hand };
}
// 読み込み: 同じ時刻・同じ速さの1本は重ねない。日ごとのまとめは本数の多いほう
export function mergeBackup(cur, b) {
  if (!b || b.app !== 'kensoku' || !Array.isArray(b.log)) throw new Error('ケンソク！のバックアップではありません');
  const seen = new Set(cur.log.map((r) => `${r.at}|${r.tip}`));
  const add = b.log.filter((r) => r && r.at && !seen.has(`${r.at}|${r.tip}`));
  const log = cur.log.concat(add).sort((x, y) => (x.at < y.at ? -1 : 1));
  const days = mergeDays(mergeDays(cur.days, b.days || {}), summarize(log));
  const goal = cur.goal && (cur.goal.count || cur.goal.avg) ? cur.goal : (b.goal || cur.goal);
  const ids = new Set((cur.hand || []).map((h) => h.id));
  const addH = (Array.isArray(b.hand) ? b.hand : []).filter((h) => h && h.id && !ids.has(h.id));
  const hand = (cur.hand || []).concat(addH);
  return { log, days, goal, hand, added: add.length + addH.length };
}

// ---- 見本の記録(?demo=…。画面の確かめ用。端末の記録は読まず、書きもしない) ----
// kind: 'none'(0本)、'one'(今日1本)、それ以外(40日ぶん。竹刀が主で木刀が少し。少しずつ速くなる。ところどころ休み。いちばん古い5日は「古い測り方」)
// ---- 今日のひと言(凛先生。決まりで作る。中山さん 2026-11-23「アドバイスは決まりで始め、あとでAI」) ----
// すぶろぐの価値: 一人稽古の「直す(A)」と「次の目標(P)」を、昔の自分との比較で言葉にする(claude/value-proposition-solo.md)。
// 話し手は凛先生(仮の名前。丁寧語で、ほめてから数字を添え、次の一手を1つ。中山さん 2026-12-12「未来さん系」「基本ポジティブ」)。
// 遅かった・下がったことは言わない(言い換えるか、本数・続けた日の良い面を出す)。技術の指導はしない(外れると信用を落とすため)。
// 返すもの: head=今日の答え / sub=この2週間 / next=次の一つ(1つだけ) / tone='pb'|'up'|'flat'|'down'|'wait'|'none'
const avgOf = (arr) => { const n = arr.reduce((m, s) => m + s.n, 0); return n ? arr.reduce((m, s) => m + s.sum, 0) / n : null; };
const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
export function insight(days, tool, today, goal = {}) {
  const list = tool ? sameHow(days, tool, today) : []; // 新しい順
  const t = list.find((s) => s.d === today) || null;
  const past = list.filter((s) => s.d < today);
  const avg7 = avgOf(past.slice(0, 7).filter((s) => s.n >= AVG_MIN_N));
  const bestBeforeV = past.reduce((m, s) => Math.max(m, s.best), 0);
  const bestDayAvg = past.filter((s) => s.n >= AVG_MIN_N).reduce((m, s) => Math.max(m, s.sum / s.n), 0);
  const nToday = countOn(days, today); const st = streak(days, today);
  const r = { head: '', sub: '', next: '', tone: 'none' };
  if (!t && nToday > 0) {
    r.tone = 'flat'; r.head = `今日は${nToday}本、よく振りましたね。`;
    if (goal.count && nToday < goal.count) r.next = `目標まで、あと${goal.count - nToday}本です。`;
    else if (goal.count) r.next = '今日の目標、達成です。おつかれさまでした。';
    else r.next = 'ケンソク！で撮ると、速さも残せます。';
  } else if (!t) {
    const last = past[0];
    r.head = last ? `今日もよろしくお願いします。前回(${md(last.d)})は平均 ${(last.sum / last.n).toFixed(1)} でした。` : '振ったら、ここで結果をお伝えしますね。';
    r.next = st > 0 ? `今日振ると、${st + 1}日連続です。` : (goal.count ? `今日の目標は ${goal.count}本です。` : '');
  } else {
    const a = t.sum / t.n;
    if (bestBeforeV > 0 && t.best > bestBeforeV) { r.tone = 'pb'; r.head = `自己ベスト更新です! ${t.best.toFixed(1)} m/秒。前の ${bestBeforeV.toFixed(1)} から伸びましたね。`; }
    else if (t.n < AVG_MIN_N) { r.tone = 'wait'; r.head = `あと${AVG_MIN_N - t.n}本、竹刀がはっきり映る振りがあると、今日の平均が出ますよ。`; }
    else if (avg7 == null) { r.tone = 'flat'; r.head = `はじめまして。今日の平均は ${a.toFixed(1)} です。ここから一緒に伸ばしていきましょう。`; }
    else {
      const d = a - avg7;
      if (d >= 0.3) { r.tone = 'up'; r.head = `今日は調子がいいですね。平均 ${a.toFixed(1)}、いつもより ${d.toFixed(1)} 速いです。`; }
      else if (d <= -0.3) { r.tone = 'down'; r.head = `今日も${nToday}本、よく振りましたね。こういう日は、一本一本の形を丁寧に振りましょう。`; }
      else { r.tone = 'flat'; r.head = `今日も安定していますね。平均 ${a.toFixed(1)} です。`; }
    }
    // 次の一つ: 本数の目標 → 1日の平均の最高 → 目標を決める、の順に1つだけ
    const nearBest = t.n >= AVG_MIN_N && bestDayAvg > 0 && a < bestDayAvg;
    if (goal.count && nToday < goal.count) r.next = `目標まで、あと${goal.count - nToday}本です。`;
    else if (goal.count && !nearBest) r.next = '今日の目標、達成です。おつかれさまでした。';
    else if (nearBest) r.next = `平均 ${bestDayAvg.toFixed(1)} を超えると、これまでで一番いい日になりますよ。`;
    else if (!goal.count) r.next = '1日の本数を決めると、残りの本数をお伝えできますよ。';
  }
  // この2週間: 伸びたときは伸びを、そうでないときは振った本数を(下がったとは言わない)
  const withN = list.filter((s) => s.n >= AVG_MIN_N);
  const a1 = avgOf(withN.slice(0, 7)); const a0 = avgOf(withN.slice(7, 14));
  const from = new Date(`${today}T12:00:00`); from.setDate(from.getDate() - 13); const fromD = dayOf(from);
  const n14 = Object.values(days).filter((s) => s.d >= fromD && s.d <= today).reduce((m, s) => m + s.n, 0);
  if (a1 != null && a0 != null && withN.length >= 10 && a1 - a0 >= 0.1) r.sub = `この2週間で平均が ${(a1 - a0).toFixed(1)} 上がっています。積み重ねが出ていますね。`;
  else if (n14 >= 50 && n14 > nToday) r.sub = `この2週間で ${n14}本振りました。続けていることが、一番の力です。`;
  return r;
}

export function demoLog(kind) {
  const now = Date.now(); const MS = 86400000;
  if (kind === 'none') return [];
  if (kind === 'one') return [{ at: new Date(now - 60000).toISOString(), tool: '竹刀 一般 120', tip: 12.6, mono: 9.07, hand: 3.1, m: 'hit60' }];
  const log = []; let r = 7; const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  for (let d = 40; d >= 0; d--) {
    if (d % 6 === 3 || d === 1) continue;
    const n = d === 0 ? 64 : 60 + Math.round(rnd() * 60);
    for (let i = 0; i < n; i++) {
      const t = new Date(now - d * MS - (n - i) * 20000);
      const bokuto = i % 5 === 0;
      const v = (bokuto ? 12.2 : 11.4) + rnd() * 4.2 - d * 0.045 + (d === 0 ? 0.8 : 0) + (d >= 36 ? 2.5 : 0);
      log.push({ at: t.toISOString(), tool: bokuto ? '木刀(形の大刀)' : '竹刀 一般 120', tip: +v.toFixed(2), mono: +(v * 0.72).toFixed(2), hand: 3.1, ...(d >= 36 ? {} : { m: 'hit60' }) });
    }
  }
  return log;
}

// ---- 戻り方(素振りのハブ・記録の画面。2026-12-10 依頼 2026-12-10-to-coder-suburi-hub.md の3) ----
// 画面の「←」と、ブラウザの戻る(Android の◀・スワイプ、iPhone のスワイプ)を、同じ行き先にする。
// target: 戻る先の URL。prevRe: 直前のページが戻る先かを、referrer のパスで見分ける正規表現。
// 直前のページが戻る先なら、そのまま1つ戻る(履歴を増やさない)。違うときは、履歴に1つ足しておき、戻る操作で戻る先へ置き換えて移る
export function wireBack(btn, target, prevRe) {
  const url = new URL(target, location.href).href;
  let fromTarget = false;
  try { const u = new URL(document.referrer); fromTarget = u.origin === location.origin && prevRe.test(u.pathname); } catch (e) { fromTarget = false; }
  if (btn) btn.addEventListener('click', (e) => { e.preventDefault(); if (fromTarget && history.length > 1) history.back(); else location.replace(url); });
  if (fromTarget) return;
  try {
    if (!(history.state && history.state.sbTop)) { history.replaceState({ sbBase: 1 }, ''); history.pushState({ sbTop: 1 }, ''); }
    window.addEventListener('popstate', (e) => { if (e.state && e.state.sbBase) location.replace(url); });
  } catch (e) { /* 履歴を扱えない端末は、画面の「←」だけ */ }
}
