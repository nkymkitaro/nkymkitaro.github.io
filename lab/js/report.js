// report.js: うまく動かないときに、状況を文字で送る(2026-12-27)。lab/speedometer.html 用
// 押した物・画面の言葉の移り変わり・エラーを、直近80件だけ端末に残す(前に開いたときの分も1回ぶん。固まって開き直したあとでも送れるように)。
// 送るのは、本人が「状況を送る」を押し、端末のシェア画面で相手を選んだときだけ。映像・本数の記録は入れない。自動では何も送らない
const KEY = 'mitori.kensoku.trace', MAX = 80;
let rows = [], before = null, state = () => ({}), say = () => {}; const t0 = Date.now();
try { before = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { before = null; }

export function note(what) {
  const at = ((Date.now() - t0) / 1000).toFixed(1), last = rows[rows.length - 1], w = String(what).slice(0, 120);
  if (last && last[1].replace(/\d+/g, '#') === w.replace(/\d+/g, '#')) { last[1] = w; last[2] = at; } else { rows.push([at, w]); if (rows.length > MAX) rows.splice(10, 1); } // 「読み込んでいます 48%」のような続きは1行にまとめる。始めの10行は残す
  try { localStorage.setItem(KEY, JSON.stringify({ at: t0, rows })); } catch (e) { /* 残せない端末 */ }
}
const lines = (r) => r.map(([a, w, b]) => `${a}${b ? `〜${b}` : ''}秒 ${w}`).join('\n');
function text() {
  const S = state(), c = navigator.connection || {};
  return ['ケンソク！の状況(映像と記録は入っていません)', new Date().toLocaleString(), `端末 ${navigator.userAgent}`, `画面 ${innerWidth}×${innerHeight}・CPU ${navigator.hardwareConcurrency || '?'}・メモリ ${navigator.deviceMemory || '?'}GB・回線 ${c.effectiveType || '?'}${navigator.onLine ? '' : '(つながっていない)'}`,
    ...Object.entries(S).map(([k, x]) => `${k} ${x}`), '— 今回 —', lines(rows), ...(before && before.rows && before.rows.length ? [`— 前に開いたとき(${new Date(before.at).toLocaleString()}) —`, lines(before.rows.slice(-30))] : [])].join('\n');
}
async function send() {
  const t = text();
  if (navigator.share) { try { await navigator.share({ text: t }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(t); say('コピーしました。LINEなどに貼ってください'); return; } catch (e) { /* 下へ */ }
  try { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); const ok = document.execCommand('copy'); a.remove(); say(ok ? 'コピーしました。LINEなどに貼ってください' : '送れませんでした。画面の写真を送ってください'); } catch (e) { say('送れませんでした。画面の写真を送ってください'); }
}
// words: 言葉の移り変わりを見る場所 / getState: 送るときに足す、いまの状態 { 名前: 値 } / toast: 一言を出す
export function startReport({ words, getState, toast }) {
  state = getState; say = toast;
  for (const el of words) new MutationObserver(() => { const w = el.textContent.trim(); if (w) note(`「${w}」`); }).observe(el, { childList: true, characterData: true, subtree: true });
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button, a, summary'); if (!b) return; if (b.matches('[data-report]')) { send(); return; } note(`押した: ${b.getAttribute('aria-label') || b.textContent.trim().slice(0, 20) || b.id}`); }, true);
  document.addEventListener('visibilitychange', () => note(document.hidden ? '画面を離れた' : '画面に戻った'));
  addEventListener('error', (e) => note(`エラー: ${e.message} ${(e.filename || '').split('/').pop()}:${e.lineno || ''}`));
  addEventListener('unhandledrejection', (e) => note(`エラー: ${(e.reason && e.reason.message) || e.reason}`));
}
