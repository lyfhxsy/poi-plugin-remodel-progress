"""Build lossless WebP portraits for kai-ni and later forms.

Usage: python scripts/build-portraits.py <PNG-directory> <game-master.json>
Requires Node.js and Pillow with WebP support at build time only.
"""
import json
from pathlib import Path
import subprocess
import sys
from PIL import Image

def main():
    if len(sys.argv)!=3:
        raise SystemExit('Usage: python scripts/build-portraits.py <PNG-directory> <game-master.json>')
    root=Path(__file__).resolve().parent.parent
    source=Path(sys.argv[1]).resolve()
    master=Path(sys.argv[2]).resolve()
    script="""
const fs=require('node:fs'),{buildGraph,isKaiNiForm}=require('./src/core');
const graph=buildGraph(JSON.parse(fs.readFileSync(process.argv[1],'utf8')).api_mst_ship),ids=new Set();
for(const form of graph.master.values()){
  if(!isKaiNiForm(form))continue;
  let id=Number(form.api_id);
  while(graph.master.has(id)&&!ids.has(id)){
    ids.add(id);id=Number(graph.master.get(id).api_aftershipid);
  }
}
console.log(JSON.stringify([...ids].sort((left,right)=>left-right)));
"""
    ids=json.loads(subprocess.check_output(['node','-e',script,str(master)],cwd=root,text=True,encoding='utf-8'))
    destination=root/'src/assets/portraits'
    destination.mkdir(parents=True,exist_ok=True)
    original_bytes=webp_bytes=0
    for ship_id in ids:
        original=source/f'{ship_id}.png'
        target=destination/f'{ship_id}.webp'
        with Image.open(original) as opened:
            image=opened.convert('RGBA')
            icc=opened.info.get('icc_profile')
        options={'icc_profile':icc} if icc else {}
        image.save(target,'WEBP',lossless=True,method=6,exact=True,**options)
        with Image.open(target) as decoded:
            if image.size!=decoded.size or image.tobytes()!=decoded.convert('RGBA').tobytes():
                raise ValueError(f'Lossless conversion failed: {ship_id}')
        original_bytes+=original.stat().st_size
        webp_bytes+=target.stat().st_size
    print(json.dumps({'images':len(ids),'pngBytes':original_bytes,'webpBytes':webp_bytes,'pixelExact':True}))

if __name__=='__main__':main()
