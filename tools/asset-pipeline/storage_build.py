"""Build and register the 2U NVMe server and the 48U all-flash rack."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import render_thumbs
from generic_manifest import LICENCE

HERE = Path(__file__).resolve().parent
MODELS = ('generic_storage_nvme_24', 'generic_rack_afa_48u')


def build(out, skip_thumbs=False):
    subprocess.run(['node', '--import', 'tsx', str(HERE / 'storage_models.mjs'), str(out)],
                   cwd=HERE.parent.parent, check=True)
    if not skip_thumbs:
        results = render_thumbs.main(['--only', *MODELS, '--out', str(out), '--no-manifest', '--swiftshader'])
        if not all(results.get(name + '.glb') for name in MODELS):
            raise RuntimeError('Storage thumbnail rendering failed')

    def load(path, default):
        return json.loads(path.read_text(encoding='utf-8')) if path.exists() else default

    manifest = load(out / 'manifest.json', {})
    report = load(out / 'models/_models_report.json', [])
    credits = load(out / 'CREDITS.json', {'assets': []})
    generator = 'tools/asset-pipeline/storage_models.mjs'
    for name in MODELS:
        glb, lod, usd = name+'.glb', name+'_lod1.glb', 'usd/Generic/'+name+'.usda'
        paths = {'models/'+glb: 'model', 'models/'+lod: 'model-lod1', usd: 'usda'}
        entry = dict(name=name, file=glb, lod1=lod, sourceUsd=usd, generated=True, license=LICENCE,
                     generator=generator, source='AIDC Studio parametric storage exterior')
        thumb = 'thumbs/'+name+'.png'
        if (out / thumb).is_file():
            entry['thumbnail'] = thumb
            manifest.setdefault('thumbs', {})[glb] = thumb
            paths[thumb] = 'thumbnail'
        report = [m for m in report if m['name'] != name] + [entry]
        credits['assets'] = [a for a in credits['assets'] if a['path'] not in paths]
        for path, kind in paths.items():
            data = (out / path).read_bytes()
            credits['assets'].append(dict(path=path, kind=kind, authors=['AIDC Studio'], license=LICENCE,
                                          generator=generator, generated=True, sha256=hashlib.sha256(data).hexdigest(), bytes=len(data)))
    manifest['models'] = sorted(report, key=lambda m: m['name'])
    for path, data in [('manifest.json', manifest), ('models/_models_report.json', manifest['models']), ('CREDITS.json', credits)]:
        (out / path).write_text(json.dumps(data, indent=2)+'\n', encoding='utf-8', newline='\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=HERE.parent.parent / 'apps/web/public/assets')
    parser.add_argument('--skip-thumbs', action='store_true')
    args = parser.parse_args()
    build(args.out.resolve(), args.skip_thumbs)
