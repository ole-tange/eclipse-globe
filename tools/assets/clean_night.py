import sys
from PIL import Image, ImageChops
src,dst=sys.argv[1],sys.argv[2]
im=Image.open(src).convert('RGB')
r,g,b=im.split()
# subtract the faint moonlit/blue base map; the city lights are warm (R>B)
fl=(15,17,31)
def f(ch,fv): return ch.point(lambda v: 0 if v<=fv else min(255,int(((v-fv)/(255-fv))**0.9*255+0.5)))
# suppress blue-dominant residue (ice / base): weight by warmness
r2,g2,b2=f(r,fl[0]),f(g,fl[1]),f(b,fl[2])
out=Image.merge('RGB',(r2,g2,b2))
# mask: where B much bigger than R in source (pure base), zero out
diff=ImageChops.subtract(b,r)  # b-r clipped
mask=diff.point(lambda v: 255 if v<22 else 0)
out=ImageChops.multiply(out,Image.merge('RGB',(mask,mask,mask)))
out.save(dst,quality=90,optimize=True,progressive=True)
