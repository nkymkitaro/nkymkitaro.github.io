// とめたあとに、1回の素振りの中で変わった所を言葉にする(2026-12-30 yuta「ヒントになるような事実を的確な日本語で教えてあげよう。フォームの言語化を手伝う」)
// 使うのは、1本の間隔と、手が上がった高さだけ(録画のコマと合っていたもの)。良し悪しは言わない。はっきりしないときは null を返し、何も出さない
// 確かめた動画: 0649(10〜11本目から間隔 0.70→0.45秒、手の高さも同じ所で下がる)・0023・1123 を、それぞれ3〜4回ページに流したもの
const SIDE = 5; // 変わり目の前と後に、少なくともこの本数
const GAP = 1.2, TOP = 0.07; // 変わったと言う大きさ: 間隔は1.2倍、手の高さは胴の長さの7%
const SIZE = 0.08; // 体の写る大きさがこれ以上変わったら、手の高さは言わない(立つ場所が変わると、同じ振りでも高さが違って見える。1123 は休みのあと、カメラから離れて立っていた)
const SAME = 0.05; // 打ち終わりの手の高さが「ほぼ同じ」と言える差
const mid = (a) => { const b = a.slice().sort((x, y) => x - y), h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };
const off = (a, m) => a.reduce((s, x) => s + Math.abs(x - m), 0);
// X: [[何本目, 値], …] を2つに分け、ばらつきがいちばん小さくなる所を探す。前と後がはっきり分かれないときは null
// ふだんのばらつき(blur)は真ん中の値で見る: 骨格の回数が少ないと、頂点を取りそこねた1本だけが大きく外れる
// at: 何本目で分けるかが、もう決まっているとき
function split(X, at) {
  let best = null;
  for (let i = SIDE; i <= X.length - SIDE; i++) {
    if (at && X[i][0] !== at) continue;
    const A = X.slice(0, i).map((x) => x[1]), B = X.slice(i).map((x) => x[1]), a = mid(A), b = mid(B), e = off(A, a) + off(B, b);
    if (!best || e < best.e) best = { e, a, b, A, B, k: X[i][0] };
  }
  if (!best) return null;
  const { a, b, A, B } = best, blur = mid([...A.map((x) => Math.abs(x - a)), ...B.map((x) => Math.abs(x - b))]), m = (a + b) / 2, up = b > a, apart = (S, hi) => S.filter((x) => (x > m) === hi).length / S.length;
  return apart(A, !up) >= 0.8 && apart(B, up) >= 0.8 && Math.abs(b - a) > 3 * blur ? best : null;
}
// P: [[秒, 手首の高さ, 胴の写る長さ], …]  T: 振りの時刻(手首がいちばん高い時)
export function changeOf(P, T) {
  if (!T || T.length < SIDE * 2 + 1) return null;
  const Q = P.filter((p) => p[1] != null), S = T.map((t, i) => {
    const near = Q.filter((p) => Math.abs(p[0] - t) < 0.2).map((p) => p[1]), body = Q.filter((p) => p[2] > 0 && Math.abs(p[0] - t) < 0.5).map((p) => p[2]), z = T[i + 1] == null ? t + 0.7 : Math.min(T[i + 1], t + 1.5), down = Q.filter((p) => p[0] > t && p[0] < z).map((p) => p[1]);
    return { t, n: i + 1, gap: i ? t - T[i - 1] : null, top: near.length ? Math.max(...near) : null, size: body.length ? mid(body) : 0, low: down.length ? Math.min(...down) : null };
  });
  const usual = mid(S.slice(1).map((s) => s.gap)), G = S.filter((s) => s.gap != null && s.gap < usual * 2.2).map((s) => [s.n, s.gap]), H = S.filter((s) => s.top != null).map((s) => [s.n, s.top]); // 途中の休みは、間隔に入れない
  let g = split(G);
  if (g && Math.max(g.a, g.b) / Math.min(g.a, g.b) < GAP) g = null;
  let h = (g && split(H, g.k)) || split(H); if (h && Math.abs(h.b - h.a) < TOP) h = null;
  const size = (L) => mid(L.map((s) => s.size)), moved = (n) => { const a = size(S.filter((s) => s.n < n)), b = size(S.filter((s) => s.n >= n)); return !(a > 0 && b > 0) || Math.abs(b / a - 1) > SIZE; };
  if (h && moved(h.k)) h = null;
  if (g && h && Math.abs(g.k - h.k) > 2) h = null; // 別々の所で変わったときは、間隔だけを言う
  if (!g && !h) return null;
  const k = (g || h).k, A = S.filter((s) => s.n < k), B = S.filter((s) => s.n >= k), of = (L, f) => mid(L.map((s) => s[f]).filter((x) => x != null));
  // 見くらべる2本: それぞれの中で、間隔と手の高さがいちばんふつうの1本(始めと終わり、変わり目のすぐそばは除く)
  const pick = (L, gm) => { const tm = of(L, 'top'), c = (s) => Math.abs(s.top - tm) / 0.05 + (gm ? Math.abs(s.gap - gm) / 0.05 : 0), C = L.filter((s) => s.top != null && s.gap != null && s.n > 1 && s.n < S.length && s.n !== k && s.n !== k - 1); return C.reduce((m, s) => (c(s) < c(m) ? s : m), C[0]); };
  const a = pick(A, g && g.a), b = pick(B, g && g.b);
  const rest = S[k - 1].gap > usual * 2.2 && S[k - 1].gap >= 2 ? S[k - 1].gap : 0; // 休みのすぐあとから変わった
  return { k, rest, gap: g && [g.a, g.b], top: h && [h.a, h.b], same: !moved(k) && Math.abs(of(A, 'low') - of(B.slice(0, -1), 'low')) < SAME, see: [a, b].map((s) => ({ n: s.n, t: s.t, gap: s.gap })) }; // 最後の1本は、竹刀を下ろす動きが混ざるので外す
}
// 見出しの1文。何本目からかは1本ほどずれるので「あたり」
export function wordsOf(c) {
  const tempo = c.gap && (c.gap[1] < c.gap[0] ? ['テンポが上がり', 'テンポが上がっています'] : ['テンポがゆっくりになり', 'テンポがゆっくりになっています']), hand = c.top && `手の上がる高さが${c.top[1] < c.top[0] ? '低く' : '高く'}なっています`;
  return `${c.rest ? `${Math.round(c.rest)}秒あけたあと、${c.k}本目から` : `${c.k}本目あたりから`}${tempo && hand ? `${tempo[0]}、${hand}` : tempo ? tempo[1] : hand}。`;
}

// ---- 変わった所に合う研究(2026-12-30 yuta「論文を引用するのは面白そう」) ----
// 決まり: 原文か抄録で数字を確かめたものだけを載せる。何人の、何を調べた研究かを必ず書く。「こうすれば上達する」とは言わない。文は1つ
export const STUDIES = {
  lift: { text: '大学の剣道部員20人の面打ちを調べた研究では、竹刀を大きく、速く振り上げることが、打つまでの時間を短くする要素の一つでした。', by: '村瀬ほか、2017年', url: 'https://www.jstage.jst.go.jp/article/ijshs/15/0/15_201611/_article' },
  fist: { text: '剣道の経験者242人への調査では、振りかぶるときにいちばん意識する所として、約半数が「左こぶし」を挙げました。', by: '植田ほか、2002年', url: 'https://koara.lib.keio.ac.jp/xoonips/modules/xoonips/download.php/AN00135710-00410001-0023.pdf?file_id=61094' },
  same: { text: '経験者7人と未経験者7人の素振りを比べた研究では、経験者のほうが、1本ごとの竹刀の動きがわずかにそろっていました。', by: '鳥越ほか、2020年', url: 'https://ubi-naist.github.io/paper/JSAI/202003_DOCMAS-WSSIT_torigoe_kendo.pdf' },
};
// c: changeOf の答え  last: 前の回に見せた研究。手の高さが変わった回は2つあるので、前と違うほうを見せる
export const studyOf = (c, last) => (!c.top ? 'same' : (c.gap ? ['lift', 'fist'] : ['fist', 'lift']).find((k) => k !== last));
