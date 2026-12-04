from PIL import Image
import statistics
im=Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp-ref.png").convert("RGB")
gx,gy,gw,gh=685.04,223.29,556.09,635.93
fx,fy=0.97908806324271036,-0.016182708970208515
tx,ty=-7.3105019899211143e-05,1.0216702649458669
dx,dy=tx-fx,ty-fy; den=dx*dx+dy*dy
bins={}; px=im.load()
for y in range(230,900):
    for x in range(660,1300):
        r,g,b=px[x,y]
        if b>150: continue
        mx,mn=max(r,g,b),min(r,g,b)
        if mx-mn<90 or mx<170: continue
        u=(x-gx)/gw; v=(y-gy)/gh
        t=((u-fx)*dx+(v-fy)*dy)/den
        if t<0.8 or t>1.05: continue
        k=round(t*40)/40
        bins.setdefault(k,[]).append((r,g,b))
for k in sorted(bins):
    arr=bins[k]
    if len(arr)<20: continue
    med=tuple(int(statistics.median([p[i] for p in arr])) for i in range(3))
    print(f"t={k:.3f} n={len(arr):4d} #{med[0]:02X}{med[1]:02X}{med[2]:02X}")
