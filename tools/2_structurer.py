"""Étape 2 : reconstruit l'arborescence des positions. Usage : python tools/2_structurer.py tarif.pdf"""
import json,re,sys,warnings
warnings.filterwarnings('ignore')
import pymupdf
from collections import Counter,defaultdict
R=json.load(open('travail/raw.json'));T=open('travail/t.txt',encoding='utf8').read().split('\f')
D=pymupdf.open(sys.argv[1])
C=re.compile(r'(\d{4}\.\d\d\.\d\d\.\d\d)\s*([A-Z]?)')
H=re.compile(r'^\[?\s*(\d\d\.?\d\d)\s*\]?$')
cl=lambda s:re.sub(r'\s+',' ',(s or '').replace('\xad','')).strip()
def alt(p):
    ws=[w[:5] for w in D[p-1].get_text('words')]
    dd=[w for w in ws if w[4]=='D.D'];gu=[w for w in ws if w[4]=='U.Q.N'];tv=[w for w in ws if w[4]=='T.V.A'];g=[w for w in ws if w[4]=='G.U']
    fa=[w for w in ws if w[4]=='F.A.P'][-1];dr=[w for w in ws if w[4]=='Droits' and w[1]>dd[-1][1]-12 and w[0]>tv[-1][2]]
    y0=max(dd[-1][3],tv[-1][3])+9
    body=[w for w in ws if w[1]>y0-2 and w[1]<775]
    mi=min([w[0] for w in body if w[4]=='-' and w[0]>gu[-1][2] and w[0]<300] or [gu[-1][2]+5])-3
    xs=[0,g[-1][0]-5,gu[-1][0]-5,mi,dd[-1][0]-4,tv[-1][0]-4,(dr[-1][0] if dr else tv[-1][2]+8)-6,(dr[-1][2] if dr else tv[-1][2]+60)+6]
    col=lambda w:max(i for i,x in enumerate(xs) if w[0]>=x)
    foot=[w[1] for w in body if re.match(r'^\(\*+\)$',w[4]) and w[0]<mi-40]
    if foot: body=[w for w in body if w[1]<min(foot)-2]
    lines=[]
    for w in sorted([w for w in body if col(w)==3],key=lambda w:(w[1],w[0])):
        if lines and abs(lines[-1][0]-w[1])<4: lines[-1][1].append(w)
        else: lines.append([w[1],[w]])
    starts=[];codes=[w[1] for w in body if re.match(r'\d{4}\.\d\d\.\d\d|\d\d\.\d\d$',w[4]) and col(w)==0]
    for y,l in lines:
        l.sort(key=lambda w:w[0]);s=' '.join(w[4] for w in l)
        if re.match(r'-',s) or not starts or any(abs(y-c)<4 for c in codes): starts.append([y,s])
        else: starts[-1][1]+=' '+s
    out=[[ '','','',s,'','','',''] for y,s in starts]
    for w in sorted(body,key=lambda w:(round(w[1]),w[0])):
        c=col(w)
        if c==3: continue
        i=max([i for i,(y,_) in enumerate(starts) if y<=w[1]+4] or [0]);out[i][c]+=' '+w[4]
    return out
rows=[];odd=[]
for p,h,ts in R:
    got=[];expect=set(m for l in T[p-1].split('\n') for m in re.findall(r'^\s*(\d{4}\.\d\d\.\d\d\.\d\d)\s',l))
    for y,t in sorted(ts):
        for r in t:
            n=[c for c in r if c is not None]
            s=' '.join(n)
            if 'Désignation des Produits' in s and len(n)>1 or not n: continue
            m=[i for i,c in enumerate(n) if C.search(c)]
            if m and len(n)>=8:
                b=n[m[0]:];b[0]=b[0].replace('N\n','')
                if re.match(r'^[A-Z]$',b[1].strip()): b=[b[0]+' '+b[1]]+b[2:]
                tail=b[-4:];d=' '.join(b[3:-4]);d=re.sub(r'^- - P our','- - Pour',cl(d)).replace('- - P our','- - Pour')
                got.append((p,[b[0],b[1],b[2],d]+tail))
            elif len(n)==8: got.append((p,n))
            elif len(n)>8 and sum(1 for c in n if c.strip())==1 and n[0]!='Position':
                got.append((p,['','','',' '.join(n),'','','','']))
            elif len(n)>1 and s.strip(): odd.append((p,n))
    have=set(m[0] for _,r in got for m in C.findall(r[0]))
    if expect-have:
        a=alt(p);ah=set(m[0] for r in a for m in C.findall(r[0]))
        print('alt',p,len(expect),'ok' if expect==ah else expect^ah); got=[(p,r) for r in a]
    rows+=got
# notes de bas de page
FN={}
for p in range(13,621):
    cur=None;f={}
    for l in T[p-1].split('\n'):
        s=l.strip()
        m=re.match(r'^\((\*+)\)\s*(\S.*)$',s)
        if re.match(r'^-\s*\d+\s*-$|DIRECTION DE',s): cur=None;continue
        if m and not re.match(r'.*DAPS \(60%\)$',m[2]) : cur=m[1]; f[cur]=cl(m[2]) if cur not in f else f[cur]+' '+cl(m[2])
        elif cur and s: f[cur]+=' '+cl(s)
        elif not s and cur and f[cur].endswith('.'): cur=None
    FN[p]=f
recs=[];heads=[];st=[];cur='';bad=[]
for p,r in rows:
    r=[cl(x) for x in r];r[0]=re.sub(r'(?<=\d)\s*\.\s*(?=\d)','.',r[0]);c0=r[0]
    if 'D.D' in r and 'T.V.A' in r: continue
    if re.match(r'^[IVX]+\s*\.\s*-',r[3]) and not c0: continue
    d=r[3];m=C.match(c0);hm=H.match(c0)
    dm=re.match(r'^((?:[-–]\s*)+)(.*)$',d);lv=len(re.findall('[-–]',dm[1])) if dm else 0;tx=dm[2] if dm else d
    if hm and not m:
        k=hm[1].replace('.','');
        if '[' in c0 or not tx: continue
        if heads and heads[-1][0]==k: continue
        heads.append([k,tx,p]);cur=k;last='h';st=[(0,tx,p)];continue
    if not m:
        if c0: bad.append((p,r))
        elif not tx: 
            if any(r): bad.append((p,r))
        elif lv==0:
            # suite d'une ligne coupee
            if any(r[4:]) : bad.append((p,r));continue
            if recs and last=='c': recs[-1]['d']+=' '+tx
            elif st: l,t,q=st.pop();st.append((l,t+' '+tx,q))
            if st and len(st)==1 and last=='h': heads[-1][1]=st[0][1]
            bad.append((p,'suite',tx))
        else:
            while st and st[-1][0]>=lv: st.pop()
            st.append((lv,tx,p)); last='g'
        continue
    last='c';code=m[1]
    if code[:4]!=cur.replace('.',''):
        if not(heads and heads[-1][0]==code[:4]): bad.append((p,'tete?',code,cur)); cur=code[:4];st=[];heads.append([cur,tx,p])
    while st and st[-1][0]>=max(lv,1): st.pop()
    recs.append(dict(c=code,k=m[2],g=r[1],u=r[2],d=tx,l=lv,dd=r[4],tva=r[5],a=r[6],f=r[7],p=p,path=list(st),raw=' '.join(r)))
print(len(recs),len(set(x['c'] for x in recs)),len(heads),len(odd),len(bad))
print([a for a in recs if not a['k']][:9])
for f in('g','u','dd','tva','a'): print(f,Counter(x[f] for x in recs).most_common(60))
print(Counter(y for x in recs for y in re.split(r'\s*;\s*',x['f'])).most_common(90))
cs=[x['c'] for x in recs];print('desordre',[(cs[i-1],cs[i]) for i in range(1,len(cs)) if cs[i]<cs[i-1]])
print('vides',[x['c'] for x in recs if not x['d']])
hk=[h[0] for h in heads];print('dup heads',[k for k,v in Counter(hk).items() if v>1])
for b in [b for b in bad if b[1]!='tete?']:print(str(b)[:260])
json.dump([recs,heads,FN],open('travail/positions.json','w'),ensure_ascii=False)
