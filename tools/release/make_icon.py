"""Generate the AIDC Studio installer icon (tools/release/icons/) from the web favicon branding:
a blue rounded square with the white 'AI' wordmark (apps/web/index.html). Output: a multi-size
.ico for the Windows installer / shortcuts and a 256 px .png for the Linux .desktop entry.
Run with the asset-pipeline venv (Pillow installed): .venv/Scripts/python tools/release/make_icon.py
"""
from PIL import Image, ImageDraw, ImageFont

BLUE = (0x39, 0x87, 0xE5, 0xFF)
WHITE = (255, 255, 255, 255)


def rounded(size: int) -> Image.Image:
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=BLUE)
    return im


def wordmark(im: Image.Image) -> Image.Image:
    size = im.width
    d = ImageDraw.Draw(im)
    # font: Arial Bold is present on Windows hosts; DejaVuSans-Bold on Linux (Pillow fallback chain)
    for name in ('arialbd.ttf', 'Arial Bold.ttf', 'DejaVuSans-Bold.ttf'):
        try:
            font = ImageFont.truetype(name, int(size * 0.42))
            break
        except OSError:
            continue
    else:
        font = ImageFont.load_default()
    text = 'AI'
    box = d.textbbox((0, 0), text, font=font)
    w, h = box[2] - box[0], box[3] - box[1]
    d.text(((size - w) / 2 - box[0], (size - h) / 2 - box[1] - size * 0.02), text, font=font, fill=WHITE)
    return im


def main() -> None:
    import sys
    from pathlib import Path
    here = Path(__file__).resolve().parent
    out = here / 'icons'
    out.mkdir(parents=True, exist_ok=True)
    sizes = [16, 24, 32, 48, 64, 128, 256]
    imgs = {s: wordmark(rounded(s)) for s in sizes}
    imgs[256].save(out / 'aidc-studio.ico', format='ICO', sizes=[(s, s) for s in sizes], append_images=[imgs[s] for s in sizes[1:]])
    imgs[256].save(out / 'aidc-studio.png', format='PNG')
    print('wrote', out / 'aidc-studio.ico', 'and aidc-studio.png', sizes)
    # PWA icons live in the web app's public/ root (committed; served at / by vite → dist)
    web = Path(sys.argv[1]) if len(sys.argv) > 1 else here / '../../apps/web/public'
    for s in (192, 512):
        im = wordmark(rounded(s))
        im.save(web / f'app-icon-{s}.png', format='PNG')
        print('wrote', web / f'app-icon-{s}.png')


if __name__ == '__main__':
    main()
