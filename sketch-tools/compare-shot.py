"""Stack the untouched Sketch export above the A2UI render and report the pixel gap.

Usage: python sketch-tools/compare-shot.py <reference.png> <render.png> <out.png>
"""
import sys
from PIL import Image, ImageChops, ImageStat

ref_path, shot_path, out_path = sys.argv[1], sys.argv[2], sys.argv[3]
size = (1920, 1200)

ref = Image.open(ref_path).convert('RGB')
shot = Image.open(shot_path).convert('RGB')
if shot.size != size:
    shot = shot.resize(size, Image.LANCZOS)
if ref.size != size:
    ref = ref.resize(size, Image.LANCZOS)

gap = ImageChops.difference(ref, shot)
stat = ImageStat.Stat(gap)
mean = sum(stat.mean) / 3.0
wide = gap.resize((size[0] // 2, size[1] // 2), Image.LANCZOS)

rows, cols = 3, 1
canvas = Image.new('RGB', (size[0], size[1] * 2 + 24 + wide.size[1]), (12, 15, 20))
canvas.paste(ref, (0, 0))
canvas.paste(shot, (0, size[1] + 24))
canvas.paste(wide, (0, size[1] * 2 + 24 + 24))
canvas.save(out_path)

print(f'平均像素差 {mean:.2f} / 255，最大通道差 {max(stat.rms):.2f}')
print(f'拼图：上=Sketch 原稿  中=A2UI 渲染  下=差值放大（{out_path}）')
