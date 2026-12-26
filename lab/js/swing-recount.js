// 素振りの本数を、振り終わってから数え直す(2026-12-25)。
// 竹刀は速く振るとぶれて見えないコマが多い。手首の上下は見えているので、手首の高さだけで数える。
// 終わってから数えるので「その回のふつうの振り」が分かり、それに比べて小さすぎる動き・間が近すぎる動きを外せる。
// 確かめた動画: 約5分の素振り(6セット)173本中173本、0916 は 26本中26本(余分1)。骨格が1秒10回のとき。しきい値は前の動画で決めた
const RISE = 0.25, SMALL = 0.4, NEAR = 0.45; // 上がり下がりの最小(胴の長さが1) / ふつうの振りに対する大きさ・間隔の下限
const mid = (a) => { const b = a.slice().sort((x, y) => x - y), h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };
// 骨格の17点 [x, y, 自信] → 手首の高さ(0 = 肩、+ が上、胴の長さが1)。見えないときは null
export function wristHeight(kp) {
  const pick = (ids, c) => ids.map((i) => kp[i]).filter((q) => q && q[2] > c), S = pick([5, 6], 0.2), H = pick([11, 12], 0.2), W = pick([9, 10], 0.15);
  if (!S.length || !H.length || !W.length) return null;
  const avg = (a) => a.reduce((m, q) => m + q[1], 0) / a.length, s = avg(S), torso = avg(H) - s, w = W.reduce((m, q) => m + q[2], 0);
  if (torso <= 0) return null;
  return (s - W.reduce((m, q) => m + q[1] * q[2], 0) / w) / torso;
}
// P: [[秒, 手首の高さ], …]  seen: 竹刀で数えた振りの時刻(秒)。戻り値: 振りの時刻(手首がいちばん高い時)の列
export function recount(P, seen) {
  const hit = (z) => seen.some((t) => t > z.t - 0.2 && t < z.t + 0.9); // 竹刀でも数えていたか
  let E = [], low = Infinity, up = false, top = 0, at = 0, from = 0;
  for (const [t, y] of P) {
    if (y == null) continue;
    if (!up) { if (y < low) low = y; if (y > low + RISE) { up = true; top = y; at = t; from = low; } continue; }
    if (y > top) { top = y; at = t; }
    if (y < top - RISE) { E.push({ t: at, h: top - from }); up = false; low = y; }
  }
  if (E.length >= 4) {
    const h = mid(E.map((e) => e.h)); E = E.filter((e) => e.h >= h * SMALL);
    const g = E.length > 1 ? mid(E.slice(1).map((e, i) => e.t - E[i].t)) : 0, near = Math.max(0.25, g * NEAR), out = [];
    for (const e of E) if (!out.length || e.t - out[out.length - 1].t >= near) out.push(e);
    E = out;
  }
  // 最初のほう: 竹刀では数えていなくて、次まで間があいたか小さいものは、位置について構える動きとみて外す(3つまで)
  for (let k = 0; k < 3 && E.length >= 8 && seen; k++) {
    const z = E[0], b = E.slice(1, 7), g = mid(b.slice(1).map((e, i) => e.t - b[i].t)), h = mid(b.map((e) => e.h));
    if (hit(z) || !(b[0].t - z.t > g * 1.5 || z.h < h * 0.65)) break;
    E.shift();
  }
  // 最後の1つ: 竹刀では数えていなくて、間があいたか小さいものは、竹刀を下ろして止めに来る動きとみて外す
  if (E.length >= 8 && seen) {
    const z = E[E.length - 1], b = E.slice(-7, -1), g = mid(b.slice(1).map((e, i) => e.t - b[i].t)), h = mid(b.map((e) => e.h));
    if (!hit(z) && (z.t - b[b.length - 1].t > g * 1.5 || z.h < h * 0.65)) E.pop();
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
