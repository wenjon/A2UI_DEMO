from PIL import Image
ref=Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp-ref.png").convert("RGB")
demo=Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp-demo.png").convert("RGB")
def runs(im,box,thr=150):
    x0,y0,x1,y1=box
    cols=[]
    px=im.load()
    for x in range(x0,x1):
        c=0
        for y in range(y0,y1):
            r,g,b=px[x,y]
            if r>thr and g>thr and b>thr: c+=1
        cols.append((x,c))
    out=[]; start=None
    for x,c in cols:
        if c>=1 and start is None: start=x
        elif c==0 and start is not None: out.append((start,x-1)); start=None
    if start is not None: out.append((start,x1-1))
    return out
print("route ref ", runs(ref,(120,350,565,405)))
print("route demo", runs(demo,(120,350,565,405)))
print("nav ref   ", runs(ref,(250,150,600,270)))
print("nav demo  ", runs(demo,(250,150,600,270)))
