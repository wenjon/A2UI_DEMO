"""Compare the MuMu screenshot against the desktop render of the same example."""
from PIL import Image, ImageStat, ImageChops

mumu = Image.open(r'D:\Ai\A2UI\.shots\hmi-mumu.png').convert('RGB')
desk = Image.open(r'D:\Ai\A2UI\.shots\hmi-42-1920.png').convert('RGB')
print('mumu', mumu.size, 'desk', desk.size)


def content_bounds(img):
    w, h = img.size
    px = img.load()
    step = max(1, h // 30)

    def col_black(x):
        return all(sum(px[x, y]) < 30 for y in range(0, h, step))

    left = 0
    while left < w - 1 and col_black(left):
        left += 1
    right = w - 1
    while right > left and col_black(right):
        right -= 1
    return left, right


def inner(img):
    left, right = content_bounds(img)
    return img.crop((left, 0, right + 1, img.size[1]))


print('mumu 内容左右边界', content_bounds(mumu), '-> 内容宽', content_bounds(mumu)[1] - content_bounds(mumu)[0] + 1)
print('desk 内容左右边界', content_bounds(desk))

a = inner(mumu)
b = inner(desk)
a = a.resize(b.size, Image.LANCZOS)
print('mumu 内容 mean', [round(v, 1) for v in ImageStat.Stat(a).mean])
print('desk 内容 mean', [round(v, 1) for v in ImageStat.Stat(b).mean])
diff = ImageStat.Stat(ImageChops.difference(a, b))
print('平均像素差', round(sum(diff.mean) / 3.0, 2), '/ 255')

mumu.save(r'D:\Ai\A2UI\.shots\hmi-mumu-crop.png')
