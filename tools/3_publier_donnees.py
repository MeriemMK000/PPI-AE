"""Étape 3 : écrit data/tarif.json et data/notes.json. Usage : python tools/3_publier_donnees.py"""
import json,re
R,H,FN=json.load(open('travail/positions.json'));T=open('travail/t.txt',encoding='utf8').read().split('\f')
cl=lambda s:re.sub(r'\s+',' ',s).strip()
# chapitres
CH={};cur=None
for p in range(7,11):
    for l in T[p].split('\n'):
        m=re.match(r'\s*Chapitre (\d+)\s+(.*)',l)
        if m: cur=int(m[1]);CH[cur]=m[2].strip()
        elif re.match(r'SECTION|\s*-\s*\d+\s*-|\s*Notes? de|\s*9[89]-',l) or not l.strip() or 'DOUANES ALG' in l: cur=None
        elif cur: CH[cur]+=' '+l.strip()
CH={k:cl(v).rstrip(' .') for k,v in CH.items() if k!=77};CH={k:v[0].upper()+v[1:] for k,v in CH.items()}
# abreviations
AB={};k=None
for p in (4,5,6):
    for l in T[p].split('\n'):
        if 'SYMBOLES SYSTEME' in l: break
        m=re.match(r'^ {0,3}([A-Z][A-Z0-9.]*[A-Z0-9])\s{2,}(\S.*)$',l)
        if m: k=m[1];AB[k]=cl(m[2])
        elif k and l.startswith('      ') and l.strip() and not re.match(r'\s+\d\.|\s*-\s*\d',l): AB[k]+=' '+cl(l)
        else: k=None
# notes de chapitres
pg={}
for r in R: pg.setdefault(r['p'],int(r['c'][:2]))
NT={}
for p in range(12,621):
    L=T[p-1].split('\n');o=[]
    i=next((i for i,l in enumerate(L) if 'Désignation des Produits' in l),None)
    if i is not None:
        j=i
        while j>0 and (not L[j].strip() or re.search(r'^\s*(&|Position|Sous)?\s*(&|Position)?\s*(Statistiques)?\s*(Droits (et )?Taxes)?\s*$',L[j]) or j==i): j-=1
        L=L[:j+1]
    elif p in pg: continue
    for l in L:
        if 'DOUANES ALGERIENNES' in l or re.match(r'^(SECTION [IVX]+|CHAPITRE \d+)\s*$',l.strip()) or re.match(r'^\s*-\s*\d+\s*-\s*$|.*DIRECTION DE LA FISC',l): continue
        o.append(l.rstrip())
    t='\n'.join(o).strip('\n')
    if len(t.strip())<40: continue
    q=p
    while q not in pg and q<620:q+=1
    ind=min(len(l)-len(l.lstrip()) for l in o if l.strip())
    out=[];
    for l in o:
        l=l[ind:]
        if not l.strip():
            if out and out[-1]: out.append('')
            continue
        n=len(l)-len(l.lstrip());out.append(' '*min(n//4,6)+cl(l))
    NT.setdefault(pg[q],[]).append('\n'.join(out).strip('\n'))
NT={k:'\n\n'.join(v) for k,v in NT.items()}
# donnees
hi={h[0]:i for i,h in enumerate(H)}
G=[];gi={};N=[];ni={};out=[];nores=0
def note(t):
    if t not in ni: ni[t]=len(N);N.append(t)
    return ni[t]
for r in R:
    h=hi[r['c'][:4]];par=-1
    path=[q for q in r['path'] if q[0]>0]
    for l,t,p in path:
        key=(h,par,l,t,p)
        if key not in gi: gi[key]=len(G);G.append([par,t])
        par=gi[key]
    a,tva=r['a'],r['tva']
    if tva=='9 DAPS': tva,a='9','DAPS (70%)'
    dd=r['dd'];marks=[]
    def mk(txt,p,own):
        global nores
        for m in re.findall(r'\*+',txt):
            t=FN.get(str(p),{}).get(m) or FN.get(p,{}).get(m)
            if t: marks.append(note(t))
            else:
                nores+=own;marks.append(note(f"Renvoi ({m}) : voir le texte en page {p} du PDF."))
    mk(' '.join([r['d'],dd,tva,a,r['f'],r['u']]),r['p'],1)
    for q in path: mk(q[1],q[2],0)
    mk(H[h][1],H[h][2],0)
    st=lambda s:cl(re.sub(r'\(?\*+\)?','',s))
    a=st(a).replace('DAPS(','DAPS (').rstrip(';').strip();a='' if a=='-' else re.sub(r'\s*;\s*','; ',a)
    f=st(r['f']);f='' if f=='-' else '; '.join('C.C' if x=='CC' else x for x in re.split(r'\s*;\s*',f) if x and x!='-')
    out.append([r['c'],r['k'],r['g'],st(r['u']).replace('Kg','kg'),st(r['d']),st(dd),st(tva),a,f,r['p'],h,par,sorted(set(marks))])
for g in G: g[1]=cl(re.sub(r'\s*\(\*+\)','',g[1]))
HH=[[h[0],cl(re.sub(r'\s*\(\*+\)','',h[1])).rstrip('.')] for h in H]
N=[re.sub(r' er$','',x) for x in N];AB['C.S']='Contribution de Solidarité';AB={k:v[0].upper()+v[1:] for k,v in AB.items()}
json.dump(dict(ch=CH,ab=AB,h=HH,g=G,n=N,r=out),open('data/tarif.json','w'),ensure_ascii=False,separators=(',',':'))
json.dump(NT,open('data/notes.json','w'),ensure_ascii=False)
from collections import Counter
print(len(CH),len(AB),len(HH),len(G),len(N),len(out),'renvois sans texte',nores,len(NT),set(CH)-set(NT))
print(Counter(x[5] for x in out),Counter(x[6] for x in out))
fs=set(y for x in out for y in x[8].split('; ') if y)|set(re.sub(r' ?\(.*','',y) for x in out for y in x[7].split('; ') if y);print('sans definition',fs-set(AB));print(AB)
print(NT[85][:1500]);print(N[:12]);print([n for n in N if 'voir le texte' in n]);print(CH[85],CH[84])
