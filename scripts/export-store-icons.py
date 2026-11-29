"""Build the Windows/client icons from the repository's App Store master."""
from pathlib import Path

from PIL import Image

root = Path(__file__).resolve().parents[1]
master = root / 'docs/appstore/app-icon-1024.png'
output = root / 'packaging/assets'
output.mkdir(exist_ok=True)
with Image.open(master) as image:
    if image.size != (1024, 1024) or image.mode != 'RGB':
        raise ValueError('Expected an opaque 1024×1024 RGB PNG master')
    for size in (256, 512):
        image.resize((size, size), Image.Resampling.LANCZOS).save(output / f'steam-icon-{size}.png')
    image.save(output / 'duckops.ico', sizes=[(size, size) for size in (16, 24, 32, 48, 64, 128, 256)])
