"""版面骨架（genre recipes）：12 种骨架覆盖参考库里全部 73 个屏幕。

这一层的意义：**补场景不写代码**。任何新屏幕只要在 `screens.json` 里登记
`genre` 和示例数据，就能被这里的一种骨架画出来；需要新骨架时才动代码。

每个 recipe 返回一个 `families.py` 风格的 fam 字典，直接交给
`inventory/units/assemble.py` 编译成 A2UI v0.9 消息（和六族页面同一条生产线、
同一套配色与断言）。
"""
import sys
from pathlib import Path

UNITS = Path(__file__).resolve().parent.parent / "units"
sys.path.insert(0, str(UNITS))

from families import ACCENT, ACCENT2, SUB, TEXT, WARN, hot, label, text  # noqa: E402

BG = "#070C14"
CARD = "#0F1726"
CARD_HI = "#12203A"
LINE = "rgba(120,160,255,0.20)"

DOCK = ["车辆", "空调", "座椅", "媒体", "电话"]


def panel(x, y, w, h, fill=CARD, radius=20, border=None):
    item = dict(kind="panel", x=x, y=y, width=w, height=h, fill=fill, radius=radius)
    if border:
        item["border"] = border
    return item


def shell(screen, data):
    """所有屏幕共用的外壳：底板 + 状态栏 + 标题区 + 底部车控栏。"""
    items = [
        panel(0, 0, 1920, 1200, fill=BG, radius=0),
        # 状态栏
        text(72, 26, 26, txt=data.get("clock", "10:21"), font="num"),
        text(1560, 26, 20, txt=data.get("status", "5G · 84%"), color=SUB, align="right",
             font="num", bold=False, width=280),
        # 标题区
        text(72, 86, 46, txt=data.get("title", screen["name"])),
        text(72, 148, 22, txt=data.get("subtitle", screen["genre"].upper() + " · 1920×1200"),
             color=SUB, bold=False),
        text(1528, 126, 20, txt=data.get("tag", "驻车" if screen["parked_only"] else "行车可用"),
             color=SUB, align="right", bold=False, width=320),
        label(1636, 60, 200, 56, "×", 30, color=SUB),
        hot(1636, 60, 200, 56, "close_screen", "关闭"),
    ]
    # 底部车控栏
    for i, name in enumerate(DOCK):
        x = 120 + i * 300
        items.append(panel(x, 1108, 240, 64, fill=CARD, radius=32))
        items.append(label(x, 1108, 240, 64, name, 22))
        items.append(hot(x, 1108, 240, 64, f"open_{i}", name))
    return items


# ---------------------------------------------------------------- 12 种骨架

def hero(screen, data):
    """整屏大状态：主视觉 + 大数值 + 一句状态 + 两个操作。"""
    items = shell(screen, data)
    items += [
        panel(360, 220, 1200, 520, fill=CARD_HI, radius=32, border=LINE),
        panel(560, 268, 800, 300, fill="rgba(54,224,200,0.10)", radius=24, border="rgba(54,224,200,0.35)"),
        label(560, 300, 800, 120, data.get("hero_icon", "◍"), 96, color=ACCENT),
        label(360, 590, 1200, 120, data["hero_value"], 110, color=TEXT, font="num"),
        label(360, 700, 1200, 60, data["hero_caption"], 26, color=SUB),
    ]
    x = 600
    for caption, action in data["actions"][:2]:
        items.append(panel(x, 820, 320, 72, fill="rgba(54,224,200,0.16)" if x == 600 else CARD,
                           radius=36, border="rgba(54,224,200,0.4)" if x == 600 else None))
        items.append(label(x, 820, 320, 72, caption, 24))
        items.append(hot(x, 820, 320, 72, action, caption))
        x += 380
    for i, (k, v) in enumerate(data["stats"][:3]):
        x = 360 + i * 400
        items += [panel(x, 940, 360, 110, fill=CARD, radius=18),
                  text(x + 24, 956, 18, txt=k, color=SUB, bold=False),
                  text(x + 24, 992, 34, txt=v, font="num")]
    return items


def control(screen, data):
    """控制面板：左侧示意图 + 右侧控件矩阵（每格标题/数值/加减）。"""
    items = shell(screen, data)
    items += [
        panel(80, 220, 720, 560, fill=CARD_HI, radius=28, border=LINE),
        label(80, 380, 720, 120, data.get("hero_icon", "▤"), 120, color="rgba(120,160,255,0.5)"),
        label(80, 540, 720, 60, data.get("hero_caption", "示意图"), 24, color=SUB),
        text(80, 800, 20, txt="当前区域", color=SUB, bold=False),
        text(80, 832, 32, txt=data["zone"]),
    ]
    for i, (k, v, unit) in enumerate(data["tiles"][:6]):
        x = 860 + (i % 2) * 500
        y = 220 + (i // 2) * 190
        items += [
            panel(x, y, 460, 170, fill=CARD, radius=22),
            text(x + 28, y + 22, 20, txt=k, color=SUB, bold=False),
            text(x + 28, y + 56, 44, txt=v, font="num"),
            text(x + 28 + 120, y + 72, 20, txt=unit, color=SUB, bold=False),
            panel(x + 300, y + 60, 60, 56, fill="rgba(255,255,255,0.06)", radius=28),
            label(x + 300, y + 60, 60, 56, "−", 28),
            hot(x + 300, y + 60, 60, 56, f"dec_{i}", k + "减"),
            panel(x + 372, y + 60, 60, 56, fill="rgba(54,224,200,0.16)", radius=28),
            label(x + 372, y + 60, 60, 56, "+", 28),
            hot(x + 372, y + 60, 60, 56, f"inc_{i}", k + "加"),
        ]
    items.append(text(80, 900, 20, txt="预设", color=SUB, bold=False))
    x = 80
    for caption, action in data["actions"][:4]:
        items += [panel(x, 940, 260, 64, fill=CARD, radius=32),
                  label(x, 940, 260, 64, caption, 22),
                  hot(x, 940, 260, 64, action, caption)]
        x += 300
    return items


def picker(screen, data):
    """选择器：左侧预览 + 右侧一排可选值（含选中态）。"""
    items = shell(screen, data)
    items += [
        panel(80, 220, 700, 560, fill=CARD_HI, radius=28, border=LINE),
        panel(200, 320, 460, 360, fill=data.get("preview_fill", "rgba(140,110,255,0.35)"), radius=24),
        label(80, 640, 700, 60, data["preview_caption"], 24, color=SUB),
    ]
    for i, (caption, active) in enumerate(data["options"][:6]):
        y = 220 + i * 92
        items += [
            panel(840, y, 1000, 80, fill="rgba(54,224,200,0.12)" if active else CARD,
                  radius=20, border="rgba(54,224,200,0.4)" if active else None),
            label(872, y, 320, 80, caption, 24, color=ACCENT if active else TEXT),
            label(1600, y, 200, 80, "已选" if active else "", 20, color=ACCENT),
            hot(840, y, 1000, 80, f"pick_{i}", caption),
        ]
    items += [panel(840, 800, 480, 72, fill="rgba(54,224,200,0.16)", radius=36,
                    border="rgba(54,224,200,0.4)"),
              label(840, 800, 480, 72, data["actions"][0][0], 24),
              hot(840, 800, 480, 72, data["actions"][0][1], data["actions"][0][0])]
    return items


def map_genre(screen, data):
    """地图打底 + 浮动卡片。地图本身用色块与网格线示意（真实地图由 HmiScreen 铺底）。"""
    items = shell(screen, data)
    items.append(panel(0, 200, 1920, 880, fill="#0A1420", radius=0))
    for i in range(1, 8):
        items.append(panel(0, 200 + i * 110, 1920, 2, fill="rgba(120,170,240,0.10)", radius=0))
    for i in range(1, 10):
        items.append(panel(i * 200, 200, 2, 880, fill="rgba(120,170,240,0.08)", radius=0))
    items.append(panel(700, 520, 6, 420, fill="rgba(255,180,84,0.85)", radius=3))
    items += [
        panel(80, 232, 520, 220, fill="rgba(8,16,32,0.92)", radius=24, border=LINE),
        text(108, 252, 20, txt=data["card_title"], color=SUB, bold=False),
        text(108, 288, 44, txt=data["card_value"], font="num"),
        text(108, 356, 22, txt=data["card_sub"], color=SUB, bold=False),
    ]
    for i, (k, v) in enumerate(data["stats"][:3]):
        x = 80 + i * 300
        items += [panel(x, 940, 280, 100, fill="rgba(8,16,32,0.9)", radius=18),
                  text(x + 20, 954, 18, txt=k, color=SUB, bold=False),
                  text(x + 20, 986, 32, txt=v, font="num")]
    x = 1440
    for caption, action in data["actions"][:2]:
        items += [panel(x, 240, 200, 56, fill=CARD, radius=28),
                  label(x, 240, 200, 56, caption, 20),
                  hot(x, 240, 200, 56, action, caption)]
        x += 220
    return items


def map_charging(screen, data):
    """充电地图：地图打底 + 充电桩点位 + 左侧站点卡 + 底部指标。

    这是 `map` 骨架的**变体**（同 genre、不同 layout），不是第 13 个骨架——
    槽位和交互模式跟地图一致，只是多一层点位、少一层转向指引。
    """
    items = shell(screen, data)
    items.append(panel(0, 200, 1920, 880, fill="#0A1420", radius=0))
    for i in range(1, 8):
        items.append(panel(0, 200 + i * 110, 1920, 2, fill="rgba(120,170,240,0.10)", radius=0))
    for i in range(1, 10):
        items.append(panel(i * 200, 200, 2, 880, fill="rgba(120,170,240,0.08)", radius=0))
    # 桩位点：圆点 + 空闲数气泡
    for name, x, y, free, active in data.get("pins", [])[:6]:
        fill = "rgba(54,224,200,0.95)" if active else "rgba(160,190,255,0.75)"
        items += [
            panel(x - 14, y - 14, 28, 28, fill=fill, radius=14),
            panel(x + 22, y - 26, 96, 44, fill="rgba(8,16,32,0.92)", radius=22,
                  border="rgba(54,224,200,0.45)" if active else None),
            label(x + 22, y - 26, 96, 44, free, 20, color=ACCENT if active else TEXT),
            hot(x - 24, y - 30, 170, 60, f"pin_{name}", name),
        ]
    items += [
        panel(80, 232, 520, 240, fill="rgba(8,16,32,0.92)", radius=24, border=LINE),
        text(108, 252, 20, txt=data["card_title"], color=SUB, bold=False),
        text(108, 288, 44, txt=data["card_value"], font="num"),
        text(108, 356, 22, txt=data["card_sub"], color=SUB, bold=False),
        panel(108, 396, 200, 52, fill="rgba(54,224,200,0.16)", radius=26),
        label(108, 396, 200, 52, "空闲优先", 20),
        hot(108, 396, 200, 52, "sort_free", "空闲优先"),
    ]
    for i, (k, v) in enumerate(data["stats"][:3]):
        x = 80 + i * 300
        items += [panel(x, 940, 280, 100, fill="rgba(8,16,32,0.9)", radius=18),
                  text(x + 20, 954, 18, txt=k, color=SUB, bold=False),
                  text(x + 20, 986, 32, txt=v, font="num")]
    x = 1440
    for caption, action in data["actions"][:2]:
        items += [panel(x, 240, 200, 56, fill=CARD, radius=28),
                  label(x, 240, 200, 56, caption, 20),
                  hot(x, 240, 200, 56, action, caption)]
        x += 220
    return items


# layout 级变体：genre 不变，只在 build_fam 里按 layout 分派
LAYOUT_RECIPES = {
    "charging-map": map_charging,
}


def camera(screen, data):
    """影像打底 + 四角框 + 操作条。"""
    items = shell(screen, data)
    items += [panel(60, 220, 1800, 840, fill="#040A12", radius=20, border=LINE)]
    corners = [(60, 220, 1, 1), (1860, 220, -1, 1), (60, 1060, 1, -1), (1860, 1060, -1, -1)]
    for x, y, sx, sy in corners:
        items.append(panel(x if sx > 0 else x - 120, y if sy > 0 else y - 4, 120, 4,
                           fill="rgba(54,224,200,0.7)", radius=2))
        items.append(panel(x if sx > 0 else x - 4, y if sy > 0 else y - 120, 4, 120,
                           fill="rgba(54,224,200,0.7)", radius=2))
    items += [
        panel(700, 480, 520, 320, fill="rgba(30,60,110,0.35)", radius=16),
        label(700, 600, 520, 60, data["hero_value"], 44, color=ACCENT),
        label(700, 660, 520, 40, data["hero_caption"], 22, color=SUB),
    ]
    x = 120
    for caption, action in data["actions"][:4]:
        items += [panel(x, 960, 260, 64, fill=CARD, radius=32),
                  label(x, 960, 260, 64, caption, 22),
                  hot(x, 960, 260, 64, action, caption)]
        x += 300
    return items


def list_detail(screen, data):
    """左列表 + 右详情。"""
    items = shell(screen, data)
    items.append(text(80, 216, 22, txt=data["list_title"], color=SUB, bold=False))
    for i, (caption, sub, active) in enumerate(data["rows"][:5]):
        y = 256 + i * 148
        items += [
            panel(80, y, 880, 132, fill="rgba(54,224,200,0.10)" if active else CARD,
                  radius=20, border="rgba(54,224,200,0.35)" if active else None),
            text(108, y + 24, 28, txt=caption),
            text(108, y + 68, 20, txt=sub, color=SUB, bold=False),
            text(860, y + 44, 26, txt=("›"), color=SUB, align="right", bold=False, width=60),
            hot(80, y, 880, 132, f"row_{i}", caption),
        ]
    items += [
        panel(1000, 216, 840, 700, fill=CARD_HI, radius=24, border=LINE),
        text(1036, 248, 24, txt=data["detail_title"], color=SUB, bold=False),
        text(1036, 292, 44, txt=data["detail_value"]),
        text(1036, 360, 22, txt=data["detail_sub"], color=SUB, bold=False),
    ]
    for i, (k, v) in enumerate(data["stats"][:3]):
        items += [text(1036, 440 + i * 96, 20, txt=k, color=SUB, bold=False),
                  text(1036, 470 + i * 96, 32, txt=v, font="num")]
    x = 1036
    for caption, action in data["actions"][:2]:
        items += [panel(x, 800, 340, 64, fill="rgba(54,224,200,0.16)", radius=32),
                  label(x, 800, 340, 64, caption, 22),
                  hot(x, 800, 340, 64, action, caption)]
        x += 380
    return items


def timeline(screen, data):
    """曲线/时间轴 + 数值头。"""
    items = shell(screen, data)
    items += [
        panel(80, 220, 1760, 480, fill=CARD, radius=24, border=LINE),
        text(112, 248, 20, txt=data["chart_title"], color=SUB, bold=False),
    ]
    points = data.get("points", [[240, 90], [420, 60], [600, 130], [780, 40], [960, 110], [1140, 70]])
    base_y = 620
    for i in range(len(points) - 1):
        x1, h1 = points[i]
        x2, h2 = points[i + 1]
        steps = 8
        for s in range(steps):
            t = s / steps
            y = base_y - (h1 + (h2 - h1) * t)
            items.append(panel(int(x1 + (x2 - x1) * t), int(y), 10, 10,
                               fill="rgba(54,224,200,0.75)", radius=5))
    for i, (x, h) in enumerate(points):
        items += [panel(x - 6, base_y - h - 6, 24, 24, fill=ACCENT, radius=12),
                  text(x - 40, base_y + 20, 18, txt=data["axis"][i] if i < len(data["axis"]) else "",
                       color=SUB, bold=False, align="center", width=120)]
    for i, (k, v) in enumerate(data["stats"][:3]):
        x = 80 + i * 600
        items += [panel(x, 760, 560, 200, fill=CARD, radius=22),
                  text(x + 28, 788, 20, txt=k, color=SUB, bold=False),
                  text(x + 28, 826, 56, txt=v, font="num")]
    return items


def hud(screen, data):
    """仪表式：中央大数值 + 周边小指标。"""
    items = shell(screen, data)
    items += [
        panel(660, 216, 600, 600, fill=CARD_HI, radius=300, border="rgba(54,224,200,0.35)"),
        panel(720, 276, 480, 480, fill="rgba(54,224,200,0.06)", radius=240),
        label(660, 420, 600, 160, data["hero_value"], 150, font="num"),
        label(660, 600, 600, 60, data["hero_caption"], 26, color=SUB),
    ]
    for i, (k, v) in enumerate(data["stats"][:4]):
        left = i % 2 == 0
        x = 160 if left else 1360
        y = 260 + (i // 2) * 240
        items += [panel(x, y, 400, 200, fill=CARD, radius=22),
                  text(x + 28, y + 26, 20, txt=k, color=SUB, bold=False),
                  text(x + 28, y + 64, 52, txt=v, font="num")]
    items += [panel(660, 860, 600, 120, fill=CARD, radius=20),
              text(692, 884, 20, txt=data["card_title"], color=SUB, bold=False),
              text(692, 916, 34, txt=data["card_value"], font="num")]
    return items


def settings(screen, data):
    """设置项列表：分组标题 + 行（开关/档位）。"""
    items = shell(screen, data)
    groups = data.get("groups", ["基础", "高级"])
    y = 220
    for gi, group in enumerate(groups[:2]):
        items.append(text(80, y, 22, txt=group, color=SUB, bold=False))
        y += 44
        for i, (caption, value, on) in enumerate(data["rows"][gi * 3:gi * 3 + 3]):
            items += [
                panel(80, y, 1760, 96, fill=CARD, radius=18),
                text(112, y + 32, 26, txt=caption),
                panel(1440, y + 18, 96, 56, fill="rgba(54,224,200,0.5)" if on else "rgba(255,255,255,0.12)",
                      radius=28),
                panel(1494 if on else 1444, y + 24, 44, 44, fill="#FFFFFF", radius=22),
                text(1330, y + 34, 22, txt=value, color=SUB, bold=False, align="right", width=90),
                hot(80, y, 1760, 96, f"setting_{gi}_{i}", caption),
            ]
            y += 112
        y += 20
    return items


def chat(screen, data):
    """对话流：气泡 + 候选指令 + 麦克风。"""
    items = shell(screen, data)
    for i, (who, line) in enumerate(data["bubbles"][:3]):
        me = who == "我"
        w = 760
        x = 1000 if me else 120
        y = 230 + i * 190
        items += [
            panel(x, y, w, 150, fill="rgba(54,224,200,0.14)" if me else CARD,
                  radius=24, border="rgba(54,224,200,0.3)" if me else None),
            text(x + 28, y + 24, 20, txt=who, color=ACCENT if me else SUB, bold=False),
            text(x + 28, y + 62, 30, txt=line),
        ]
    items.append(text(80, 800, 20, txt=data["list_title"], color=SUB, bold=False))
    x = 80
    for i, (caption, action) in enumerate(data["actions"][:3]):
        items += [panel(x, 844, 520, 64, fill=CARD, radius=32),
                  label(x, 844, 520, 64, caption, 22),
                  hot(x, 844, 520, 64, action, caption)]
        x += 560
    items += [panel(1380, 940, 320, 120, fill="rgba(54,224,200,0.18)", radius=60,
                    border="rgba(54,224,200,0.4)"),
              label(1380, 940, 320, 120, "🎙 按住说话", 28),
              hot(1380, 940, 320, 120, "push_to_talk", "按住说话")]
    return items


def grid(screen, data):
    """卡片/图标网格。"""
    items = shell(screen, data)
    items.append(text(80, 216, 22, txt=data["list_title"], color=SUB, bold=False))
    for i, (caption, sub) in enumerate(data["rows"][:8]):
        x = 80 + (i % 4) * 440
        y = 260 + (i // 4) * 300
        items += [
            panel(x, y, 400, 260, fill=CARD, radius=24, border=LINE),
            panel(x + 24, y + 24, 72, 72, fill="rgba(54,224,200,0.16)", radius=20),
            label(x + 24, y + 24, 72, 72, caption[:1], 32, color=ACCENT),
            text(x + 24, y + 120, 28, txt=caption),
            text(x + 24, y + 168, 20, txt=sub, color=SUB, bold=False),
            hot(x, y, 400, 260, f"tile_{i}", caption),
        ]
    return items


def imm(screen, data):
    """3D 车模：中央车身 + 热点。"""
    items = shell(screen, data)
    items += [
        panel(360, 220, 1200, 620, fill=CARD_HI, radius=32, border=LINE),
        panel(700, 360, 520, 300, fill="rgba(120,160,255,0.12)", radius=200,
              border="rgba(120,160,255,0.25)"),
        label(360, 560, 1200, 80, "◆ 3D 车模", 40, color="rgba(160,190,255,0.75)"),
        label(360, 660, 1200, 60, data["hero_caption"], 24, color=SUB),
    ]
    spots = [(520, 300, "前舱"), (1180, 300, "尾门"), (520, 700, "左后"), (1180, 700, "右后")]
    for x, y, caption in spots:
        items += [panel(x, y, 140, 56, fill=CARD, radius=28),
                  label(x, y, 140, 56, caption, 20),
                  hot(x, y, 140, 56, f"zone_{caption}", caption)]
    for i, (k, v) in enumerate(data["stats"][:3]):
        x = 360 + i * 400
        items += [panel(x, 880, 360, 120, fill=CARD, radius=20),
                  text(x + 24, 896, 18, txt=k, color=SUB, bold=False),
                  text(x + 24, 930, 34, txt=v, font="num")]
    return items


RECIPES = {
    "hero": hero,
    "control": control,
    "picker": picker,
    "map": map_genre,
    "camera": camera,
    "list": list_detail,
    "timeline": timeline,
    "hud": hud,
    "settings": settings,
    "chat": chat,
    "grid": grid,
    "imm": imm,
}


def build_fam(screen: dict, data: dict | None = None) -> dict:
    """屏幕 + 数据 → families.py 风格的 fam 字典（可直接 assemble.build）。"""
    data = data or sample_data(screen)
    genre = screen["genre"]
    if genre == "none":
        raise ValueError(f"{screen['name']} 不产出车机界面")
    recipe = LAYOUT_RECIPES.get(screen.get("layout") or "") or RECIPES.get(genre)
    if not recipe:
        raise KeyError(f"未登记的版面骨架：{genre}")
    returned = dict(
        key="lib-" + screen["key"],
        title=data.get("title", screen["name"]),
        subtitle=screen["name"],
        data=data,
        required=[],
        items=recipe(screen, data),
    )
    return returned


# ---------------------------------------------------------------- 示例数据
# 只按 genre 给默认值；屏幕特有的字（标题/数值）由 screens.json 的 data 覆盖。
# 这样新增屏幕不需要写代码，只需要填数据。

GENRE_DEFAULTS = {
    "hero": dict(hero_value="26.5°", hero_caption="主人在附近 · 车内保持舒适",
                 actions=[("立即开启", "start"), ("取消", "cancel")],
                 stats=[("剩余时间", "35 min"), ("空调", "保持 24°"), ("车门", "已上锁")]),
    "control": dict(hero_icon="▤", hero_caption="示意图", zone="主驾",
                    tiles=[("靠背", "118", "°"), ("坐垫", "510", "mm"), ("腿托", "已展开", ""),
                           ("加热", "2", "档"), ("通风", "1", "档"), ("按摩", "波浪", "")],
                    actions=[("一键复位", "reset"), ("记忆位置", "memory"),
                             ("零重力", "zero_g"), ("保存", "save")]),
    "picker": dict(preview_fill="rgba(140,110,255,0.35)", preview_caption="预览",
                   options=[("晨雾", True), ("暖阳", False), ("深空", False),
                            ("冰川", False), ("森林", False), ("自定义", False)],
                   actions=[("应用", "apply")]),
    "map": dict(card_title="导航中", card_value="268 米", card_sub="进入世纪大道西辅路",
                stats=[("剩余", "20 公里"), ("时间", "36 分钟"), ("车速", "63")],
                actions=[("路线", "route"), ("图层", "layers")]),
    "camera": dict(hero_value="正在泊入", hero_caption="继续行驶 0.5 m",
                   actions=[("切换视角", "view"), ("暂停", "pause"),
                            ("开始泊入", "start"), ("退出", "exit")]),
    "list": dict(list_title="列表", rows=[("中央商场停车场", "180 米 · 空位 12", True),
                                          ("老码头地下库", "420 米 · 空位 5", False),
                                          ("外滩观景停车库", "760 米 · 空位 3", False),
                                          ("世纪大道 P3", "910 米 · 满位", False),
                                          ("陆家嘴环路 P1", "1.2 公里 · 空位 8", False)],
                 detail_title="详情", detail_value="中央商场停车场",
                 detail_sub="世纪大道 88 号 · 步行 3 分钟",
                 stats=[("空位", "12"), ("收费", "8 元/时"), ("距离", "180 米")],
                 actions=[("导航前往", "navigate"), ("预约", "book")]),
    "timeline": dict(chart_title="近 7 天", axis=["一", "二", "三", "四", "五", "六"],
                     stats=[("平均值", "15.9 kWh"), ("最低", "11.2 kWh"), ("总计", "268 km")]),
    "hud": dict(hero_value="63", hero_caption="km/h · NOP 已激活",
                stats=[("续航", "420 公里"), ("挡位", "D"), ("限速", "80"), ("车道", "居中")],
                card_title="行程", card_value="126.4 公里"),
    "settings": dict(groups=["基础", "高级"],
                     rows=[("唤醒模式", "语音唤醒", True), ("连续对话", "开启", True),
                           ("可见即可说", "开启", False), ("音区识别", "四音区", True),
                           ("免唤醒指令", "已配置 6 条", False), ("个性语音包", "小憩", True)]),
    "chat": dict(bubbles=[("我", "打开主驾座椅通风"), ("NOMI", "已打开主驾通风，1 档"),
                          ("我", "再调高一点")],
                 list_title="你可以这样说", actions=[("座椅通风 2 档", "a1"), ("空调 24 度", "a2"),
                                              ("播放音乐", "a3")]),
    "grid": dict(list_title="全部应用", rows=[("音乐", "QQ 音乐 · 收藏"), ("导航", "高德地图"),
                                            ("视频", "爱奇艺"), ("电台", "NIO Radio"),
                                            ("场景", "快捷场景"), ("充电", "找桩"),
                                            ("设置", "系统"), ("应用", "更多")]),
    "imm": dict(hero_caption="点击车身区域查看", 
                stats=[("车门", "已上锁"), ("电量", "84%"), ("胎压", "正常")]),
}


def sample_data(screen: dict) -> dict:
    data = {
        "title": screen["name"],
        "subtitle": screen["name"],
        "clock": "10:21",
        "status": "5G · 84%",
        "tag": "驻车" if screen.get("parked_only") else "行车可用",
    }
    data.update(GENRE_DEFAULTS.get(screen["genre"], {}))
    data.update(screen.get("data") or {})
    return data
