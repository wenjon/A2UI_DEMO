from PIL import Image
im=Image.open(r"D:\Ai\A2UI\inventory\hmi-demo\png\screens\hmi-2d-screen.png").convert("RGB")
print(im.size)
im.resize((1920,1200)).save(r"D:\Ai\A2UI\inventory\hmi-demo\_cmp2-ref.png")
