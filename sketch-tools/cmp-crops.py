from PIL import Image
ref=Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp-ref.png").convert("RGB")
demo=Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp-demo.png").convert("RGB")
boxes={"nav":(100,105,590,320),"routebar":(100,330,590,430),"speed":(100,440,240,570)}
for name,box in boxes.items():
    w=box[2]-box[0]; h=box[3]-box[1]
    out=Image.new("RGB",(w*2,h*2*2+8),(20,20,20))
    out.paste(ref.crop(box).resize((w*2,h*2),Image.LANCZOS),(0,0))
    out.paste(demo.crop(box).resize((w*2,h*2),Image.LANCZOS),(0,h*2+8))
    out.save(rf"D:\Ai\A2UI\inventory\hmi-demo\_cmp-{name}.png")
print("ok")
