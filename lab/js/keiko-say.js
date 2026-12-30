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
  [/(?:はや|速|早|ハヤ)素振り|跳躍早?素振り|跳躍(?=[をはが]?\d)|(?:早|速)ぶり/g, '早素振り'],
  [/(?:きり|霧|桐|切)(?:かえし|返し|がえし|帰し)|切りかえし/g, '切り返し'],
  [/(?:うちこみ|打込み?|内込み|打ちこみ|撃ち込み)/g, '打ち込み'],
  [/(?:おいこみ|追込み?|追いこみ|老い込み)/g, '追い込み'],
  [/(?:籠手|コテ|こて(?!ん)|甲手)/g, '小手'],
  [/メン(?!ト|バ|タ|ズ)|めん(?!ど|く|ば|ぼ)|麺/g, '面'],
  [/(?:免疫|面液|面益|綿|麺類|面々(?=\d))(?=(?:を|は|が|も|、|打ち)*\d+本)/g, '面'],
  [/免(?=(?:を|は|が|も|、|打ち)*\d)/g, '面'],
  [/ギャク|ぎゃく/g, '逆'],
  [/(小手|返し|抜き|引き|払い|すり上げ|逆|面|の)(?:ドウ|どう|銅|堂|道(?!場|具)|同(?!じ))(?!し|や|も|い|な)/g, '$1胴'],
  [/(?:ドウ|どう|銅|堂|道|同)(?=(?:を|は|が|も|、|打ち)*\d+(?:本|回))/g, '胴'],
  [/(?:ツキ|つき|月|付き|着き)(?=(?:を|は|が|も|、)*\d+本)/g, '突き'],
  [/(?:出端|出鼻|出花|出はな|ではな|でばな|デバナ)(?:の)?(?=面|小手)/g, '出ばな'],
  [/(?:ひき|弾き|引)(?=面|小手|胴)/g, '引き'],
  [/(?:かえし|帰し|返)(?=胴|逆胴|面|小手)/g, '返し'],
  [/(?:ぬき|貫き|抜)(?=胴|面|小手)/g, '抜き'],
  [/(?:はらい|祓い|払)(?=面|小手|胴)/g, '払い'],
  [/(?:すりあげ|摺り上げ|擦り上げ|摺上げ|刷り上げ|すり揚げ)/g, 'すり上げ'],
  [/担ぎ(?=面|小手)/g, 'かつぎ'],
  [/左右の?面/g, '左右面'],
  [/(?:一|1|いっ)(?:挙動|拳動|挙動作)|いっきょどう|イッキョドウ/g, '一挙動'], [/(?:二|2|に)(?:挙動|拳動)/g, '二挙動'], [/(?:三|3|さん)(?:挙動|拳動)/g, '三挙動'],
  [/([一二三]挙動)(?:の?(?:正面|面)(?:打ち)?)(?:の?素振り)?/g, '$1'], [/ななめ|ナナメ|(?<=\D)斜(?!め)/g, '斜め'],
  // 同じ素振りの、別の呼び方
  [/(?:開|ひら)き足(?:での?|の)?(?:左右)?(?:面|正面)?(?:打ち)?(?=の?素振り|[をはが]?\d)|左右転回(?=の?素振り|[をはが]?\d)/g, '開き足'], [/開き足(?=[をはが]?\d+本)/g, '開き足素振り'],
  [/(?:前進後退|前後)の?(左右面)(?:打ち)?/g, '$1'], [/前進後退の?(?:正面|面)?(?:打ち)?(?=[をはが]?\d)/g, '正面素振り'],
  [/跳躍の?(?:正面|面)(?:打ち)?(?:の?素振り)?/g, '早素振り'], [/(?:大きい|大きな|大)(?:素振り|振り)/g, '上下素振り'],
  [/(?:左|右)?(?:片手|片腕|(?<=左|右)手)(?:での?|の)?(?:左|右)?(?:正面|面)?(?:打ち)?の?素振り/g, '片手素振り'],
  [/(左右胴|左右面|小手面胴|小手面|小手|胴|突き|逆胴)(?:打ち)の?素振り/g, '$1素振り'], [/足の?(?:入れ?替え?|いれかえ|踏み?替え)(?:での?|の)?(?:素振り)?/g, '足入れ替え素振り'],
  [/空間(?:打ち|だとつ|打突)(?:の?素振り)?/g, '空間打突'], [/(?:膝|ひざ|ヒザ)(?:抜き|ぬき|ヌキ)/g, '膝抜き'], [/(?:すり|擦り|スリ)(?:かぶり|被り|カブリ)/g, 'すりかぶり'],
  [/(?:両手|諸手|木刀|竹刀|素振り用?(?:竹刀|木刀)|重い(?:竹刀|木刀))の?素振り/g, '素振り'],
  [/一拍子(?:の?(?:正面|面)(?:打ち)?)?(?=の?素振り|[をはが]?\d)/g, '一挙動'], [/(?:前進後退|前後|前後移動)の?(?:正面|面)?(?:打ち)?の?素振り/g, '正面素振り'], [/(?:正面|面)(?:打ち)の?素振り/g, '正面素振り'], [/(^|[^手正右]|本|分)面の?素振り/g, '$1正面素振り'],
  [/(上下|斜め|左右面|正面)振り/g, '$1素振り'], [/(?:切り返し|左右)の?素振り/g, '左右面素振り'], [/(?:スクワット|四股|しこ踏み?)の?素振り/g, '股割り素振り'], [/(?:また|股|マタ)(?:わり|割り?|ワリ)(?=の?素振り|\d|[をはが]\d)/g, '股割り'], [/そんきょ|ソンキョ/g, '蹲踞'],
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
// ---- 音の近さ。上の表にない聞き間違いも、読みにして稽古の言葉と比べる ----
// 漢字の読み(剣道の言葉と音が近く、音声入力に出やすいもの)。ない漢字は「分からない2音」として扱う
const YOMI = Object.fromEntries((
  '面めん 免めん 綿めん,わた 麺めん 棉めん 名めい,な 目め,もく 芽め 女め,おんな 明めい 命めい 迷めい 疫えき 駅えき 液えき 益えき 役やく 円えん 縁えん 園えん 遠えん 小こ,しょう 子こ,し 古こ 湖こ 個こ 五ご 後ご,あと 語ご 御ご 固こ 故こ 誤ご 護ご 手て,しゅ 停てい 定てい,さだ 低てい 庭てい,にわ 程てい 底てい,そこ 邸てい 体てい,たい,からだ 帝てい 籠かご,こ 鏝こて ' +
  '胴どう 道どう,みち 同どう,おな 堂どう 銅どう 動どう 働どう 童どう 導どう 洞どう 度ど,たび 土ど,つち 努ど 突つ,とつ 月つき,がつ 付つ,ふ 着つ,き,ちゃく 次つぎ,じ 築つき,ちく 津つ 継つ 切き,せつ 霧きり 桐きり 斬き 着き 返かえ,へん 帰かえ,き 替かえ 変か,へん 換かえ 代か,だい 蛙かえる 楓かえで 顔かお,がん 香かお 打う,だ 内うち,ない 家うち,いえ,か 討う 撃う 込こ 混こ,こん 米こめ,べい 追お,つい 老お 甥おい 良よ,りょう 掛か,がか 係かか,がかり,けい 懸か 架か 書か 稽けい,げい 経けい 形けい,かた 系けい 計けい,はか 慶けい 軽けい,かる 敬けい 芸げい 鯨げい 迎げい 警けい 携けい 傾けい 契けい 景けい 京けい,きょう 径けい ' +
  '逆ぎゃく 客きゃく,ぎゃく 虐ぎゃく 脚きゃく,あし 役やく 左さ,ひだり 差さ 作さ,さく 茶ちゃ,さ 右ゆう,みぎ 有ゆう 友ゆう,とも 夕ゆう 優ゆう 遊ゆう,あそ 勇ゆう 郵ゆう 雄ゆう,お 正しょう,せい 勝しょう,かつ 商しょう 小しょう,こ 賞しょう 照しょう 将しょう 少しょう,すこ 生せい,しょう 上じょう,うえ,あ 状じょう 場じょう,ば 城じょう,しろ 常じょう 情じょう 下げ,した,か 毛げ,け 外げ,がい,そと 素す,そ 巣す 酢す 数すう,かず 州す,しゅう 振ふ,ぶ,しん 降ふ,ぶ 鰤ぶり 早はや,そう 速はや,そく 林はやし 片かた,へん 方かた,ほう 型かた 肩かた 堅かた 固かた,こ 引ひ,いん 弾ひ,だん 匹ひき 抜ぬ,ばつ 貫ぬ,かん 脱ぬ,だつ 払はら,ふつ 原はら,げん 腹はら,ふく 祓はら 巻ま,かん 牧まき 薪まき 撒ま 上あ,じょう,うえ 揚あ 挙あ 落お,らく 音おと,おん 男おとこ 担かつ,たん 勝かつ 活かつ 桂かつ 出で,しゅつ 花はな,ばな,か 鼻はな,ばな,び 端はな,ばな,はし 華はな 話はなし,わ 場ば,じょう 薔ば 刷す 擦す 摺す 掏す 磨す 基き 期き 木き,ぼく 機き 気き 記き 貴き 希き 季き 規き 黄き 奇き 本ほん,もと 品しな,ひん 奔ほん 翻ほん 盆ぼん 地じ,ち 自じ 時じ,とき 事じ,こと 字じ 持じ,も 児じ 次じ 寺じ,てら 辞じ 磁じ 治じ 示じ 諸もろ,しょ 両りょう,もろ 見み,けん 実み,じつ 身み,しん 味み,あじ 市し,いち 師し 氏し 死し 私し,わたし 四し,よん 志し 詩し 誌し 紙し,かみ 仕し 試し 視し 司し 押お 欲ほ 星ほし,せい 干ほ 保ほ 高たか,こう 工こう 公こう 校こう 候こう 項こう 行い,こう 開かい 会かい,あ 回かい 海かい,うみ 階かい 貝かい 飼か 買か 勝か 足あし,そく 芦あし 捌さば 裁さば 台だい 大だい,おお 三さん 参さん 産さん 山やま,さん 一いち,いっ 二に,ふた 挙きょ,こ 拳けん,こぶし 去きょ 拠きょ 居きょ,い 許きょ 橋きょう,はし 像ぞう 象ぞう 造ぞう 蔵ぞう 十じゅう 色いろ,しき 空くう,そら,から 心しん,こころ 新しん,あたら 真しん,ま 前まえ,ぜん 先せん,さき 全ぜん 部ぶ 分ぶん 風ふう,かぜ 夫ふう,おっと 理り 利り 里り,さと 離り 裏うら,り 売う 飯めし,はん 飲の 野の 乗の 敏びん 便びん 千せん 線せん 戦せん 選せん 点てん 天てん 店てん,みせ 展てん 転てん 向む 元もと,げん 門もん 問もん 文ぶん,もん 紋もん 番ばん 板いた,ばん 晩ばん 反はん 半はん 藩はん'
).split(' ').map(x => [x[0], x.slice(1).split(',')]));
const kata = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
// 稽古の言葉の読み
const PART = Object.entries({ 切り返し: 'きりかえし', 打ち込み: 'うちこみ', 追い込み: 'おいこみ', 掛かり稽古: 'かかりげいこ', 基本稽古: 'きほん', 地稽古: 'じげいこ', 素振り: 'すぶり', 左右面: 'さゆうめん', 正面: 'しょうめん', 上下: 'じょうげ', 上段から: 'じょうだんから', 諸手: 'もろて', 片手: 'かたて', 小手: 'こて', 面: 'めん', 胴: 'どう', 突き: 'つき', 逆: 'ぎゃく', 返し: 'かえし', 抜き: 'ぬき', 引き: 'ひき', 払い: 'はらい', 巻き上げ: 'まきあげ', 巻き落とし: 'まきおとし', 出ばな: 'でばな', すり上げ: 'すりあげ', 打ち落とし: 'うちおとし', 切り落とし: 'きりおとし', 見せて: 'みせて', 一挙動: 'いっきょどう', 二挙動: 'にきょどう', 三挙動: 'さんきょどう', 斜め: 'ななめ', 股割り: 'またわり', 蹲踞: 'そんきょ', 中腰: 'ちゅうごし', 踏み込み: 'ふみこみ', 早: 'はや', 開き足: 'ひらきあし', 足入れ替え: 'あしいれかえ', 空間打突: 'くうかんだとつ', 膝抜き: 'ひざぬき' }).sort((a, b) => b[0].length - a[0].length);
function sound(w) { let o = ''; for (let i = 0; i < w.length;) { const p = PART.find(([k]) => w.startsWith(k, i)); if (p) { o += p[1]; i += p[0].length; } else { const c = kata(w[i++]); o += /[ぁ-んー]/.test(c) ? c : (YOMI[c] || ['＊＊'])[0]; } } return o; }
// 読みの候補(多くて32通り)
function sounds(t) { let out = ['']; for (const ch of t) { const c = kata(ch), y = /[ぁ-んー]/.test(c) ? [c] : /[a-zA-Z\d]/.test(c) ? ['＊'] : YOMI[c] || ['＊＊']; out = out.flatMap(o => y.map(v => o + v)).slice(0, 32); } return out; }
const ROW = {}; ['かがきぎくぐけげこご', 'さざしじすずせぜそぞ', 'ただちぢつづてでとど', 'なにぬねの', 'はばぱひびぴふぶぷへべぺほぼぽ', 'まみむめも', 'やゆよゃゅょ', 'らりるれろ', 'わをん', 'あいうえおぁぃぅぇぉー'].forEach((r, i) => [...r].forEach(c => { ROW[c] = i; }));
const plain = c => c.normalize('NFD')[0], VOW = {}; ['あかさたなはまやらわゃぁ', 'いきしちにひみりぃ', 'うくすつぬふむゆるゅぅっ', 'えけせてねへめれぇ', 'おこそとのほもよろをょぉ'].forEach((r, i) => [...r].forEach(c => { VOW[c] = i; }));
const sub = (a, b) => a === b ? 0 : a === '＊' ? .75 : plain(a) === plain(b) ? .25 : 'んむぬ'.includes(a) && 'んむぬ'.includes(b) ? .4 : VOW[plain(a)] !== undefined && VOW[plain(a)] === VOW[plain(b)] ? .6 : ROW[a] === ROW[b] ? .8 : 1;
const skip = c => 'ーうっ'.includes(c) ? .35 : c === 'ん' ? .6 : .7;
function far(a, b) { // a: 聞こえた音 b: 稽古の言葉。0 なら同じ
  let p = [0]; for (const c of b) p.push(p[p.length - 1] + ('ーうっん'.includes(c) ? .5 : 1));
  for (const x of a) { const q = [p[0] + skip(x)]; for (let j = 1; j <= b.length; j++) q.push(Math.min(p[j] + skip(x), q[j - 1] + ('ーうっん'.includes(b[j - 1]) ? .5 : 1), p[j - 1] + sub(x, b[j - 1]))); p = q; }
  return p[b.length];
}
// 数のすぐ前の言葉 run に、音がいちばん近い稽古の言葉を探す。vocab: [[名前, 読み, 中身]]
function closest(run, vocab) {
  const best = new Map();
  for (let i = Math.max(0, run.length - 10); i < run.length; i++) {
    const edge = i === 0 || /[をとやではがもの、本回分]/.test(run[i - 1]) ? 0 : .5;
    for (const y of sounds(run.slice(i))) for (const [name, read, w] of vocab) {
      if (Math.abs(y.length - read.length) > 4) continue;
      const cost = (far(y, read) + edge) / read.length, o = best.get(w.join());
      if (!o || cost < o.cost) best.set(w.join(), { cost, i, w, name, len: read.length });
    }
  }
  return [...best.values()].sort((a, b) => a.cost - b.cost || b.len - a.len);
}
// 迷わず読んでよい近さか。短い言葉ほど厳しく。次の候補と差がなければ、本人に聞く
const sure = (x, y) => x && x.cost <= (x.len <= 2 ? .15 : x.len <= 4 ? .22 : .3) && !(y && y.cost - x.cost < .06 && x.cost > .05);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LOSE = /^[をがはにも]?(?:\d+[本回])?(?:を|が)?(?:打たれ|取られ|決められ|もらっ|入れられ|やられ)/;
const WIN = /^[をがはもで]?(?:\d+[本回])?(?:を|が|も)?(?:決ま(?!ら)|決め(?!ら)|取っ|取れ(?!な)|とれ(?!な)|とっ|入っ|きま(?!ら))/;
const NOT = /^(?:は|も|しか|を)?(?:でき|やら|打て|打た|して|し)(?:な|ず|い?ま?せん)/;
const FREE = /(?:次は|次回|次の稽古|今度は|明日は|来週は|目標は)/;
// 話のつなぎ。稽古の名前の前に付いても、名前には入れない
const JOIN = '(?:稽古|練習|食事?|休憩|体操|試合|仕事)の?(?:後|あと|前)(?:に|の|で)?|(?:その|この)(?:あと|後|次|まま|ほか|他)(?:に|は)?|それ(?:から|と|が終わって)|(?:終わって|終わった(?:あと|後)|やった(?:あと|後))(?:から)?|そして|そこから|そんで|んで|あとは?|後は|後に|次に|つぎに|続いて|続けて|引き続き|最後[にはの]?|最初[にはの]?|(?:はじ|初|始)め[にはの]?|仕上げ[にの]?|前半[にはの]?|後半[にはの]?|まずは?|さらに|更に|加えて|プラス|また|途中で|途中から';
/** 頭のつなぎ言葉を落とす。「その後素振り」→「素振り」 */
export const unjoin = t => t.replace(new RegExp(`^(?:${JOIN}|えーと|えっと|えー|あのー?|今日は?|本日は?|(?:後|次|前|朝|昼|夕方|夜|先|家|外)の?(?=素振り|基本|地稽古|稽古|練習)|[、。\\s])+`), '');
/** 素振りでも技でもない、体づくりなどの名前。音の近い技に直さない */
export const OTHER = /体操|ストレッチ|柔軟|ランニング|ジョギング|走り|ダッシュ|筋トレ|トレーニング|腕立て|腹筋|背筋|懸垂|スクワット|ランジ|体幹|縄跳び|足さばき|足捌き|足裁き|すり足|踏み込み|足踏み|黙想|素読み|反省会/;
const FILL = new RegExp(`^(?:えーと|えっと|えー|あのー?|${JOIN}|` + /そのー?|まあ|今日は?|本日は?|全部で|約|だいたい|(?:道場|家|部屋|庭|公園|外|竹刀|木刀|朝|昼|夜|夕方)[でにの]|一人で|稽古で?|練習|やって|やった|やりました|やり|しました|した|して|打ちました|打った|打って|打ち|振りました|振った|振って|でした|です|ました|だけ|くらい|ぐらい|ほど|程度|間|技|内訳は?|うち|を|は|が|も|と|や|で|の|に|、|。|,|\.|！|!|\s/.source + ')+');
const tidy = s => { let p; do { p = s; s = s.replace(FILL, ''); } while (p !== s); return s.replace(/[、。,.\s]+$/, ''); };

/** v: { sk:[素振りの種類], waza:[技と基本稽古の中身], own:[[k,名前,'分'|'回']], menus:[名前] } */
export function readSay(text, v) {
  const { s, at } = normalize(String(text)), used = new Uint8Array(s.length);
  const r = { ki: 0, ji: 0, sk: {}, kd: {}, w: {}, l: {}, own: {}, day: null, base: null, memo: [], good: [], said: [], rest: [], ask: [], heard: [], at: {}, min: {} };
  const eat = (a, b) => used.fill(1, a, b);
  // 「次は…」から文の終わりまでは、これからの話。数えない
  const free = new Uint8Array(s.length);
  for (const m of s.matchAll(new RegExp(FREE.source + '[^。\\n]*', 'g'))) {
    // 「次は素振りを15分しました」は、これからの話ではなく、稽古の続き
    if (/^次は/.test(m[0]) && /\d(?:分|本|回)/.test(m[0]) && !/たい|よう|つもり|予定|目標|もっと|します|する|気をつけ|意識/.test(m[0])) { eat(m.index, m.index + 2); continue; }
    free.fill(1, m.index, m.index + m[0].length);
  }

  // 言葉に分ける
  const word = new Map();
  // 「踏み込み」「中腰」などは、素振りと言ったときだけ素振りにする
  for (const n of v.sk) if (n) { const w = ['sk', n]; if (n.endsWith('素振り')) word.set(n, w); else { word.set(n + '素振り', w); word.set(n + 'の素振り', w); if (!/^(?:踏み込み|中腰|蹲踞|斜め|股割り|胴|逆胴|突き|小手|小手面|小手面胴|開き足|足入れ替え|膝抜き)$/.test(n)) word.set(n, w); } }
  for (const n of v.waza) word.set(n, ['z', n]);
  for (const [k, n, u] of v.own) word.set(n, ['own', k, u]);
  word.set('基本稽古', ['t', 'ki']); word.set('地稽古', ['t', 'ji']); word.set('素振り', ['sk', '']);
  const alt = [...word.keys()].sort((a, b) => b.length - a.length).map(esc).join('|');
  const RE = new RegExp(`(?<w>${alt})|(?<h>\\d+)時間(?:(?<half>半)|(?<hm>\\d+)分)?|(?<half0>半時間)|(?<n>\\d+)(?!\\d)(?:(?<u>分半|分|本|回)|(?!人|月|日|時|年|つ|キロ|歳|段|級|秒|点))(?<each>ずつ)?(?:(?:を|ずつ|の|、)*(?<x>\\d+)(?:セット|周))?`, 'g');
  const EACH = /^(?:を|ずつを?|×|かける)(\d+)(?:回|本|セット)/;  // 「3分を5回」
  let tok = [...s.matchAll(RE)].filter(m => !free[m.index]).map(m => {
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

  const near = (a, b) => /^(?:[をはがもでのとやに、,]|\d+人|それぞれ|各|だけ|くらい|ぐらい|ほど|約|だいたい|打ち(?!込)|間|技|合計|全部で|やって|して|した|しました|やりました)*$/.test(s.slice(a, b));
  const fits = (t, u) => t.w[0] === 't' ? u !== '本' : t.w[0] === 'own' ? !u || (t.w[2] === '分') === (u === '分') : true; // 素振りの「分」は、本数とは別に時間として返す

  // 数の前にあるのに読めていない言葉を、音の近さで探す。近ければ読み、迷うものは候補として返す
  const vocab = [...word].filter(([n]) => !/^(?:胴|逆胴|突き)の?素振り$/.test(n)).flatMap(([n, w]) => { const y = sound(n); return y.includes('＊') ? [] : [[n, y, w], ...(w[0] === 'z' && !/[みこし]$/.test(y) ? [[n, y + 'うち', w]] : [])]; });
  const maybe = new Map();
  tok = tok.flatMap((q, i) => {
    if (q.w || !q.u) return [q];
    const p = tok[i - 1], words = vocab.filter(([, , w]) => fits({ w }, q.u));
    if (p && p.w && near(p.b, q.a)) {
      // 「固定面30本」: 読めた「面」のすぐ前に、くっついた言葉があれば、合わせて1つの技ではないかを見る(小手面)
      const from = i > 1 ? tok[i - 2].b : 0, pre = (/[^をとやではがもの、。\n\s]{1,4}$/.exec(s.slice(from, p.a)) || [''])[0]; if (!pre || /(?:後|あと|前)の?$/.test(pre) || !unjoin(s.slice(from, p.b).replace(/^.*[、。\n](?=.)/s, '')).includes(pre + s.slice(p.a, p.b))) return [q];
      const c = closest(pre + s.slice(p.a, p.b), words.filter(v => v[0] !== p.name)).filter(x => x.i < pre.length && x.cost <= .3), [x, y] = c;
      if (!x) return [q];
      if (!sure(x, y)) { maybe.set(q, [...c.slice(0, 2).map(z => z.w), p.w]); return [{ over: p, off: true }, q]; }
      const a = p.a - pre.length + x.i; r.heard.push([text.slice(at[a][0], at[p.b - 1][1]), x.name]);
      return [{ a, b: p.b, w: x.w, name: x.name, over: p }, q];
    }
    let a = p ? (p.w ? p.a : p.b) : 0; a += Math.max(0, ...['、', '。', '\n', ','].map(c => s.slice(a, q.a).lastIndexOf(c) + 1));
    let run = s.slice(a, q.a).replace(/(?:を|は|が|も|で|に|、|だけ|それぞれ|約)+$/, '');
    a += run.length - unjoin(run).length; run = unjoin(run);
    if (!run || run.length > 24 || used[a] || (OTHER.test(run) && !/足/.test(run))) return [q];
    const c = closest(run, words.filter(([, , w]) => !(w[1] === '突き' && /月/.test(run)))), [x, y] = c;
    if (sure(x, y)) {
      const o = { a: a + x.i, b: a + run.length, w: x.w, name: x.name, over: p && p.w && p.b > a + x.i ? p : null };
      r.heard.push([text.slice(at[o.a][0], at[o.b - 1][1]), x.name]); return [o, q];
    }
    const near2 = c.filter(z => z.cost <= (z.len <= 2 ? .36 : .46) && (q.u === '本' || z.w[0] !== 'z')).slice(0, 3); if (near2.length) maybe.set(q, near2.map(z => z.w));
    return [q];
  });
  { const gone = new Set(tok.map(t => t.over).filter(Boolean)); tok = tok.filter(t => !gone.has(t) && !t.off); }

  // 一覧にない「〇〇素振り」は、勝手に種類にしない。「もしかして」で本人に聞く(八の字素振り 50本)
  for (const [i, t] of tok.entries()) if (t.w && t.name === '素振り') {
    const from = i ? tok[i - 1].b : 0, seg = s.slice(from, t.a), m = /(?:^|[、。\n本分回とはがを])([^、。\n\sとはがを\d]{1,10}?)の?$/.exec(seg), n = m && unjoin(m[1] + '素振り').slice(0, -3);
    if (n && n.length <= 8 && tidy(n) === n && !/(?:後|あと|前|仕上げ|半|休憩|体操|いつも|普通|今日|して|った|した|から|けど|ので|稽古|道場|自分|一人|家|朝|昼|夜|夕方|夕食|本日|軽く|少し|ずっと|ゆっくり|しっかり|久しぶり|公園|庭|部屋|竹刀|木刀|[でにもへ])$/.test(n) && !/^(?:道場|家|朝|昼|夜|今|昨|明|毎|合計|全部|計)/.test(n)) { t.a = from + seg.lastIndexOf(n); t.unk = n; }
  }

  // 数を、すぐ前(なければすぐ後ろ)の言葉につなぐ
  const hits = [];      // { t:言葉, n, u }
  let open = [], wait = null, last = null;
  const add = (t, q) => { const h = { t, n: q.n, u: q.u || (t.w[0] === 't' ? '分' : '本'), q }; hits.push(h); last = h; };
  for (const [i, t] of tok.entries()) {
    if (t.w) {
      const nx = tok[i + 1], own = nx && !nx.w && /^[^、。\n]{0,8}$/.test(s.slice(t.b, nx.a)); // すぐ後ろに自分の数がある言葉には、前の数を付けない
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
    } else { // すぐ前に読めていない言葉があれば、数はその言葉のもの。次の稽古には付けない
      const p = tok[i - 1], name = tidy(s.slice(p ? p.b : 0, t.a).replace(/^.*[、。\n](?=.)/s, '')).replace(/^(?:朝|昼|夜|夕方)/, '');
      open = []; wait = t.u && !name ? t : null; }
  }
  // 数のない技: 並べて言っているとき(「切り返しと面」)か、決まった・打たれたのときだけ拾う
  const taken = new Set(hits.map(h => h.t));
  for (const t of tok) if (t.w && t.w[0] === 'z' && !taken.has(t)) {
    const next = s.slice(t.b), pre = s.slice(0, t.a);
    if (WIN.test(next) || LOSE.test(next) || (/^(?:、|。|と(?!き|い|言)|や(?!っぱ)|を(?:や|し|練習)|も(?:や|し)|$)/.test(next) && /(?:^|[、。とやをでの本分回]|した)$/.test(pre))) hits.push({ t, n: 0, u: '' });
  }
  hits.sort((a, b) => a.t.a - b.t.a);
  // 「左右面10本、面打ち5本」: 素振りと言っていなくて、基本稽古の技と並んでいれば、基本稽古に入れる(素振りの本数に混ぜない)
  if (!/素振り/.test(s.replace(/素振り[をはがも]?\d+分/g, '')) && hits.some(h => h.t.w[0] === 'z' || h.t.w[1] === 'ki')) for (const h of hits) if (h.t.w[0] === 'sk' && /^(?:左右面|正面)$/.test(h.t.w[1])) h.t.w = ['z', h.t.w[1]];

  // 入れ先を決める
  let sec = '', kiSaid = false, kiSum = 0; const total = [];
  const put = (o, k, n) => { o[k] = (o[k] || 0) + n; };
  const secs = tok.filter(t => t.w && t.w[0] === 't');
  const jobs = [];
  const seen = (key, h) => { const p = at[Math.min(h.t.a, h.q ? h.q.a : h.t.a)][0]; r.at[key] = Math.min(r.at[key] ?? p, p); }; // 話した順に並べるための位置
  for (const h of hits) {
    const [g, k] = h.t.w, end = h.q ? Math.max(h.t.b, h.q.b) : h.t.b;
    const s0 = secs.filter(t => t.a < h.t.a).pop();
    if (g === 'z' && !(h.n || h.q || !NOT.test(s.slice(h.t.b)))) continue;
    if (g === 't') { seen(k, h); put(r, k, h.n); if (k === 'ki') kiSaid = true; }
    else if (g === 'own') { if (!h.n) continue; seen(k, h); put(r.own, k, h.n); }
    else if (g === 'sk') { if (!h.n) continue;
      if (h.t.unk) { const n = h.t.unk, t = text.slice(at[h.t.a][0], at[Math.max(h.t.b, h.q.b) - 1][1]); r.at['?' + t] = at[h.t.a][0];
        r.ask.push({ t, n: h.n, u: h.u, c: [['sk', '']] });
      } else if (h.u === '分') { const n = !k ? '素振り' : k.endsWith('素振り') ? k : k + '素振り'; seen('min:' + n, h); put(r.min, n, h.n); } else { seen('sk:' + k, h); total.push([k, h]); } }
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
    const g = to || dflt; seen(g + ':' + k, h); if (g === 'kd' && h.u === '分' && !kiSaid) seen('ki', h);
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
    let j = i; while (j < s.length && !used[j] && !/[。\n]/.test(s[j]) && !(j > i && s[j] === '、' && /\d[分本回]$/.test(s.slice(i, j))) && (j === i || !!free[j] === !!free[i])) j++;
    const lead = s.slice(i, j).length - tidy(s.slice(i, j)).length, body = tidy(s.slice(i, j));
    if (body) {
      const a = i + s.slice(i, j).indexOf(body), t = text.slice(at[a][0], at[a + body.length - 1][1]).trim();
      const to = /言われ|指摘|注意され|教わ|アドバイス/.test(body) ? 'said' : FREE.test(body) || /気をつけ|意識|課題|直したい|甘かった|遅かった|足りな|もっと|が大事/.test(body) ? 'memo' : /よかった|良かった|できた|うまく|抜けられ|気持ちよ|調子/.test(body) ? 'good' : 'rest';
      if (lead >= 0 && (to !== 'rest' || body.length > 1)) {
        r.at['?' + t] = at[a][0];
        const q = to === 'rest' && [...maybe.keys()].find(q => q.a >= i && q.a < j && !used[q.a]);
        if (q) { r.ask.push({ t, n: q.n, u: q.u, c: maybe.get(q) }); i = Math.max(j, i + 1); continue; }
        r[to].push((to === 'memo' ? t.replace(/^次(?:回)?は、?/, '') : t).slice(0, 200));
      }
    }
    i = Math.max(j, i + 1);
  }
  return r;
}
