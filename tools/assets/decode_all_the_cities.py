import sys, json
data=open(sys.argv[1],'rb').read()
pos=0
def varint():
    global pos
    r=0;s=0
    while True:
        b=data[pos];pos+=1
        r|=(b&0x7f)<<s;s+=7
        if b<0x80: return r
def zz(v): return (v>>1)^-(v&1)
out=[];lastLat=lastLon=0
while pos<len(data):
    ln=varint();end=pos+ln;c={}
    while pos<end:
        key=varint();tag=key>>3;wt=key&7
        if wt==2:
            l=varint();v=data[pos:pos+l].decode('utf-8');pos+=l
            c[{2:'name',3:'country',4:'altCountry',5:'muni',6:'muniSub',7:'fc',8:'admin'}.get(tag,str(tag))]=v
        else:
            v=varint()
            if tag==1:c['id']=zz(v)
            elif tag==9:c['pop']=v
            elif tag==10:lastLon+=zz(v);c['lon']=lastLon/1e5
            elif tag==11:lastLat+=zz(v);c['lat']=lastLat/1e5
    out.append(c)
json.dump(out,open(sys.argv[2],'w'),ensure_ascii=False)
print(len(out))
