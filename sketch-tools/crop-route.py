from PIL import Image
im = Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\png\screens\hmi-3d-screen.png")
print(im.size)
im.crop((1300,300,3000,1900)).resize((1360,1280)).save(r"D:\Ai\A2UI\inventory\hmi-demo\_crop-ref-route.png")
