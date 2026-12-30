// 話した(書いた)ひとことを、稽古の記録に変える。文字だけを受け取り、端末の中だけで読む(通信なし)。
// 例: 「基本30分、地稽古20分、面を50本」 → { ki:30, ji:20, kd:{面:50} }
// 読めなかった言葉は捨てずに rest で返す。画面で見せて、本人に決めてもらう。
const KAN = { 〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function kanji(s) { // 三百五十 → 350
  if (!/[十百千]/.test(s)) return +[...s].map(c => KAN[c] ?? c).join('');
  let sum = 0, n = 0;
  for (const c of s) {
    const u = { 十: 10, 百: 100, 千: 1000 }[c];
    if (u) { sum += (n || 1) * u; n = 0; } else n = n * 10 + (KAN[c] ?? +c);
  }
  return sum + n;
}
const UNIT = '(?:時間|分|本|回|周|セット|ずつ)';
// 音声入力の書き間違いをそろえる。ふつうの言葉にもなる字(道・同・月など)は、技だと分かる並びのときだけ直す
const FIX = [
  [/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)],
  [/(\d),(\d{3})/g, (_, a, b) => a + b],
  [new RegExp(`\\d*[〇一二三四五六七八九十百千][〇一二三四五六七八九十百千\\d]*(?=${UNIT})`, 'g'), s => String(kanji(s))],
  [/(\d+)([百千])(?=本|回)/g, (_, a, b) => String(a * (b === '百' ? 100 : 1000))],
  [/(?:じ|ジ|自|事|時|字|持|児)(?:稽古|げいこ|けいこ|ゲイコ|芸子)|地(?:げいこ|けいこ|ゲイコ|芸子|競子)/g, '地稽古'],
  [/(?:かかり|カカリ|係り?|掛り?|懸かり|懸り|がかり)(?:稽古|げいこ|けいこ)/g, '掛かり稽古'],
  [/(?:基本|きほん|キホン)(?:稽古|げいこ|けいこ|練習|打ち(?!込))?/g, '基本稽古'],
  [/(?:すぶり|スブリ|素ぶり|素振(?!り)|酢ぶり|巣ぶり)/g, '素振り'],
  [/(?:はや|速|早|ハヤ)素振り|跳躍素振り|(?:早|速)ぶり/g, '早素振り'],
  [/(?:きり|霧|桐|切)(?:かえし|返し|がえし|帰し)|切りかえし/g, '切り返し'],
  [/(?:うちこみ|打込み?|内込み|打ちこみ|撃ち込み)/g, '打ち込み'],
  [/(?:おいこみ|追込み?|追いこみ|老い込み)/g, '追い込み'],
  [/(?:籠手|コテ|こて(?!ん)|甲手)/g, '小手'],
  [/メン(?!ト|バ|タ|ズ)|めん(?!ど|く|ば|ぼ)|麺/g, '面'],
  [/免(?=(?:を|は|が|も|、|打ち)*\d)/g, '面'],
  [/ギャク|ぎゃく/g, '逆'],
  [/(小手|返し|抜き|引き|払い|すり上げ|逆|面|の)(?:ドウ|どう|銅|堂|道(?!場|具)|同(?!じ))(?!し|や|も|い|な)/g, '$1胴'],
  [/(?:ドウ|どう|銅|堂|道|同)(?=(?:を|は|が|も|、|打ち)*\d+(?:本|回))/g, '胴'],
  [/(?:ツキ|つき|月|付き|着き)(?=(?:を|は|が|も|、)*\d+(?:本|回))/g, '突き'],
  [/(?:出端|出鼻|出花|出はな|ではな|でばな|デバナ)(?:の)?(?=面|小手)/g, '出ばな'],
  [/(?:ひき|弾き|引)(?=面|小手|胴)/g, '引き'],
  [/(?:かえし|帰し|返)(?=胴|逆胴|面|小手)/g, '返し'],
  [/(?:ぬき|貫き|抜)(?=胴|面|小手)/g, '抜き'],
  [/(?:はらい|祓い|払)(?=面|小手|胴)/g, '払い'],
  [/(?:すりあげ|摺り上げ|擦り上げ|摺上げ|刷り上げ|すり揚げ)/g, 'すり上げ'],
  [/担ぎ(?=面|小手)/g, 'かつぎ'],
  [/左右の?面/g, '左右面'],
];
// 元の文のどこから来た字かを覚えたまま、置きかえる
function normalize(text) {
  let s = '', at = [];
  for (let i = 0; i < text.length; i++) if (!/[ \t\u3000]/.test(text[i])) { s += text[i]; at.push([i, i + 1]); }
  for (const [re, to] of FIX) {
    let out = '', a = [], last = 0;
    for (const m of s.matchAll(re)) {
      const w = typeof to === 'function' ? to(...m) : to.replace(/\$(\d)/g, (_, n) => m[n]);
      out += s.slice(last, m.index); a = a.concat(at.slice(last, m.index));
      const span = [at[m.index][0], at[m.index + m[0].length - 1][1]];
      out += w; for (let i = 0; i < w.length; i++) a.push(span);
      last = m.index + m[0].length;
    }
    s = out + s.slice(last); at = a.concat(at.slice(last));
  }
  return { s, at };
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LOSE = /^[をがはにも]?(?:\d+[本回])?(?:を|が)?(?:打たれ|取られ|決められ|もらっ|入れられ|やられ)/;
const WIN = /^[をがはもで]?(?:\d+[本回])?(?:を|が|も)?(?:決ま(?!ら)|決め(?!ら)|取っ|取れ(?!な)|とれ(?!な)|とっ|入っ|きま(?!ら))/;
const NOT = /^(?:は|も|しか|を)?(?:でき|やら|打て|打た|して|し)(?:な|ず|い?ま?せん)/;
const FREE = /(?:次は|次回|次の稽古|今度は|明日は|来週は|目標は)/;
const FILL = /^(?:えーと|えっと|えー|あのー?|そのー?|まあ|今日は?|本日は?|まず|それから|そして|そのあと|あとは?|次に|最後に|全部で|約|だいたい|道場で|家で|一人で|稽古で?|練習|やって|やった|やりました|やり|しました|した|して|打ちました|打った|打って|打ち|振りました|振った|振って|でした|です|ました|だけ|くらい|ぐらい|ほど|程度|間|技|内訳は?|うち|を|は|が|も|と|や|で|の|に|、|。|,|\.|！|!|\s)+/;
const tidy = s => { let p; do { p = s; s = s.replace(FILL, ''); } while (p !== s); return s.replace(/[、。,.\s]+$/, ''); };

/** v: { sk:[素振りの種類], waza:[技と基本稽古の中身], own:[[k,名前,'分'|'回']], menus:[名前] } */
export function readSay(text, v) {
  const { s, at } = normalize(String(text)), used = new Uint8Array(s.length);
  const r = { ki: 0, ji: 0, sk: {}, kd: {}, w: {}, l: {}, own: {}, day: null, base: null, memo: [], good: [], said: [], rest: [] };
  const eat = (a, b) => used.fill(1, a, b);
  // 「次は…」から文の終わりまでは、これからの話。数えない
  const free = new Uint8Array(s.length);
  for (const m of s.matchAll(new RegExp(FREE.source + '[^。\\n]*', 'g'))) free.fill(1, m.index, m.index + m[0].length);

  // 言葉に分ける
  const word = new Map();
  for (const n of v.sk) if (n) { word.set(n.endsWith('素振り') ? n : n + '素振り', ['sk', n]); word.set(n, ['sk', n]); }
  for (const n of v.waza) word.set(n, ['z', n]);
  for (const [k, n, u] of v.own) word.set(n, ['own', k, u]);
  word.set('基本稽古', ['t', 'ki']); word.set('地稽古', ['t', 'ji']); word.set('素振り', ['sk', '']);
  const alt = [...word.keys()].sort((a, b) => b.length - a.length).map(esc).join('|');
  const RE = new RegExp(`(?<w>${alt})|(?<h>\\d+)時間(?:(?<half>半)|(?<hm>\\d+)分)?|(?<half0>半時間)|(?<n>\\d+)(?!\\d)(?:(?<u>分半|分|本|回)|(?!人|月|日|時|年|つ|キロ|歳|段|級|秒|点))(?<each>ずつ)?(?:(?:を|ずつ|の|、)*(?<x>\\d+)(?:セット|周))?`, 'g');
  const EACH = /^(?:を|ずつを?|×|かける)(\d+)(?:回|本|セット)/;  // 「3分を5回」
  const tok = [...s.matchAll(RE)].filter(m => !free[m.index]).map(m => {
    const g = m.groups, o = { a: m.index, b: m.index + m[0].length };
    if (g.w) return { ...o, w: word.get(g.w), name: g.w };
    const min = g.h ? g.h * 60 + (g.half ? 30 : +g.hm || 0) : g.half0 ? 30 : 0;
    if (min) return { ...o, n: min, u: '分', each: s.startsWith('ずつ', o.b) };
    const e = g.u && g.u[0] === '分' && !g.x && EACH.exec(s.slice(o.b - (g.each ? 2 : 0)));
    if (e) return { ...o, b: o.b - (g.each ? 2 : 0) + e[0].length, n: g.n * e[1], u: '分', each: false };
    return { ...o, n: +g.n * (+g.x || 1), u: g.u ? (g.u[0] === '分' ? '分' : '本') : '', each: !!g.each || s.startsWith('ずつ', o.b) };
  });

  // 日にち、「前回と同じ」、いつものメニューの名前
  for (const [re, d] of [[/(?:おととい|一昨日)(?!より)/, 2], [/(?:昨日|きのう)(?!より)/, 1]]) { const m = re.exec(s); if (m && !free[m.index] && r.day === null) { r.day = d; eat(m.index, m.index + m[0].length); } }
  for (const n of v.menus) { const i = s.indexOf(n); if (i >= 0 && !free[i] && !r.base) { r.base = { menu: n }; eat(i, i + n.length); } }
  const same = /(?:前回|この前|いつも)(?:の稽古)?(?:と(?:同じ|一緒)|どおり|通り|の(?:稽古|メニュー)?)(?:で|だけど|に)?/.exec(s);
  if (same && !free[same.index]) { r.base = r.base || { same: true, usual: same[0].startsWith('いつも') }; eat(same.index, same.index + same[0].length); }

  // 数を、すぐ前(なければすぐ後ろ)の言葉につなぐ
  const hits = [];      // { t:言葉, n, u }
  let open = [], wait = null, last = null;
  const near = (a, b) => /^(?:[をはがもでのとやに、,]|\d+人|それぞれ|各|だけ|くらい|ぐらい|ほど|約|だいたい|打ち(?!込)|間|技|合計|全部で|やって|して|した|しました|やりました)*$/.test(s.slice(a, b));
  const fits = (t, u) => t.w[0] === 't' ? u !== '本' : t.w[0] === 'own' ? !u || (t.w[2] === '分') === (u === '分') : t.w[0] === 'sk' ? u !== '分' : true;
  const add = (t, q) => { const h = { t, n: q.n, u: q.u || (t.w[0] === 't' ? '分' : '本'), q }; hits.push(h); last = h; };
  for (const [i, t] of tok.entries()) {
    if (t.w) {
      const nx = tok[i + 1], own = nx && !nx.w && /^[をはがでも]?$/.test(s.slice(t.b, nx.a)); // すぐ後ろに自分の数がある言葉には、前の数を付けない
      if (wait && !own && fits(t, wait.u) && /^(?:間|くらい|ぐらい|ほど)?の?$/.test(s.slice(wait.b, t.a))) { add(t, wait); wait = null; open = []; continue; }
      wait = null;
      if (open.length && !near(open[open.length - 1].b, t.a)) open = [];
      open.push(t); continue;
    }
    if (NOT.test(s.slice(t.b))) { open = []; continue; }                        // 「100本できなかった」
    const redo = last && /(?:いや|じゃなくて|ではなくて?|違う|間違え\S{0,3}|訂正)、?$/.test(s.slice(last.q.b, t.a)) && !open.length;
    if (redo && t.a - last.q.b < 12) { eat(last.q.b, t.a); eat(last.q.a, last.q.b); last.n = t.n; last.q = t; continue; } // 言い直し
    const z = open[open.length - 1];
    if (z && near(z.b, t.a) && fits(z, t.u)) {
      const all = t.each || /それぞれ|各$/.test(s.slice(z.b, t.a)) ? open.filter(x => fits(x, t.u)) : [z];
      all.forEach(x => add(x, t)); open = open.filter(x => !all.includes(x)); // 残りは、名前だけの中身として下で拾う
      open.forEach(x => hits.push({ t: x, n: 0, u: '' })); open = [];
    } else { open = []; wait = t.u ? t : null; }
  }
  // 数のない技: 並べて言っているとき(「切り返しと面」)か、決まった・打たれたのときだけ拾う
  const taken = new Set(hits.map(h => h.t));
  for (const t of tok) if (t.w && t.w[0] === 'z' && !taken.has(t)) {
    const next = s.slice(t.b), pre = s.slice(0, t.a);
    if (WIN.test(next) || LOSE.test(next) || (/^(?:、|。|と(?!き|い|言)|や(?!っぱ)|を(?:や|し|練習)|も(?:や|し)|$)/.test(next) && /(?:^|[、。とやをでの本分回]|した)$/.test(pre))) hits.push({ t, n: 0, u: '' });
  }
  hits.sort((a, b) => a.t.a - b.t.a);

  // 入れ先を決める
  let sec = '', kiSaid = false, kiSum = 0; const total = [];
  const put = (o, k, n) => { o[k] = (o[k] || 0) + n; };
  const secs = tok.filter(t => t.w && t.w[0] === 't');
  const jobs = [];
  for (const h of hits) {
    const [g, k] = h.t.w, end = h.q ? Math.max(h.t.b, h.q.b) : h.t.b;
    const s0 = secs.filter(t => t.a < h.t.a).pop();
    if (g === 'z' && !(h.n || h.q || !NOT.test(s.slice(h.t.b)))) continue;
    if (g === 't') { put(r, k, h.n); if (k === 'ki') kiSaid = true; }
    else if (g === 'own') { if (!h.n) continue; put(r.own, k, h.n); }
    else if (g === 'sk') { if (!h.n) continue; total.push([k, h]); }
    else {
      const tail = s.slice(end), inJi = s0 && s0.w[1] === 'ji' && /^(?:で|は|の中で|では)/.test(s.slice(s0.b));
      jobs.push({ h, k, to: LOSE.test(tail) || LOSE.test(s.slice(h.t.b)) ? 'l' : WIN.test(tail) || WIN.test(s.slice(h.t.b)) ? 'w' : '', dflt: inJi ? 'w' : 'kd', ga: s[h.t.b] === 'が' });
    }
    eat(h.t.a, h.t.b); if (h.q) eat(h.q.a, h.q.b);
    if (h.q && h.q.a > h.t.b && near(h.t.b, h.q.a)) eat(h.t.b, h.q.a);
    if (h.q) { const m = /^(?:ずつ|だけ|くらい|ぐらい|ほど)/.exec(s.slice(h.q.b)); if (m) eat(h.q.b, h.q.b + m[0].length); }
  }
  // 「面が2本、小手が1本決まった」: 後ろの「決まった」は、同じ言い方で続いている前の技にもかかる
  for (let i = jobs.length - 2; i >= 0; i--) {
    const a = jobs[i], b = jobs[i + 1], end = a.h.q ? Math.max(a.h.t.b, a.h.q.b) : a.h.t.b, mid = s.slice(end, b.h.t.a);
    if (!a.to && b.to && /^(?:と|、|や)*$/.test(mid) && a.h.n <= 10 && (a.ga === b.ga || mid === 'と')) a.to = b.to;
  }
  for (const { h, k, to, dflt } of jobs) {
    const g = to || dflt;
    if (g === 'kd' && h.u === '分') { put(r.kd, k, 0); kiSum += h.n; } else put(r[g], k, h.n);
    if (to) { const from = h.q ? Math.max(h.t.b, h.q.b) : h.t.b, m = /^[をがはもで]?(?:決まりました|決まった|決まって|決めました|決めた|決めて|取りました|取った|取って|取れました|取れた|とった|とれた|入りました|入った|きまった|きまりました|打たれました|打たれた|取られました|取られた|取られて|打たれて|決められた|もらった|入れられた|やられた)/.exec(s.slice(from)); if (m) eat(from, from + m[0].length); }
  }
  if (!kiSaid) r.ki = Math.min(300, kiSum);                                    // 「切り返し10分、面20分」は足して基本稽古の時間に
  for (const [k, h] of total) put(r.sk, k, h.n);
  // 「素振り300本、正面200本と早素振り100本」: 内訳の合計がぴったり同じなら、二重に数えない
  const all = r.sk[''] || 0, part = Object.entries(r.sk).reduce((a, [k, n]) => a + (k ? n : 0), 0);
  if (all && all === part) delete r.sk[''];
  // 使った時間の見出し(「地稽古で面を2本」の地稽古)
  for (const t of secs) if (!used[t.a] && /^(?:で(?!き)|は|では)、?$/.test(s.slice(t.b, (tok.find(x => x.a >= t.b && used[x.a]) || { a: -1 }).a))) eat(t.a, t.b);

  for (const t of tok) if (t.w && t.w[0] === 'sk' && !t.w[1] && !used[t.a] && s[t.b] === 'は' && total.length) eat(t.a, t.b + 1); // 見出しの「素振りは」

  // 残った言葉。ふりかえりらしい文は入れ、分からないものはそのまま返す
  let i = 0;
  while (i < s.length) {
    if (used[i] || /[。\n]/.test(s[i])) { i++; continue; }
    let j = i; while (j < s.length && !used[j] && !/[。\n]/.test(s[j]) && (j === i || !!free[j] === !!free[i])) j++;
    const lead = s.slice(i, j).length - tidy(s.slice(i, j)).length, body = tidy(s.slice(i, j));
    if (body) {
      const a = i + s.slice(i, j).indexOf(body), t = text.slice(at[a][0], at[a + body.length - 1][1]).trim();
      const to = /言われ|指摘|注意され|教わ|アドバイス/.test(body) ? 'said' : FREE.test(body) || /気をつけ|意識|課題|直したい|甘かった|遅かった|足りな|もっと|が大事/.test(body) ? 'memo' : /よかった|良かった|できた|うまく|抜けられ|気持ちよ|調子/.test(body) ? 'good' : 'rest';
      if (lead >= 0 && (to !== 'rest' || body.length > 1)) r[to].push((to === 'memo' ? t.replace(/^次(?:回)?は、?/, '') : t).slice(0, 200));
    }
    i = Math.max(j, i + 1);
  }
  return r;
}
