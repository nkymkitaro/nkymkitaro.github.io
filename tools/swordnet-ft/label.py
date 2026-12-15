# ブレたコマの答えを作る: 自信のあるコマ(両方0.5以上)にはさまれたコマを、なめらかな軌跡でつなぐ
import json, math, sys, subprocess, numpy as np
from PIL import Image
# 使い方: python3 label.py 名前 動画.mp4   (rows-名前.json は replay-video.mjs --ai --rows で作る)
n, vid = sys.argv[1], sys.argv[2]; R = json.load(open(f'rows-{n}.json'))
A = [r[5] if len(r) > 5 else None for r in R]; T = [r[0] for r in R]
def good(a): return a and a[3][0] >= 0.5 and a[3][1] >= 0.5 and math.dist(a[1], a[2]) >= 30
def ang(a): return math.atan2(a[2][1] - a[1][1], a[2][0] - a[1][0])
def wrap(x): return (x + math.pi) % (2 * math.pi) - math.pi
G = [i for i, a in enumerate(A) if good(a)]
lab = {}  # i -> (grip, tip, kind)
for i in G: lab[i] = (A[i][1], A[i][2], 'good')
st = {'model': 0, 'interp': 0, 'skip': 0}
for i, j in zip(G, G[1:]):
    if j - i < 2 or T[j] - T[i] > 0.35: continue
    d = wrap(ang(A[j]) - ang(A[i]))
    if abs(d) > math.radians(170): st['skip'] += j - i - 1; continue
    Li, Lj = math.dist(A[i][1], A[i][2]), math.dist(A[j][1], A[j][2])
    for k in range(i + 1, j):
        if not A[k]: continue
        u = (T[k] - T[i]) / (T[j] - T[i]); us = 3 * u * u - 2 * u ** 3
        g = [A[i][1][q] + u * (A[j][1][q] - A[i][1][q]) for q in (0, 1)]; L = Li + u * (Lj - Li)
        lo, hi = sorted((ang(A[i]) + u * d, ang(A[i]) + us * d))
        m = A[k]; tm = ang(m); Lm = math.dist(m[1], m[2])
        c = ang(A[i]) + (u + us) / 2 * d
        mo = abs(wrap(tm - c)) <= (hi - lo) / 2 + math.radians(15) and 0.6 * L < Lm < 1.4 * L and math.dist(m[1], g) < 0.25 * L
        if mo: lab[k] = (m[1], m[2], 'model'); st['model'] += 1
        else: lab[k] = (g, [g[0] + L * math.cos(c), g[1] + L * math.sin(c)], 'interp'); st['interp'] += 1
print(n, 'frames', len(R), 'good', len(G), st)
# 切り出し: ページと同じ範囲を中心に1.25倍、240x240(外は灰色#777)
W, H = 960, 540; out = []; P = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', vid, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
imgs, meta = [], []
for i in range(len(R)):
    b = P.stdout.read(W * H * 3)
    if i not in lab: continue
    if lab[i][2] == 'good' and i % 3: continue  # 自信のあるコマは3コマに1つ
    x0, y0, s = A[i][0]; cx, cy = x0 + s / 2, y0 + s / 2; s2 = s * 1.25; X0, Y0 = cx - s2 / 2, cy - s2 / 2
    im = Image.frombytes('RGB', (W, H), b); bg = Image.new('RGB', (W + 4000, H + 4000), (119, 119, 119)); bg.paste(im, (2000, 2000))
    c = bg.crop((int(X0) + 2000, int(Y0) + 2000, int(X0) + 2000 + int(s2), int(Y0) + 2000 + int(s2))).resize((240, 240), Image.BILINEAR)
    k = 240 / int(s2); g, tp, kind = lab[i]
    imgs.append(np.asarray(c)); meta.append([(g[0] - int(X0)) * k, (g[1] - int(Y0)) * k, (tp[0] - int(X0)) * k, (tp[1] - int(Y0)) * k, {'good': 0, 'model': 1, 'interp': 2}[kind], T[i]])
np.savez_compressed(f'data/{n}.npz', img=np.stack(imgs), meta=np.array(meta, dtype=np.float32))
print('saved', len(imgs), sum(1 for m in meta if m[4] > 0), 'blur')
