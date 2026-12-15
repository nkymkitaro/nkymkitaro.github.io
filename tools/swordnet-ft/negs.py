# 手が鼻の高さより上なのに、竹刀がほぼ水平(30度未満)と答えたコマ = ありえない答え。剣先は「自信なし」を学ばせる
import json, math, sys, subprocess, bisect, numpy as np
from PIL import Image
# 使い方: python3 negs.py 名前 手首.json 動画.mp4   (手首.json: 1コマごと [秒, 手首の高さ, 鼻の高さ](画面の高さを1))
n, hands, vid = sys.argv[1], sys.argv[2], sys.argv[3]; R = json.load(open(f'rows-{n}.json')); Hd = json.load(open(hands)); ht = [h[0] for h in Hd]
good=[r[5] for r in R if len(r)>5 and r[5] and min(r[5][3])>=0.5]
fwd = 1 if np.median([a[2][0]-a[1][0] for a in good]) > 0 else -1; print('forward', fwd)
sel = {}
for i, r in enumerate(R):
    a = r[5] if len(r) > 5 else None
    if not a: continue
    h = Hd[min(bisect.bisect_left(ht, r[0]), len(Hd) - 1)]
    if h[1] is None or h[2] is None or h[1] - h[2] >= 0.06: continue
    el = math.degrees(math.atan2(-(a[2][1] - a[1][1]), abs(a[2][0] - a[1][0])))
    dx = (a[2][0] - a[1][0]) * fwd
    if el < 0 or (dx > 0 and el < 30): sel[i] = a
print(n, 'neg', len(sel))
W, H = 960, 540; P = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', vid, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
imgs, meta = [], []
for i in range(len(R)):
    b = P.stdout.read(W * H * 3)
    if i not in sel: continue
    A = sel[i]; x0, y0, s = A[0]; cx, cy = x0 + s / 2, y0 + s / 2; s2 = s * 1.25; X0, Y0 = cx - s2 / 2, cy - s2 / 2
    im = Image.frombytes('RGB', (W, H), b); bg = Image.new('RGB', (W + 4000, H + 4000), (119, 119, 119)); bg.paste(im, (2000, 2000))
    c = bg.crop((int(X0) + 2000, int(Y0) + 2000, int(X0) + 2000 + int(s2), int(Y0) + 2000 + int(s2))).resize((240, 240), Image.BILINEAR)
    k = 240 / int(s2); g, tp = A[1], A[2]
    imgs.append(np.asarray(c)); meta.append([(g[0] - int(X0)) * k, (g[1] - int(Y0)) * k, (tp[0] - int(X0)) * k, (tp[1] - int(Y0)) * k, 3, R[i][0]])
P.kill()
np.savez_compressed(f'data/neg-{n}.npz', img=np.stack(imgs), meta=np.array(meta, dtype=np.float32))
