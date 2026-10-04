#!/usr/bin/env python3
"""Render catalog thumbnails (3/4 front view, 512 x 512, neutral background) of every GLB with headless Chromium + three.js.

Stream T5 (DECISIONS-v2-2 F6). Outputs `apps/web/public/assets/thumbs/<model>.png` for each `models/<model>.glb`
(LOD1 files are skipped) and writes the `thumbs` map `{ "<model>.glb": "thumbs/<model>.png" }` into
`apps/web/public/assets/manifest.json`. The web catalog (packages/core/src/catalog/images.ts) shows these for
items whose `asset.glb` matches; items without a model get a generated front schematic instead.

three.js is taken from --three (a directory containing build/ and examples/), defaulting to the workspace
node_modules/three. A static server on port 5190 exposes the GLBs, the harness page and three.

GPU flags: ANGLE's native backend per OS (EGL on Linux, D3D11 on Windows, Metal on macOS — headless_gl_flags());
pass `--swiftshader` to fall back to the software rasteriser.
"""
from __future__ import annotations

import argparse
import glob
import http.server
import json
import os
import subprocess
import sys
import threading
import urllib.parse
from pathlib import Path

PORT = 5190
SIZE = 512


def _chrome_candidates() -> list[str]:
    """Chromium executables per platform: the playwright cache layout first, then distro packages / install locations."""
    if sys.platform == 'win32':
        local = os.environ.get('LOCALAPPDATA', os.path.expanduser('~/AppData/Local'))
        home = os.path.join(local, 'ms-playwright')
        full = sorted(glob.glob(os.path.join(home, 'chromium-*', 'chrome-win64', 'chrome.exe'))) \
            + sorted(glob.glob(os.path.join(home, 'chromium-*', 'chrome-win', 'chrome.exe')))
        shell = sorted(glob.glob(os.path.join(home, 'chrome_headless_shell-*', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'))) \
            + sorted(glob.glob(os.path.join(home, 'chromium_headless_shell-*', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe')))
        pf = os.environ.get('ProgramFiles', r'C:\Program Files')
        pf86 = os.environ.get('ProgramFiles(x86)', r'C:\Program Files (x86)')
        installed = [
            os.path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            os.path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            os.path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            os.path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),  # last resort: Edge is Chromium too
            os.path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        ]
        return [*reversed(full), *reversed(shell), *installed]
    if sys.platform == 'darwin':
        home = os.path.expanduser('~/Library/Caches/ms-playwright')
        full = sorted(glob.glob(f'{home}/chromium-*/chrome-mac*/Chromium.app/Contents/MacOS/Chromium'))
        shell = sorted(glob.glob(f'{home}/chrome_headless_shell-*/chrome-headless-shell-mac*/chrome-headless-shell'))
        installed = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', *full, *shell]
        return installed
    home = os.path.expanduser('~/.cache/ms-playwright')
    full = sorted(glob.glob(f'{home}/chromium-*/chrome-linux64/chrome')) + sorted(glob.glob(f'{home}/chromium-*/chrome-linux/chrome'))
    shell = sorted(glob.glob(f'{home}/chrome_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell')) \
        + sorted(glob.glob(f'{home}/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell'))
    return [*reversed(full), *reversed(shell), '/usr/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/snap/bin/chromium']


def find_chrome() -> str:
    env = os.environ.get('CHROME')
    if env and os.path.exists(env):
        return env
    for c in _chrome_candidates():
        if os.path.exists(c):
            return c
    raise RuntimeError('no chromium found (set CHROME=...)')


def headless_gl_flags(swiftshader: bool) -> list[str]:
    """WebGL flags for headless Chromium. ANGLE's native backend differs per OS: EGL on Linux, D3D11 on Windows, Metal on macOS."""
    if swiftshader:
        return ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    if sys.platform == 'win32':
        return ['--use-gl=angle', '--use-angle=d3d11']
    if sys.platform == 'darwin':
        return ['--use-gl=angle', '--use-angle=metal']
    return ['--use-gl=angle', '--use-angle=gl-egl']


class Handler(http.server.SimpleHTTPRequestHandler):
    routes: dict[str, Path] = {}

    def translate_path(self, path):
        p = urllib.parse.urlparse(path).path
        for prefix, root in self.routes.items():
            if p.startswith(prefix):
                return str(root / p[len(prefix):].lstrip('/'))
        return str(Path(__file__).resolve().parent / p.lstrip('/'))

    def log_message(self, *a):
        pass


def main(argv=None):
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=str(here / '../../apps/web/public/assets'))
    ap.add_argument('--three', default=str(here / '../../node_modules/three'))
    ap.add_argument('--only', nargs='*', default=None, help='model stems to render (default: all non-LOD GLBs)')
    ap.add_argument('--swiftshader', action='store_true', help='software GL instead of ANGLE/EGL')
    ap.add_argument('--no-manifest', action='store_true')
    args = ap.parse_args(argv)
    assets = Path(args.out).resolve()
    models = assets / 'models'
    thumbs = assets / 'thumbs'
    thumbs.mkdir(parents=True, exist_ok=True)
    Handler.routes = {'/three/': Path(args.three).resolve(), '/models/': models}
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    chrome = find_chrome()
    gl = headless_gl_flags(args.swiftshader)
    results: dict[str, bool] = {}
    try:
        for glb in sorted(models.glob('*.glb')):
            if glb.stem.endswith('_lod1'):
                continue
            if args.only and glb.stem not in args.only:
                continue
            png = thumbs / f'{glb.stem}.png'
            if png.exists():
                png.unlink()
            url = f'http://127.0.0.1:{PORT}/thumbs.html?model=/models/{glb.name}&size={SIZE}'
            # headless=new reserves ~90 px of the window for browser chrome, so render into a taller window and crop
            cmd = [chrome, '--headless=new', '--no-sandbox', *gl, '--ignore-gpu-blocklist', '--hide-scrollbars',
                   f'--window-size={SIZE},{SIZE + 200}', '--virtual-time-budget=25000', '--default-background-color=00000000', f'--screenshot={png}', url]
            r = subprocess.run(cmd, capture_output=True, text=True, errors='replace', timeout=240)
            if png.exists():
                try:
                    from PIL import Image  # pillow is in tools/asset-pipeline/.venv
                    with Image.open(png) as im:
                        im.crop((0, 0, SIZE, SIZE)).save(png, optimize=True)
                except ImportError:
                    print('[thumb] pillow missing — PNG left uncropped')
            ok = png.exists() and png.stat().st_size > 2000
            results[glb.name] = ok
            print(f'[thumb] {glb.name} -> thumbs/{png.name} {"ok" if ok else "FAILED"}', (r.stderr or '')[-300:] if not ok else '')
    finally:
        srv.shutdown()
    if not args.no_manifest:
        mpath = assets / 'manifest.json'
        manifest = json.loads(mpath.read_text(encoding='utf-8')) if mpath.exists() else {}
        existing = manifest.get('thumbs', {}) if isinstance(manifest.get('thumbs'), dict) else {}
        for name, ok in results.items():
            if ok:
                existing[name] = f'thumbs/{Path(name).stem}.png'
        manifest['thumbs'] = dict(sorted(existing.items()))
        manifest['thumbsNote'] = ('Catalog thumbnails: 512x512 3/4-front renders of models/*.glb (tools/asset-pipeline/render_thumbs.py, '
                                  'headless Chromium + three.js). Rendered from the converted GLBs; no vendor product photos.')
        mpath.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8', newline='\n')
        print(f'[thumb] manifest.json thumbs: {len(existing)} entries')
    return results


if __name__ == '__main__':
    main()
