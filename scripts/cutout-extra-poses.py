"""Fit new poses to the existing frame. Usage: cutout-extra-poses.py HAND ART OUT [pet,pet]"""
import argparse
from functools import partial
from importlib import import_module
from pathlib import Path

import numpy as np
from PIL import Image

# Keep small detached details, including sweat drops.
mask = partial(import_module("cutout-poses").mask, hole_area=400, part_ratio=0.0004, part_area=60)
POSES = "wave shy eat pat startled sit worried".split()
SIDE = 320


def fit_frame(hand, art, pet):
    # Estimate one scale and two offsets from the shipped poses.
    rows, targets = [], []
    for pose in ("idle", "blink", "happy", "look", "sleep"):
        name = f"{pet}_{pose}.png"
        source = mask(hand / name).getbbox()
        with Image.open(art / name) as image:
            target = image.convert("RGBA").getbbox()
        for i, edge in enumerate(source):
            rows.append([edge, i % 2 == 0, i % 2 == 1])
            targets.append(SIDE if i == 3 and pet != "fish" else target[i])
    transform, *_ = np.linalg.lstsq(np.array(rows, float), np.array(targets, float), rcond=None)
    error = np.abs(np.array(rows) @ transform - targets).max()
    print(f"{pet}: max frame error {error:.1f}px")
    return transform


def render(image, scale, tx, ty):
    # Supersample premultiplied colours to avoid white fringes.
    pixels = np.array(image, dtype=np.float32)
    pixels[..., :3] *= pixels[..., 3:] / 255
    k = 4
    inverse = (1 / (scale*k), 0, -tx/scale, 0, 1 / (scale*k), -ty/scale)
    channels = []
    for i in range(4):
        channel = Image.fromarray(pixels[..., i])
        big = channel.transform((SIDE*k, SIDE*k), Image.Transform.AFFINE, inverse, Image.Resampling.BICUBIC)
        channels.append(np.asarray(big.resize((SIDE, SIDE), Image.Resampling.BOX)))
    result = np.dstack(channels)
    alpha = np.clip(result[..., 3:], 0, 255)
    rgb = np.where(alpha > 0.5, result[..., :3] * 255 / np.maximum(alpha, 0.5), 0)
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255), alpha]).round().astype(np.uint8))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("hand", type=Path)
    parser.add_argument("art", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("pets", nargs="?", default="penguin,bat,pirate,fish")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    for pet in args.pets.split(","):
        scale, tx, ty = fit_frame(args.hand, args.art, pet)
        for pose in POSES:
            path = args.hand / f"{pet}_{pose}.png"
            if not path.exists():
                print(f"Skipping missing {path.name}")
                continue
            image = mask(path)
            x0, y0, x1, y1 = image.getbbox()
            if min(x0*scale+tx, y0*scale+ty) < -1 or x1*scale+tx > SIDE+1 or y1*scale+ty > SIDE+2:
                print(f"Check clipping in {path.name}")
            render(image, scale, tx, ty).save(args.out / path.name, optimize=True)


if __name__ == "__main__":
    main()
