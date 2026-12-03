"""按 manifest 里记录的屏幕坐标，为每张截图生成 3 倍近景裁切。
用法：python scripts/crop-char-boss.py <阶段目录名>
"""
import json, sys
from pathlib import Path
from PIL import Image

stage = sys.argv[1]
d = Path(__file__).resolve().parent.parent / 'docs/art-ui-pass/char-boss' / stage
m = json.loads((d / 'manifest.json').read_text(encoding='utf-8'))
for shot in m['shots']:
    if not shot['file'].startswith('1280x720'):
        continue
    pts = list(shot['points'].values())
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    cx = (min(xs) + max(xs)) / 2; cy = (min(ys) + max(ys)) / 2 - 20
    hw = max(130, (max(xs) - min(xs)) / 2 + 110); hh = max(85, (max(ys) - min(ys)) / 2 + 85)
    box = tuple(int(v) for v in (cx - hw, cy - hh, cx + hw, cy + hh))
    im = Image.open(d / shot['file']).crop(box)
    im.resize((im.width * 3, im.height * 3), Image.NEAREST).save(d / shot['file'].replace('.png', '-x3.png'))
    print('crop', shot['file'], box)
