from PIL import Image
ref=Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp-ref.png").convert("RGB")
demo=Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp-demo.png").convert("RGB")
pts={
 "poi-blue":(1405,362),
 "teal-268":(330,180),
 "speed-blue":(172,495),
 "route-top":(1450,300),
 "route-mid":(1130,600),
 "route-low":(960,790),
 "route-start":(730,1080),
}
for k,(x,y) in pts.items():
    print(k, "ref", ref.getpixel((x,y)), "demo", demo.getpixel((x,y)))
