import re, base64, io
from PIL import Image
svg = open(r"D:\Ai\A2UI\demo\public\hmi\backgrounds\map-city-3d.svg", encoding="utf-8").read()
m = re.search(r'href="data:image/png;base64,([^"]+)"', svg)
print("embedded png chars:", len(m.group(1)) if m else None)
raw = base64.b64decode(m.group(1))
im = Image.open(io.BytesIO(raw)); print(im.size, im.mode)
im.save(r"D:\Ai\A2UI\inventory\hmi-demo\_map-embed.png")
for p in [(1450,300),(1130,600),(960,790),(730,1080),(1405,362)]:
    print(p, im.convert("RGB").getpixel(p))
