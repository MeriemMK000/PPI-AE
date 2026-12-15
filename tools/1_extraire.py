"""Étape 1 : lit les tableaux du PDF. Usage : python tools/1_extraire.py tarif.pdf"""
import pymupdf as fitz,json,os,sys
from multiprocessing import Pool
F=sys.argv[1]
def w(r):
    d=fitz.open(F);o=[]
    for p in r:
        pg=d[p];ts=[]
        for t in pg.find_tables().tables: ts.append((t.bbox[1],t.extract()))
        o.append((p+1,pg.get_text()[:200],ts))
    return o
if __name__=='__main__':
    import subprocess;os.makedirs('travail',exist_ok=True);subprocess.run(['pdftotext','-layout',F,'travail/t.txt'],check=True)
    with Pool(2) as P: R=P.map(w,[range(i,min(i+10,620)) for i in range(10,620,10)],chunksize=1)
    R=[x for r in R for x in r];json.dump(R,open('travail/raw.json','w'),ensure_ascii=False)
    from collections import Counter
    print(Counter(len(t[1][0]) for r in R for t in r[2]))
