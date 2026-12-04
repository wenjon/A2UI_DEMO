from PIL import Image
ref=Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp-ref.png").convert("RGB")
demo=Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp-demo.png").convert("RGB")
def greenruns(im,box):
    x0,y0,x1,y1=box; px=im.load(); cols=[]
    for x in range(x0,x1):
        c=sum(1 for y in range(y0,y1) if (lambda r,g,b: g>150 and b>110 and r<130)(*px[x,y]))
        cols.append((x,c))
    out=[]; s=None
    for x,c in cols:
        if c>=1 and s is None: s=x
        elif c==0 and s is not None: out.append((s,x-1)); s=None
    if s is not None: out.append((s,x1-1))
    return out
print("ref green ", greenruns(ref,(280,140,560,270)))
print("demo green", greenruns(demo,(280,140,560,270)))
