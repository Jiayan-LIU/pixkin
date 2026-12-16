# Cut a painted pet out of its white background: python3 scripts/cutout.py in.png out.png [area]
import sys, numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB'); a = np.asarray(im).astype(np.float32)
# distance from white
d = 255*3 - a.sum(2)
bgish = d < 40                      # near-white
lab, n = ndimage.label(bgish)
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:,0], lab[:,-1]]))) - {0}
bg = np.isin(lab, list(border))
# big enclosed near-white holes (e.g. the gap between legs) are background too
sizes = ndimage.sum(bgish, lab, range(1, n+1))
H, W = bgish.shape
big = [i+1 for i,sz in enumerate(sizes) if sz > H*W*0.002]
bg |= np.isin(lab, big)
# ground shadow: light, grey-ish pixels touching the background in the bottom part
chroma = a.max(2) - a.min(2)
shadowish = (d < 280) & (chroma < 60)
ys = np.where(~bg)[0]; top, bot = ys.min(), ys.max()
low = np.zeros_like(bg); low[int(bot - (bot-top)*0.08):, :] = True
cand = shadowish & low
for _ in range(60):
    grown = ndimage.binary_dilation(bg) & cand & ~bg
    if not grown.any(): break
    bg |= grown
# soft edge: alpha from whiteness near the boundary
fg = ~bg
fg = ndimage.binary_opening(fg, iterations=2)
lab2, n2 = ndimage.label(fg)
if n2 > 1:
    sizes = ndimage.sum(fg, lab2, range(1, n2+1)); keep = np.argmax(sizes)+1
    # keep components bigger than 2% of the largest (tail fins etc.)
    keepset = [i+1 for i,s in enumerate(sizes) if s > sizes.max()*0.02]
    fg = np.isin(lab2, keepset)
alpha = Image.fromarray((fg*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
# un-white the fringe: where alpha partial and pixel light, reduce alpha by whiteness
al = np.asarray(alpha).astype(np.float32)/255
edge = (al > 0) & (al < 1)
white = np.clip(1 - d/120, 0, 1)
al = np.where(edge, al*(1-white*0.7), al)
rgba = np.dstack([a, al*255]).astype(np.uint8)
out = Image.fromarray(rgba, 'RGBA')
bbox = out.getbbox(); out = out.crop(bbox)
# Normalise size: every pet covers about the same visible area on a 320×320
# canvas (feet at the bottom, centred), so a tall penguin and a long fish look alike in size.
N = 320
cover = float((np.asarray(out)[:, :, 3] > 128).sum())
target = N * N * float(sys.argv[3] if len(sys.argv) > 3 else 0.22)
k = (target / cover) ** 0.5
w, h = out.size
k = min(k, (N - 4) / w, (N - 4) / h)
out = out.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
w, h = out.size
canvas = Image.new('RGBA', (N, N), (0, 0, 0, 0)); canvas.paste(out, ((N - w) // 2, N - h - 2))
canvas.save(dst, optimize=True)
print(dst, bbox, canvas.size)
