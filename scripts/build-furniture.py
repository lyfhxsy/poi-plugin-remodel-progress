"""Build the bundled lossless WebP furniture from the original PNG directory.

Usage: python scripts/build-furniture.py <k2badge/furniture>
Requires Pillow with WebP support; this is a build-time dependency only.
"""
import json,sys
from pathlib import Path
from PIL import Image

def main():
    if len(sys.argv)!=2:
        raise SystemExit('Usage: python scripts/build-furniture.py <k2badge/furniture>')
    source=Path(sys.argv[1]).resolve()
    root=Path(__file__).resolve().parent.parent
    catalog=json.loads((root/'src/data/furniture.json').read_text(encoding='utf-8'))
    files={option['file'] for group in catalog for option in group['options'] if option['file']}
    windows=next(group for group in catalog if group['key']=='window')
    outside=next(group for group in catalog if group['key']=='outside')
    for option in outside['options']:
        for kind in {window['type'] for window in windows['options'] if window['type']}:
            files.add(f"outside/{option['value']}{kind}.webp")
    original_bytes=converted_bytes=0
    for file in sorted(files):
        original=source/Path(file).with_suffix('.png')
        target=root/'src/assets/classic'/file
        target.parent.mkdir(parents=True,exist_ok=True)
        with Image.open(original) as opened:
            image=opened.convert('RGBA');icc=opened.info.get('icc_profile')
        options={'icc_profile':icc} if icc else {}
        image.save(target,'WEBP',lossless=True,method=6,exact=True,**options)
        with Image.open(target) as decoded:
            if image.size!=decoded.size or image.tobytes()!=decoded.convert('RGBA').tobytes():
                raise ValueError('Lossless conversion failed: '+file)
        original_bytes+=original.stat().st_size;converted_bytes+=target.stat().st_size
    print(json.dumps({'images':len(files),'pngBytes':original_bytes,'webpBytes':converted_bytes,'pixelExact':True}))

if __name__=='__main__':main()
