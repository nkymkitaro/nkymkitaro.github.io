// 素振りの本数を、振り終わってから数え直す(2026-12-25)。
// 竹刀は速く振るとぶれて見えないコマが多い。手首の上下は見えているので、手首の高さだけで数える。
// 終わってから数えるので「その回のふつうの振り」が分かり、それに比べて小さすぎる動き・間が近すぎる動きを外せる。
// 確かめた動画: 約5分の素振り(6セット)173本中173本、0916 は 26本中26本(余分1)。骨格が1秒10回のとき。しきい値は前の動画で決めた
const RISE = 0.25, SMALL = 0.4, NEAR = 0.45; // 上がり下がりの最小(胴の長さが1) / ふつうの振りに対する大きさ・間隔の下限
const FOREARM = 0.65; // ひじから手首までの長さの上限(胴の長さが1)
const SPLIT = 0.35, SLOW_FALL = 0.45; // 間がふつうの0.7倍より近いとき、手首がこの割合まで戻らなければ同じ1本 / 下ろす速さが、続く振りのこの割合より遅ければ、構える動き
const BACK = 0.6; // 間が近くても、間で手首がふつうの振りの高さのこの割合まで戻っていれば別の1本
// 1本の間隔の下限(秒)。前は0.25で固定だったので、0.3秒より速い早素振りは、1本おきに消えて約半分になっていた(2026-12-31 yuta「早い人いるよ？」)。
// その回のふつうの間隔が0.36秒より短いときだけ下げる(途中で速くなる回もあるので、間隔の NEAR 倍まで)。それよりゆっくりの素振りは、前とまったく同じ
const floorOf = (g) => (g < 0.36 ? Math.max(0.1, g * NEAR) : 0.25);
const mid = (a) => { const b = a.slice().sort((x, y) => x - y), h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };
// 骨格の17点 [x, y, 自信] → 手首の高さ(0 = 肩、+ が上、胴の長さが1)。見えないときは null
export function wristHeight(kp) {
  const pick = (ids, c) => ids.map((i) => kp[i]).filter((q) => q && q[2] > c), S = pick([5, 6], 0.2), H = pick([11, 12], 0.2), W = pick([9, 10], 0.15);
  if (!S.length || !H.length || !W.length) return null;
  const avg = (a) => a.reduce((m, q) => m + q[1], 0) / a.length, s = avg(S), torso = avg(H) - s;
  if (torso <= 0) return null;
  // ひじから手首までが胴の長さの0.65倍を超えることはない(ふつうは5割ほど)。超えたら、竹刀の上を手首と見まちがえているので、もう片方だけを使う
  // (2026-12-31: 下ろした所で手首が竹刀の先へ飛び、1本が2つに割れたり、次の1本が消えたりした)
  const far = (i) => kp[i - 2] && kp[i - 2][2] > 0.2 && Math.hypot(kp[i][0] - kp[i - 2][0], kp[i][1] - kp[i - 2][1]) > torso * FOREARM;
  if (W.length === 2 && far(9) !== far(10)) W.splice(far(9) ? 0 : 1, 1);
  const w = W.reduce((m, q) => m + q[2], 0);
  return (s - W.reduce((m, q) => m + q[1] * q[2], 0) / w) / torso;
}
// 骨格 → [胴の写る長さ, 肩の横の位置, 肩の高さ](絵の高さ・幅・高さに対する割合)。とめたあとに言葉と写真を作るのに使う(swing-words.js)
export function bodyAt(kp, W, H) {
  const avg = (ids, k) => { const Q = ids.map((i) => kp[i]).filter((q) => q && q[2] > 0.2); return Q.length ? Q.reduce((m, q) => m + q[k], 0) / Q.length : NaN; }, y = avg([5, 6], 1);
  return [(avg([11, 12], 1) - y) / H, avg([5, 6], 0) / W, y / H];
}
// 頂点 t のあと(次の頂点まで、長くて1.2秒)で、手首がいちばん速く下りた速さ。0.12〜0.25秒の間で見る(1コマの読み違いに引きずられないように)
function fall(P, t, next) {
  const Q = P.filter((p) => p[1] != null && p[0] >= t - 0.08 && p[0] <= Math.min(next, t + 1.2)); let m = 0;
  for (let i = 0; i < Q.length; i++) for (let j = i + 1; j < Q.length && Q[j][0] - Q[i][0] <= 0.25; j++) if (Q[j][0] - Q[i][0] >= 0.12) m = Math.max(m, (Q[i][1] - Q[j][1]) / (Q[j][0] - Q[i][0]));
  return m;
}
// 構えて止まっているか(「はじめ！」の合図を出す時。2026-12-31 yuta「数え始める合図欲しいね」)。直近0.5秒、手首が構えの高さ(肩と腰の間)でほとんど動かない。loose: ゆれを大きめに許す
export function inKamae(P, loose = false) {
  const e = P.length ? P[P.length - 1][0] : 0, Q = P.filter((p) => p[0] >= e - 0.55), y = Q.map((p) => p[1]).filter((v) => v != null);
  if (y.length < 4 || y.length < Q.length * 0.8 || Q[0][0] > e - 0.4) return false;
  const lo = Math.min(...y), hi = Math.max(...y); return lo > -0.9 && hi < -0.2 && hi - lo < (loose ? 0.25 : 0.12);
}
// 早素振りの区間を戻す(2027-01-02)。ゆっくり・ふつう・早素振り・全力を1回に続けて撮ると、全体のふつう(間隔約1秒)に比べて
// 早素振り(約0.4秒、上下は半分ほど)が「近すぎる」「小さすぎる」で消えた(TSUBAMEの42本に対し38〜39本)。
// 前の数え方で数えたあと、次の条件がそろって4本以上続く所だけ、その区間を1本ずつ数え直す:
// 間隔がふつうの0.6倍より短くそろう(0.7〜1.4倍) / 高さがそろう(区間のふつうの0.65倍以上) / 間で手首が区間の高さの0.65倍以上下りる / 頂点の前か後のコマも高い(1コマだけの飛びを除く)
const FAST_N = 4, FAST_GAP = 0.6;
function fastRuns(P, raw, out, g, h) {
  const Q = P.filter((p) => p[1] != null), wide = (e) => { const i = Q.findIndex((p) => p[0] === e.t), n = [Q[i - 1], Q[i + 1]].filter((p) => p && Math.abs(p[0] - e.t) < 0.2); return n.some((p) => p[1] >= e.top - e.h * 0.8); }; // 1コマだけ手首が飛んだ所は、前後のコマがずっと低い
  const runs = []; let cur = [];
  const close = () => { if (cur.length >= FAST_N) runs.push(cur); cur = []; };
  for (let i = 0; i < raw.length; i++) {
    const e = raw[i], b = cur[cur.length - 1];
    if (b && e.t - b.t < g * FAST_GAP) { cur.push(e); continue; }
    close(); cur = [e];
  }
  close();
  let R = out;
  for (const run0 of runs) {
    // 区間の中をそろった所だけにしぼる(間隔・高さ・戻り)
    const dt = mid(run0.slice(1).map((e, i) => e.t - run0[i].t)), hr = mid(run0.map((e) => e.h));
    if (hr < h * SMALL) continue;
    const fit = (e) => e.h >= hr * 0.65 && e.h <= hr * 1.6 && wide(e), pair = (p, e) => e.t - p.t >= dt * 0.7 && e.t - p.t <= dt * 1.4 && Math.min(p.top, e.top) - (e.top - e.h) >= hr * 0.65;
    const parts = []; let s = [];
    for (const e of run0) { if (fit(e) && (!s.length || pair(s[s.length - 1], e))) s.push(e); else { parts.push(s); s = fit(e) ? [e] : []; } }
    parts.push(s);
    for (const run of parts) {
      if (run.length < FAST_N) continue;
      const a = run[0].t - 0.05, z = run[run.length - 1].t + 0.05;
      if (R.filter((e) => e.t >= a && e.t <= z).length >= run.length) continue;
      R = [...R.filter((e) => e.t < a || e.t > z), ...run].sort((x, y) => x.t - y.t);
    }
  }
  return R;
}
// P: [[秒, 手首の高さ], …]  seen: 竹刀で数えた振りの時刻(秒)。戻り値: 振りの時刻(手首がいちばん高い時)の列
export function recount(P, seen) {
  let E = [], low = Infinity, up = false, top = 0, at = 0, from = 0;
  for (const [t, y] of P) {
    if (y == null) continue;
    if (!up) { if (y < low) low = y; if (y > low + RISE) { up = true; top = y; at = t; from = low; } continue; }
    if (y > top) { top = y; at = t; }
    if (y < top - RISE) { E.push({ t: at, h: top - from, top }); up = false; low = y; }
  }
  const raw = E.slice();
  if (E.length >= 4) {
    const h = mid(E.map((e) => e.h)); E = E.filter((e) => e.h >= h * SMALL);
    const g = E.length > 1 ? mid(E.slice(1).map((e, i) => e.t - E[i].t)) : 0, lo = floorOf(g), near = Math.max(lo, g * NEAR), out = [];
    // 間が近い2つは、頂点が2つに割れた1本(手首があまり戻らない)か、続けて打った2本(連続左右面など。手首が戻る)。戻りの深さで分ける
    // 1本にまとめるときは、高いほうを残す(低いほうを残すと、最後の1本が「止めに来る動き」とみられて消えた)。間は、まとめた中の始めの頂点から測る(次の本物の1本まで巻きこまないように)
    let first = 0;
    for (const e of E) {
      const b = out[out.length - 1];
      if (b && e.t - first >= near && e.t - b.t < g * 0.7 && Math.min(b.top, e.top) - (e.top - e.h) < h * SPLIT) { if (e.top > b.top) out[out.length - 1] = e; continue; } // 振りかぶったまま手が頭や腕に隠れて、一瞬だけ低く読めた所
      if (!b || e.t - first >= near || (e.t - first >= lo && Math.min(b.top, e.top) - (e.top - e.h) >= h * BACK)) { out.push(e); first = e.t; } else if (e.top > b.top) out[out.length - 1] = e;
    }
    E = fastRuns(P, raw, out, g, h);
  }
  // 始めの2〜4つが続く動きで、そのあと大きく間があき、どれもふだんよりはっきり低い: 竹刀を持ち直して構える動きとみて、まとめて外す
  // (2026-12-27 6:49 の録画: 3つ続いてから6秒あけて振り始めた。1つずつ見る下の決まりでは、間が近いので外れなかった)
  for (let k = Math.min(4, E.length - 7); k > 1; k--) {
    const b = E.slice(k, k + 6), g = mid(b.slice(1).map((e, i) => e.t - b[i].t)), tp = mid(b.map((e) => e.top));
    if (b[0].t - E[k - 1].t > g * 3 && E.slice(0, k).every((e) => e.top < tp - 0.2)) { E = E.slice(k); break; }
  }
  // 始めの1〜2つ: そのあと大きく間があいて、ふだんより低いものは、位置につく動きとみて外す(2026-12-27 0:23 の録画: 歩いて位置につく動き)
  for (let k = 0; k < 2 && E.length >= 8; k++) {
    const z = E[0], b = E.slice(1, 7), g = mid(b.slice(1).map((e, i) => e.t - b[i].t)), tp = mid(b.map((e) => e.top));
    const lone = b[0].t - z.t > g * 3 && (z.top < tp || z.top > tp + 0.4); // 高すぎるもの: 手首だけの小さい振りの前に、上から構えに下ろす動き(2026-12-31)
    const f = fall(P, z.t, b[0].t) / mid(b.slice(0, 5).map((e, i) => fall(P, e.t, b[i + 1].t))); // 構える動きは、振りとちがってゆっくり下りる。間があかずに振り始めても、これで分かる(2026-12-31)
    if (!lone && !(f < SLOW_FALL)) break;
    E.shift();
  }
  // 最後の1つ: 竹刀では数えていなくて、小さいか、手首が肩より上まで上がっていないものは、止めに来る動きとみて外す
  // (2026-12-26 夜の5本: 最後の1本は大きく間もあくので、「間があいた」では外さない。止めに来る動きは手首が肩より下のまま)
  if (E.length >= 8 && seen) {
    const z = E[E.length - 1], b = E.slice(-7, -1), h = mid(b.map((e) => e.h)), tp = mid(b.map((e) => e.top)), g = mid(b.slice(1).map((e, i) => e.t - b[i].t));
    const late = z.t - b[b.length - 1].t > g * 3 && z.top < tp; // 大きく間があいて、ふだんより低い: 撮っている端末へ歩いて止めに来る動き(2216: 1.9秒あと、肩より下)
    if (!seen.some((t) => t > z.t - 0.2 && t < z.t + 0.9) && (z.h < h * 0.65 || z.top < tp - 0.3 || late)) E.pop();
  }
  return E.map((e) => e.t);
}
// 結果に出す本数。{ n: 本数, T: 振りの時刻(秒)。竹刀の数えのままのときは null }
// 骨格が少ない端末では、竹刀の数えのまま(速い振りを拾いきれないため)
export function finalCount(P, seen) {
  const keep = { n: seen.length, T: null }; if (P.length < 10) return keep;
  const step = mid(P.slice(1).map((p, i) => p[0] - P[i][0])); if (step > 0.4) return keep;
  if (step > 0.21) { const T = recount(P, seen); return T.length > seen.length ? { n: T.length, T } : keep; } // 骨格が1秒2.5〜5回: 速い連続はこぼすので、竹刀の数えより多いときだけ使う(2026-12-26 道場のスマホは約4回。手首で32本、竹刀で10本)
  const T = recount(P, seen); if (T.length < 2) return keep;
  if (mid(T.slice(1).map((t, i) => t - T[i])) < step * 4 && seen.length > T.length) return keep;
  return { n: T.length, T };
}
// 早く始めた回の数え方(2026-12-27)。sure: 前からの条件で「準備ができた」と確かめた時刻(秒)。
// 待ちを短くすると、構えに入る動きまで1本と数えやすい。そこで sure からあとは前とまったく同じに数え、
// それより前の動きは、あとの振りと同じ高さ・同じ拍子でつながっているときだけ足す。だから前の数え方より減ることはない
const HEAD_GAP = 1.6, HEAD_TOP = 0.15; // 次の振りまでの間(ふつうの間の何倍まで) / 手首の頂点が、ふつうの振りよりどこまで低くてよいか
export function countFrom(P, seen, sure) {
  if (sure == null) return finalCount(P, seen);
  const base = finalCount(P.filter((p) => p[0] >= sure), seen), T = base.T;
  if (!T || T.length < 4) { const all = finalCount(P, seen); return all.T && all.T.length >= 5 ? all : base; } // 短い回・重いスマホ: 境目のあとが少なすぎるときは、始めからの全部で数える(振ったのに結果が出ない、をなくす)
  const topAt = new Map(P), g = mid(T.slice(1).map((t, i) => t - T[i])), top = mid(T.slice(0, 7).map((t) => topAt.get(t))), head = [];
  let next = T[0];
  for (const t of recount(P, seen).filter((x) => x < T[0] - Math.max(floorOf(g), g * NEAR)).reverse()) {
    if (next - t > g * HEAD_GAP || topAt.get(t) < top - HEAD_TOP) break;
    head.unshift(next = t);
  }
  return { n: base.n + head.length, T: [...head, ...T] };
}
