from PIL import Image
import colorsys
ref = Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp-ref.png").convert("RGB")
demo = Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp-demo.png").convert("RGB")

def route_stats(im, box):
    px = im.crop(box)
    w,h = px.size
    data = px.load()
    buckets = {}
    total = 0
    for y in range(h):
        for x in range(w):
            r,g,b = data[x,y]
            mx,mn = max(r,g,b), min(r,g,b)
            if mx-mn > 60 and mx > 150:
                hue = int(colorsys.rgb_to_hsv(r/255,g/255,b/255)[0]*360)
                key = hue//15*15
                buckets[key] = buckets.get(key,0)+1
                total += 1
    return total, sorted(buckets.items(), key=lambda kv:-kv[1])[:6]

box=(800,250,1650,1000)
print("ref route", route_stats(ref, box))
print("demo route", route_stats(demo, box))

def avg(im, box):
    px = im.crop(box); w,h=px.size; d=px.load()
    s=[0,0,0]; n=0
    for y in range(h):
        for x in range(w):
            r,g,b=d[x,y]
            s[0]+=r; s[1]+=g; s[2]+=b; n+=1
    return tuple(round(v/n,1) for v in s)
for name,box in [("nav",(150,140,520,300)),("speed",(125,455,215,545)),("roi",(150,345,560,410)),("status",(120,30,545,79))]:
    print(name, "ref", avg(ref,box), "demo", avg(demo,box))

# route pixel exact samples at points found by scanning a horizontal line
for y in (300,360,420,500,600,700,780,830):
    row=[]
    for x in range(900,1600,20):
        r,g,b=ref.getpixel((x,y))
        if max(r,g,b)-min(r,g,b)>70 and max(r,g,b)>170:
            row.append((x,(r,g,b),demo.getpixel((x,y))))
    if row:
        print(y, row[:6])
