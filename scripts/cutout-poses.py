# Cut out pose images that share one frame (same scale + ground line), keep that frame.
import glob
import os
import sys

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage


def mask(path, *, hole_area=None, part_ratio=0.02, part_area=0):
    a = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    d = 765 - a.sum(2); bgish = d < 40
    lab, n = ndimage.label(bgish)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:,0], lab[:,-1]]))) - {0}
    bg = np.isin(lab, list(border))
    sizes = ndimage.sum(bgish, lab, range(1, n+1)); H, W = bgish.shape
    if hole_area is None:
        # Original poses only clear large gaps between the legs.
        fy = np.where(~bg)[0]; ftop, fbot = fy.min(), fy.max()
        cms = ndimage.center_of_mass(bgish, lab, range(1, n+1))
        holes = [i+1 for i,s in enumerate(sizes) if s > H*W*0.002 and cms[i][0] > ftop + 0.7*(fbot-ftop)]
    else:
        holes = [i+1 for i,s in enumerate(sizes) if s > hole_area]
    bg |= np.isin(lab, holes)
    chroma = a.max(2) - a.min(2); cand0 = (d < 280) & (chroma < 60)
    ys = np.where(~bg)[0]; top, bot = ys.min(), ys.max()
    low = np.zeros_like(bg); low[int(bot - (bot-top)*0.08):, :] = True
    cand = cand0 & low
    for _ in range(80):
        g = ndimage.binary_dilation(bg) & cand & ~bg
        if not g.any(): break
        bg |= g
    fg = ndimage.binary_opening(~bg, iterations=2)
    lab2, n2 = ndimage.label(fg)
    if n2 > 1:
        s2 = ndimage.sum(fg, lab2, range(1, n2+1))
        threshold = max(part_area, s2.max() * part_ratio)
        fg = np.isin(lab2, [i+1 for i,s in enumerate(s2) if s > threshold])
    al = np.asarray(Image.fromarray((fg*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5))).astype(np.float32)/255
    edge = (al > 0) & (al < 1); white = np.clip(1 - d/120, 0, 1)
    al = np.where(edge, al*(1-white*0.7), al)
    return Image.fromarray(np.dstack([a, al*255]).astype(np.uint8), 'RGBA')


def main(src_dir, dst_dir):
    files = sorted(glob.glob(os.path.join(src_dir, '*.png')))
    ims = {os.path.basename(f): mask(f) for f in files}
    boxes = np.array([im.getbbox() for im in ims.values()])
    box = (boxes[:,0].min(), boxes[:,1].min(), boxes[:,2].max(), boxes[:,3].max())
    print('union box', box)
    w, h = box[2]-box[0], box[3]-box[1]
    side = max(w, h)
    os.makedirs(dst_dir, exist_ok=True)
    for name, im in ims.items():
        sq = Image.new('RGBA', (side, side))
        sq.paste(im.crop(box), ((side-w)//2, side-h))
        name = name.replace('_walk1', '_walk0').replace('_walk2', '_walk1')
        sq.resize((320, 320), Image.LANCZOS).save(os.path.join(dst_dir, name), optimize=True)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
