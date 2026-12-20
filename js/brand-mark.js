// brand-mark.js: 書き出す動画の右下に、小さく「MITORI」のロゴと kendovar.jp を入れる(2026-12-20 yuta、見本の案2)。
// - 送られた動画を見た人が、どのアプリで撮ったか分かり、そのまま開けるようにするため
//   (LINEなどでは動画と一緒に送った文が落ちることが多いので、動画そのものに載せる)
// - 大きさは動画の高さに合わせる(ロゴの高さ = 短い辺の7%)。半透明の白に薄い影で、明るい床でも暗い防具の上でも読める
// - ロゴの画像が読めないときは、文字の「MITORI」で代わりにする。描けなくても動画の書き出しは止めない
const LOGO_URL = new URL('../icons/logo-mitori-white.png', import.meta.url).href;
export const MARK_URL_TEXT = 'kendovar.jp';
const ALPHA = 0.85;

let logoPromise = null;
let logo = null;

// 先に読み込んでおく(書き出しの最初のコマに間に合うように)。何度呼んでも1回だけ読む
export function preloadBrandMark() {
  if (!logoPromise) {
    logoPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { logo = img; resolve(img); };
      img.onerror = () => resolve(null);
      img.src = LOGO_URL;
    });
  }
  return logoPromise;
}

// 右下の置き場所と大きさ(純粋な計算。テストしやすいよう分けてある)
export function markLayout(width, height, logoW = 334, logoH = 120) {
  const base = Math.min(width, height);
  const margin = Math.max(6, Math.round(base * 0.03));
  const lh = Math.max(12, Math.round(base * 0.07));
  const lw = Math.round((logoW / logoH) * lh);
  const fs = Math.max(10, Math.round(base * 0.036));
  const right = width - margin;
  const textY = height - margin; // 文字の下端
  const logoY = textY - fs - Math.round(fs * 0.35) - lh;
  return { margin, lh, lw, fs, right, textY, logoX: right - lw, logoY };
}

// ctx の右下に印を描く。毎コマ、映像を描いたあとに呼ぶ
export function drawBrandMark(ctx, width, height) {
  try {
    const L = markLayout(width, height, logo ? logo.naturalWidth : 334, logo ? logo.naturalHeight : 120);
    ctx.save();
    ctx.globalAlpha = ALPHA;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = Math.max(2, Math.round(L.fs * 0.25));
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    if (logo) {
      ctx.drawImage(logo, L.logoX, L.logoY, L.lw, L.lh);
    } else {
      ctx.font = `900 ${L.lh}px Murecho, sans-serif`;
      ctx.fillText('MITORI', L.right, L.logoY + L.lh * 0.85);
    }
    ctx.font = `800 ${L.fs}px Murecho, sans-serif`;
    ctx.fillText(MARK_URL_TEXT, L.right, L.textY - Math.round(L.fs * 0.15));
    ctx.restore();
  } catch (err) { /* 印が描けなくても、動画はそのまま書き出す */ }
}
