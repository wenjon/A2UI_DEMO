"""生成六族界面可组装的单元件（结构件 SVG + 主视觉实拍切图）+ 接触表。

产出一律写到 inventory/units/ 下：
  structural/*.svg   结构件（矢量，无文字，文字由编译器叠加）
  hero/*.png         实拍切图（座椅示意图、3D 车模）
  units.json         单元登记（key/family/kind/file/w/h/slot/source/rect）
  sheet.html         接触表（供浏览器截图目检）
"""
import json
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(r"D:\Ai\A2UI")
UNITS = ROOT / "inventory" / "units"
SVG_DIR = UNITS / "structural"
HERO_DIR = UNITS / "hero"
LIB = ROOT / ".shots" / "carhmi" / "lib"

BG = "#0E1626"
BG2 = "#152238"
LINE = "#2B3A55"
TEXT = "#E8EEF8"
SUB = "#9FB0C8"
ACCENT = "#36E0C8"
ACCENT2 = "#4A8DFF"
WARN = "#FFB454"

def svg(w, h, body, extra=""):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
        f'viewBox="0 0 {w} {h}" {extra}>{body}</svg>'
    )

def rr(x, y, w, h, r, fill=BG, opacity=1.0, stroke=LINE, sw=1.5):
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" ry="{r}" '
            f'fill="{fill}" fill-opacity="{opacity}" stroke="{stroke}" stroke-width="{sw}"/>')

units = []

def emit(key, family, w, h, body, slot, note, kind="vector"):
    f = SVG_DIR / f"{key}.svg"
    f.write_text(svg(w, h, body), "utf-8")
    units.append(dict(key=key, family=family, kind=kind, file=f"structural/{key}.svg",
                      w=w, h=h, slot=slot, note=note))

# ---------- 基础 ----------
emit("panel-base", "base", 1440, 900,
     rr(0, 0, 1440, 900, 28, BG, 0.92) +
     '<rect x="0" y="0" width="1440" height="120" rx="28" fill="#111C2E" fill-opacity="0.9"/>'
     '<rect x="0" y="96" width="1440" height="24" fill="#111C2E" fill-opacity="0.9"/>',
     "panel", "整屏底板，顶部渐变标题区")
emit("header-bar", "base", 1440, 88,
     rr(24, 20, 1392, 52, 14, "#0B1422", 0.5, LINE, 1) +
     f'<circle cx="56" cy="46" r="10" fill="{ACCENT}"/>'
     f'<rect x="80" y="38" width="4" height="16" fill="{ACCENT}" opacity="0.8"/>',
     "header", "标题条：状态点 + 标题/副标题插槽")
emit("section-label", "base", 220, 32,
     f'<rect x="0" y="6" width="4" height="20" rx="2" fill="{ACCENT}"/>',
     "section", "分区标题前的强调竖条")
emit("divider", "base", 1200, 2, f'<rect width="1200" height="2" fill="{LINE}" opacity="0.7"/>',
     "section", "分隔线")

# ---------- 瓦片 ----------
def tile_body(active=False):
    stroke = ACCENT if active else LINE
    sw = 2.5 if active else 1.5
    glow = (f'<rect x="3" y="3" width="374" height="214" rx="18" fill="{ACCENT}" fill-opacity="0.08"/>'
            if active else "")
    return glow + rr(0, 0, 380, 220, 20, BG2, 0.95, stroke, sw) + \
        f'<circle cx="56" cy="60" r="28" fill="{ACCENT if active else ACCENT2}" fill-opacity="0.16"/>' + \
        f'<circle cx="56" cy="60" r="28" fill="none" stroke="{ACCENT if active else ACCENT2}" stroke-width="1.2" stroke-opacity="0.6"/>'

emit("tile", "base", 380, 220, tile_body(False), "tile", "功能瓦片（底 + 图标环），标题/数值由文字层叠加")
emit("tile-active", "base", 380, 220, tile_body(True), "tile", "选中态瓦片（强调描边 + 微光")
emit("tile-icon", "base", 72, 72,
     f'<circle cx="36" cy="36" r="34" fill="{ACCENT2}" fill-opacity="0.14"/>'
     f'<circle cx="36" cy="36" r="34" fill="none" stroke="{ACCENT2}" stroke-width="1.4"/>'
     f'<circle cx="36" cy="36" r="12" fill="none" stroke="{TEXT}" stroke-width="2" stroke-opacity="0.85"/>',
     "tile", "通用图标底座（圆环 + 占位图形）")
emit("stat-block", "base", 300, 120,
     rr(0, 0, 300, 120, 16, BG2, 0.9) +
     f'<rect x="20" y="20" width="3" height="28" fill="{ACCENT}" opacity="0.9"/>',
     "stat", "数字块：左强调条 + 标题/数值插槽")

# ---------- 列表 ----------
emit("list-row", "base", 900, 96,
     rr(0, 0, 900, 96, 14, BG2, 0.85) +
     '<rect x="0" y="94" width="900" height="2" fill="#0B1422" opacity="0.8"/>' +
     f'<circle cx="36" cy="48" r="6" fill="{ACCENT}"/>',
     "list", "列表行：时间轴圆点 + 主/副文案插槽")
emit("list-thumb", "base", 72, 72,
     rr(0, 0, 72, 72, 12, "#0B1422", 0.9) +
     f'<circle cx="36" cy="36" r="16" fill="none" stroke="{SUB}" stroke-width="1.4"/>'
     f'<path d="M12 44 L28 28 L44 44" fill="none" stroke="{SUB}" stroke-width="1.6"/>',
     "list", "记录缩略图底板（视频/照片占位）")
emit("timeline-item", "base", 900, 76,
     f'<circle cx="20" cy="38" r="7" fill="none" stroke="{ACCENT}" stroke-width="2"/>'
     f'<circle cx="20" cy="38" r="2.6" fill="{ACCENT}"/>'
     f'<rect x="34" y="37" width="2" height="39" fill="{LINE}" opacity="0.6"/>',
     "list", "时间轴节点（记录事件）")

# ---------- 控件 ----------
def seg(n, w, h=64):
    seg_w = w / n
    body = rr(0, 0, w, h, 32, "#0B1422", 0.9, LINE, 1.2)
    body += rr(6, 6, seg_w - 12, h - 12, 26, ACCENT2, 0.9, ACCENT2, 1)
    for i in range(1, n):
        x = seg_w * i
        body += f'<rect x="{x-0.8}" y="10" width="1.6" height="{h-20}" fill="{LINE}" opacity="0.5"/>'
    return body

for n, w in ((2, 320), (3, 480), (4, 640)):
    emit(f"seg-{n}", "base", w, 64, seg(n, w), "seg", f"{n} 段分段控件（首段选中态）")

for on in (True, False):
    key = "toggle-on" if on else "toggle-off"
    track = ACCENT if on else "#3A4A62"
    knob_x = 66 if on else 30
    emit(key, "base", 96, 48,
         f'<rect x="0" y="0" width="96" height="48" rx="24" fill="{track}" fill-opacity="{1 if on else 0.9}"/>'
         f'<circle cx="{knob_x}" cy="24" r="18" fill="#E8EEF8" fill-opacity="0.95"/>',
         "toggle", "开关打开态" if on else "开关关闭态")

emit("slider", "base", 420, 32,
     f'<rect x="0" y="13" width="420" height="6" rx="3" fill="#26374F"/>'
     f'<rect x="0" y="13" width="250" height="6" rx="3" fill="{ACCENT}" fill-opacity="0.9"/>' +
     f'<circle cx="250" cy="16" r="9" fill="{TEXT}" stroke="{ACCENT}" stroke-width="2"/>',
     "slider", "滑杆（已走 60% + 滑块）")
emit("knob", "base", 36, 36,
     f'<circle cx="18" cy="18" r="16" fill="{ACCENT}" fill-opacity="0.9"/>', "slider", "滑块")

emit("btn-primary", "base", 240, 64,
     rr(0, 0, 240, 64, 32, ACCENT2, 0.95, ACCENT2, 1.5), "action", "主按钮底（文字叠加）")
emit("btn-ghost", "base", 240, 64,
     rr(0, 0, 240, 64, 32, "#0B1422", 0.7, LINE, 1.6), "action", "次按钮底（文字叠加）")
emit("chip", "base", 120, 44,
     rr(0, 0, 120, 44, 22, BG2, 0.95, LINE, 1.2), "chip", "胶囊标签底")
emit("status-pill", "base", 140, 36,
     f'<rect x="0" y="0" width="140" height="36" rx="18" fill="{ACCENT}" fill-opacity="0.14" stroke="{ACCENT}" stroke-width="1"/>'
     f'<circle cx="20" cy="18" r="4" fill="{ACCENT}"/>',
     "status", "状态胶囊（录像中/已开启）")

# ---------- 流程 ----------
for on in (True, False):
    key = "step-node-on" if on else "step-node-off"
    c = ACCENT if on else "#3A4A62"
    fill = f'<circle cx="32" cy="32" r="28" fill="{c}" fill-opacity="{0.22 if on else 0.12}"/>'
    ring = f'<circle cx="32" cy="32" r="28" fill="none" stroke="{c}" stroke-width="{2.4 if on else 1.2}"/>'
    inner = (f'<circle cx="32" cy="32" r="9" fill="{c}"/>' if on else
             f'<circle cx="32" cy="32" r="7" fill="none" stroke="{c}" stroke-width="1.6"/>')
    emit(key, "swap", 64, 64, fill + ring + inner, "step", "流程节点：激活" if on else "流程节点：未到")
emit("step-line", "swap", 180, 4,
     f'<rect width="180" height="4" rx="2" fill="{LINE}"/>'
     f'<rect width="110" height="4" rx="2" fill="{ACCENT}" fill-opacity="0.8"/>', "step", "流程连接线（已走 60%）")

emit("battery-ring", "swap", 260, 260,
     f'<circle cx="130" cy="130" r="118" fill="none" stroke="#22324A" stroke-width="10"/>'
     f'<circle cx="130" cy="130" r="118" fill="none" stroke="{ACCENT}" stroke-width="10" '
     f'stroke-dasharray="513 741" stroke-linecap="round" transform="rotate(-90 130 130)"/>'
     f'<circle cx="130" cy="130" r="96" fill="#0B1422" fill-opacity="0.6"/>',
     "battery", "电量环（68% 弧段），中间数值由文字层叠加")

# ---------- 图表 ----------
grid = ""
for i in range(1, 6):
    y = 280 * i / 6
    grid += f'<rect x="0" y="{y:.0f}" width="760" height="1" fill="{LINE}" opacity="0.35"/>'
emit("chart-grid", "trip", 760, 280, grid, "chart", "图表网格（6 行）")

path = "M0 210 L76 196 L152 214 L228 168 L304 176 L380 140 L456 150 L532 112 L608 128 L684 96 L760 108"
area = (f'<path d="{path} L760 280 L0 280 Z" fill="{ACCENT2}" fill-opacity="0.26"/>'
        f'<path d="{path}" fill="none" stroke="{ACCENT2}" stroke-width="2.2"/>')
emit("spark-area", "trip", 760, 280, area, "chart", "能耗曲线（面积 + 折线）")
emit("bar-pair", "trip", 240, 120,
     f'<rect x="40" y="40" width="56" height="80" rx="6" fill="{ACCENT2}" fill-opacity="0.8"/>'
     f'<rect x="140" y="70" width="56" height="50" rx="6" fill="{ACCENT}" fill-opacity="0.8"/>',
     "chart", "双柱对比（本次/上次）")

# ---------- 语音 ----------
emit("voice-orb", "voice", 300, 300,
     f'<circle cx="150" cy="150" r="120" fill="{ACCENT2}" fill-opacity="0.06"/>'
     f'<circle cx="150" cy="150" r="96" fill="{ACCENT2}" fill-opacity="0.10" stroke="{ACCENT2}" stroke-width="1.2" stroke-opacity="0.5"/>'
     f'<circle cx="150" cy="150" r="66" fill="none" stroke="{ACCENT}" stroke-width="2" stroke-opacity="0.7"/>'
     f'<circle cx="150" cy="150" r="40" fill="{ACCENT}" fill-opacity="0.9"/>'
     f'<circle cx="150" cy="150" r="40" fill="none" stroke="#E8EEF8" stroke-width="2" stroke-opacity="0.5"/>',
     "voice", "声纹环（三层同心圆），中央为语音状态球")


# ---------- 屏幕底板（1920×1200，盖住地图层）----------
emit("screen-base", "base", 1920, 1200,
     '<rect width="1920" height="1200" fill="#0A1018"/>'
     '<rect x="0" y="0" width="1920" height="160" fill="#0D1726"/>'
     '<rect x="0" y="160" width="1920" height="2" fill="#22324A"/>'
     '<rect x="0" y="1136" width="1920" height="64" fill="#0D1726"/>'
     '<rect x="0" y="1134" width="1920" height="2" fill="#22324A"/>',
     "screen", "整屏底板：深色背景 + 顶栏 + 底栏，盖住 HmiScreen 自带地图")
# ---------- 主视觉实拍切图 ----------
HEROES = [
    ("hero-seat", "seat", "seat-main.jpg", (368, 204, 792, 450), "座椅 3D 示意（主驾视角）"),
    ("hero-vehicle", "space", "car-3d.jpg", (562, 212, 890, 348), "3D 车模（电池页渲染）"),
]

def crop(name, src, rect, family, note):
    im = Image.open(LIB / src).convert("RGB")
    box = rect
    out = im.crop(box)
    # 统一宽度 720，圆角遮罩在生图时做掉，避免端上看出硬边
    scale = 720 / out.width
    out = out.resize((720, int(out.height * scale)), Image.LANCZOS).convert("RGBA")
    mask = Image.new("L", out.size, 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, out.width - 1, out.height - 1], radius=28, fill=255)
    out.putalpha(mask)
    f = HERO_DIR / f"{name}.png"
    out.save(f, "PNG")
    units.append(dict(key=name, family=family, kind="photo", file=f"hero/{name}.png",
                      w=out.width, h=out.height, slot="hero", note=note,
                      source=src, rect=list(rect)))
    return out

for name, fam, src, rect, note in HEROES:
    crop(name, src, rect, fam, note)

# ---------- 常驻壳（状态栏 / 导航轨 / 底栏 / 地图底 / 当前页高亮）----------
emit("status-strip", "shell", 1920, 56,
     '<rect width="1920" height="56" fill="#0B1220"/>'
     '<rect x="0" y="55" width="1920" height="1" fill="#22324A"/>'
     f'<circle cx="34" cy="28" r="8" fill="{ACCENT}"/>'
     f'<circle cx="1804" cy="28" r="9" fill="none" stroke="{LINE}" stroke-width="1.5"/>'
     f'<circle cx="1846" cy="28" r="9" fill="none" stroke="{LINE}" stroke-width="1.5"/>',
     "shell", "状态栏底板：时间/挡位/温度由文字层填")

emit("nav-rail", "shell", 88, 1040,
     '<rect width="88" height="1040" fill="#0B1220"/>'
     '<rect x="87" y="0" width="1" height="1040" fill="#22324A"/>'
     + "".join(
         f'<circle cx="44" cy="{y}" r="20" fill="#0F1826" stroke="{LINE}" stroke-width="1"/>'
         for y in (90, 250, 410, 570, 730, 890)
     ),
     "shell", "左侧导航轨：6 个入口，当前页高亮由 nav-active 叠加")

emit("nav-active", "shell", 88, 64,
     f'<rect x="6" y="0" width="76" height="64" rx="16" fill="#123A3A" fill-opacity="0.9"/>'
     f'<rect x="6" y="0" width="76" height="64" rx="16" fill="none" stroke="{ACCENT}" stroke-width="1.5"/>'
     f'<rect x="0" y="20" width="3" height="24" rx="1.5" fill="{ACCENT}"/>',
     "shell", "当前页高亮：叠在导航轨对应槽位上")

emit("dock", "shell", 1920, 104,
     '<rect width="1920" height="104" fill="#0B1220"/>'
     '<rect x="0" y="0" width="1920" height="1" fill="#22324A"/>'
     + "".join(
         f'<rect x="{x}" y="28" width="120" height="48" rx="24" fill="#0F1826" stroke="{LINE}" stroke-width="1"/>'
         for x in (700, 840, 980, 1120)
     ),
     "shell", "底栏：4 个常驻入口，不随功能页变化")

emit("map-underlay", "shell", 1920, 1040,
     '<rect width="1920" height="1040" fill="#081019"/>'
     '<rect x="0" y="0" width="1920" height="1040" fill="url(#mapShade)"/>'
     + "".join(
         f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="#0C1826" rx="10"/>'
         for x, y, w, h in ((60, 120, 260, 180), (360, 80, 300, 220), (700, 140, 240, 160),
                            (120, 380, 220, 260), (420, 360, 300, 200), (760, 460, 260, 180),
                            (1000, 260, 240, 200), (1280, 120, 260, 220))
     )
     + "".join(
         f'<path d="{d}" fill="none" stroke="#13293F" stroke-width="{w}"/>'
         for d, w in (("M0 600 L1920 420", 26), ("M0 300 L1920 180", 14),
                      ("M520 0 L680 1040", 18), ("M1180 0 L1080 1040", 14),
                      ("M0 820 L1920 700", 18))
     )
     + f'<path d="M120 760 L420 700 L700 740 L980 640 L1260 600 L1520 520" fill="none" stroke="{ACCENT}" stroke-width="4" stroke-opacity="0.55"/>'
     + f'<circle cx="1260" cy="600" r="10" fill="{ACCENT}" fill-opacity="0.9"/>'
     + f'<circle cx="700" cy="740" r="7" fill="{ACCENT2}" fill-opacity="0.8"/>'
     + '<defs><radialGradient id="mapShade" cx="50%" cy="50%" r="75%">'
     '<stop offset="0%" stop-color="#0D1A2A" stop-opacity="0.85"/>'
     '<stop offset="100%" stop-color="#050A12" stop-opacity="0.95"/>'
     '</radialGradient></defs>',
     "shell", "地图底：暗色路网 + 一条高亮路线，供面板浮在上面")

UNITS.mkdir(parents=True, exist_ok=True)
(UNITS / "units.json").write_text(json.dumps(
    dict(version=1, canvas=dict(w=1920, h=1200), tokens=dict(bg=BG, line=LINE, text=TEXT,
                                                             sub=SUB, accent=ACCENT, accent2=ACCENT2),
         units=units), ensure_ascii=False, indent=1), "utf-8")


# ---------- 接触表 ----------
cells = []
for u in units:
    f = UNITS / u["file"]
    if u["kind"] == "vector":
        src = f.relative_to(UNITS).as_posix()
        cells.append(f'<div class="cell"><div class="pic"><div style="width:100%;height:180px;'
                     f'background:#0a1120;border:1px solid #1c2a40;border-radius:8px;overflow:hidden;display:flex;align-items:center;justify-content:center">'
                     f'<img src="{src}" style="max-width:100%;max-height:180px"></div></div>'
                     f'<div class="k">{u["key"]}</div><div class="m">{u["w"]}×{u["h"]} · {u["slot"]}</div></div>')
    else:
        src = f.relative_to(UNITS).as_posix()
        cells.append(f'<div class="cell"><div class="pic"><img src="{src}" style="max-width:100%;max-height:180px;border-radius:8px"></div>'
                     f'<div class="k">{u["key"]}</div><div class="m">{u["w"]}×{u["h"]} · photo</div></div>')

html = f"""<!doctype html><meta charset="utf-8"><style>
body{{margin:0;background:#060b14;font-family:'Microsoft YaHei',sans-serif;color:#dfe8f5}}
h1{{font-size:22px;margin:20px 24px 4px}} p{{margin:0 24px 16px;color:#8fa2bb;font-size:12px}}
.grid{{display:grid;grid-template-columns:repeat(5,1fr);gap:14px;padding:0 24px 28px}}
.cell{{background:#0b1422;border:1px solid #1c2a40;border-radius:12px;padding:10px}}
.pic{{height:190px;display:flex;align-items:center;justify-content:center;background:#08101c;border-radius:8px;overflow:hidden}}
.k{{margin-top:8px;font-size:13px;color:#e8eef8}} .m{{font-size:11px;color:#8fa2bb}}
</style><h1>六族界面单元件 · 接触表</h1><p>{len(units)} 件（结构件 SVG + 实拍切图 PNG）</p><div class="grid">{"".join(cells)}</div>"""
(UNITS / "sheet.html").write_text(html, "utf-8")
print(json.dumps(dict(units=len(units), vector=sum(1 for u in units if u["kind"] == "vector"),
                      photo=sum(1 for u in units if u["kind"] == "photo")), ensure_ascii=False))
