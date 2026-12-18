"""Reproducibly bundle the no-dependency browser app. No network access."""
from pathlib import Path
import json

root = Path(__file__).resolve().parents[1]
def render():
    def read(name):
        return (root/name).read_text(encoding="utf-8")
    page = read('src/shell.html')
    for key in ('archive','replay'):
        path = 'evidence/' + ('horizon' if key=='archive' else key) + '.json'
        data = json.dumps(json.loads(read(path)),ensure_ascii=True,separators=(',',':')).replace('<',r'\u003c')
        page=page.replace('/*'+key.upper()+'*/',data)
    page=page.replace('/*PROOFS*/',json.dumps(json.loads(read('evidence/attestations.json')),separators=(',',':')).replace('<',r'\u003c'))
    page=page.replace('/*PUBLISHED*/',json.dumps(json.loads(read('evidence/published.json')),separators=(',',':')).replace('<',r'\u003c'))
    page=page.replace('/*ROUTES*/',json.dumps(json.loads(read('evidence/routes.json')),separators=(',',':')).replace('<',r'\u003c'))
    program='\n'.join(read('src/'+module+'.js') for module in ('core','limit','risk','live','receipt','offline','margin','payment','compare','app'))
    if '</script' in program.lower():
        raise ValueError('Unsafe embedded script')
    return page.replace('/*STYLE*/',read('src/app.css')).replace('/*PROGRAM*/',program)

if __name__=='__main__':
    data=render().encode()
    (root/'index.html').write_bytes(data)
    print(f'Generated index.html ({len(data)} bytes)')
