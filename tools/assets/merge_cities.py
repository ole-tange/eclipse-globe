import json, math, sys, unicodedata, re
atc=json.load(open('/tmp/work1/atc.json'))
ne=[f['properties'] for f in json.load(open('/tmp/dl1/ne/pp.geojson'))['features']]
BAD={'PPLX','PPLH','PPLQ','PPLW','PPLCH'}
RANK={'PPLC':0,'PPLG':1,'PPLA':1,'PPLA2':2,'PPLA3':3,'PPLA4':3,'PPL':3}
cc2name={}
for p in ne:
    if p['iso_a2'] and p['iso_a2']!='-99': cc2name.setdefault(p['iso_a2'],p['adm0name'])
cc2name.update({'US':'United States','GB':'United Kingdom','KR':'South Korea','KP':'North Korea','RU':'Russia','IR':'Iran','SY':'Syria','VN':'Vietnam','LA':'Laos','TZ':'Tanzania','CD':'DR Congo','CG':'Congo','BO':'Bolivia','VE':'Venezuela','MD':'Moldova','TW':'Taiwan','CZ':'Czechia','CI':"Côte d'Ivoire",'PS':'Palestine','XK':'Kosovo','HK':'Hong Kong','MO':'Macau'})
def norm(s):
    s=unicodedata.normalize('NFKD',s or '').encode('ascii','ignore').decode().lower()
    s=re.sub(r'\b(city|of|de|el|al)\b','',s); return re.sub(r'[^a-z]','',s)
def dist(a,b):
    la1,lo1,la2,lo2=map(math.radians,(a[0],a[1],b[0],b[1]))
    h=math.sin((la2-la1)/2)**2+math.cos(la1)*math.cos(la2)*math.sin((lo2-lo1)/2)**2
    return 12742*math.asin(min(1,math.sqrt(h)))
gn=[dict(name=c['name'],cc=c['country'],lat=c['lat'],lon=c['lon'],pop=c['pop'],rank=RANK.get(c['fc'],3),ne=None)
    for c in atc if c.get('pop',0)>500000 and c['fc'] not in BAD]
# for NE matching also allow smaller gn places (city proper <500k but NE metro >500k)
gnsmall=[dict(name=c['name'],cc=c['country'],lat=c['lat'],lon=c['lon'],pop=c.get('pop',0),rank=RANK.get(c['fc'],3),ne=None)
    for c in atc if 100000<=c.get('pop',0)<=500000 and c['fc'] not in BAD]
out=list(gn); added=0; matched_small=0
nebig=[p for p in ne if (p.get('pop_max') or 0)>500000]
nebig.sort(key=lambda p:-p['pop_max'])
def cand(p):
    cc=p['iso_a2'] if p['iso_a2'] not in ('-99',None) else None
    return (p['latitude'],p['longitude']),cc
unmatched=[]
for p in nebig:  # pass 1: name matches
    pt,cc=cand(p)
    names={norm(p['name']),norm(p['nameascii'])}|{norm(x) for x in (p.get('namealt') or '').split('|') if x}
    names.discard('')
    best=None
    for pool in (out,gnsmall):
        for o in pool:
            if cc and o['cc']!=cc: continue
            if o['ne'] is not None or norm(o['name']) not in names: continue
            d=dist(pt,(o['lat'],o['lon']))
            if d<40 and (best is None or d<best[0]): best=(d,o,pool)
        if best: break
    if best:
        o=best[1]
        if best[2] is gnsmall: out.append(o); gnsmall.remove(o); matched_small+=1
        o['pop']=max(o['pop'],p['pop_max']); o['ne']=p['nameascii']
    else: unmatched.append(p)
for p in unmatched:  # pass 2: location-only to a not-yet-matched big gn place
    pt,cc=cand(p); best=None
    for o in out:
        if (cc and o['cc']!=cc) or o['ne'] is not None: continue
        d=dist(pt,(o['lat'],o['lon']))
        if d<15 and (best is None or (o['rank'],d)<best[0]): best=((o['rank'],d),o)
    if best:
        o=best[1]; o['pop']=max(o['pop'],p['pop_max']); o['ne']=p['nameascii']
        print('locmatch',p['nameascii'],'->',o['name'],file=sys.stderr)
    else:
        nm=p['name']
        try: nm.encode('latin-1')
        except UnicodeEncodeError: nm=p['nameascii']
        out.append(dict(name=nm,cc=cc or p['adm0_a3'],lat=pt[0],lon=pt[1],pop=p['pop_max'],rank=1,ne=p['nameascii'],adm0=p['adm0name']))
        added+=1; print('NEadd',nm,cc,p['pop_max'],file=sys.stderr)
out.sort(key=lambda o:(o['ne'] is None,-o['pop']))
keep=[]
for o in out:
    near=[k for k in keep if k['cc']==o['cc'] and dist((o['lat'],o['lon']),(k['lat'],k['lon']))<(8 if o['ne'] else 15)]
    if near:
        print('drop',o['name'],o['cc'],o['pop'],'<-',near[0]['name'],near[0]['pop'],file=sys.stderr); continue
    keep.append(o)
keep.sort(key=lambda o:-o['pop'])
FIX={'Köln':'Cologne','Nürnberg':'Nuremberg','Göteborg':'Gothenburg','Panamá':'Panama City','Juárez':'Ciudad Juárez','León de los Aldama':'León','Santiago de Querétaro':'Querétaro','Acapulco de Juárez':'Acapulco','Puyang Chengguanzhen':'Puyang','Québec':'Quebec City','Zürich':'Zurich','Thessaloníki':'Thessaloniki','Ürümqi':'Urumqi','Düsseldorf':'Düsseldorf','Ta’if':'Taif','Mecca':'Mecca','Sevilla':'Seville','Tongshan':'Xuzhou','Banqiao':'New Taipei','Ulan Bator':'Ulaanbaatar','Kryvyi Rih':'Kryvyi Rih','Fès':'Fez','Liège':'Liège','Jaboatão':'Jaboatão dos Guararapes','Saarbrücken':'Saarbrücken','Cochin':'Kochi','San Miguel de Tucumán':'Tucumán','Al Ḩudaydah':'Al Hudaydah'}
TR=str.maketrans({'Ł':'L','ł':'l','ı':'i','İ':'I','’':"'",'‘':"'",'ʼ':"'",'Đ':'D','đ':'d','ø':'o','Ø':'O'})
def clean(n):
    n=FIX.get(n,n)
    if n.endswith('-si'): n=n[:-3]
    try: n.encode('latin-1')
    except UnicodeEncodeError:
        n=unicodedata.normalize('NFKD',n.translate(TR)).encode('ascii','ignore').decode()
    return n.strip()
BOGUS=[('Puyang',29.457),('Gorakhpur',29.448),('Natal',-6.984),('Changzhi',35.209)]
keep=[o for o in keep if o['name']!='Amaravati' and not any(o['name'].startswith(n) and abs(o['lat']-la)<0.01 for n,la in BOGUS)]
for o in keep: o['name']=clean(o['name'])
res=[dict(name=o['name'],country=cc2name.get(o['cc'],o.get('adm0',o['cc'])),cc=o['cc'],lat=round(o['lat'],3),lon=round(o['lon'],3),pop=int(o['pop'])) for o in keep]
print('NE-only added',added,'small gn matched',matched_small,'total',len(res),file=sys.stderr)
json.dump(res,open(sys.argv[1],'w'),ensure_ascii=False,separators=(',',':'))
