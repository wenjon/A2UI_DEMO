"""把编译好的屏幕截图成 PNG，并拼一张 12 骨架接触表（人眼验收用）。

    python render.py                 # 每种骨架各取一个代表屏幕
    python render.py --each          # 参考库里每个屏幕都截图
"""
import sys
from pathlib import Path

RESOLVER = Path(__file__).resolve().parent
sys.path.insert(0, str(RESOLVER))
sys.path.insert(0, str(RESOLVER.parent / "units"))

import assemble  # noqa: E402

BUILD = RESOLVER / "build"
SHOTS = RESOLVER / "shots"

# 每种骨架挑一个代表屏幕（用于接触表）
REPRESENTATIVE = {
    "hero": "宠物-主界面",
    "control": "座椅-调节",
    "picker": "氛围灯-色轮",
    "map": "导航-主界面",
    "camera": "泊车-360 影像",
    "list": "充电-站点列表",
    "timeline": "行程-能耗曲线",
    "hud": "仪表-主界面",
    "settings": "语音-设置",
    "chat": "语音-对话",
    "grid": "应用-图标网格",
    "imm": "车控-3D 车模",
}


def main():
    from library import load_library

    every = "--each" in sys.argv
    lib = load_library()
    by_name = {s["name"]: s for s in lib["screens"]}
    targets = list(by_name.values()) if every else [
        by_name[n] for n in REPRESENTATIVE.values() if n in by_name]

    SHOTS.mkdir(parents=True, exist_ok=True)
    cells = []
    for screen in targets:
        html = BUILD / f"{screen['key']}.html"
        if not html.exists():
            print(f"缺 html：{screen['name']}")
            continue
        png = SHOTS / f"{screen['key']}.png"
        assemble.shoot(html, png, 1920, 1200)
        if not every:
            cells.append((screen, png))
        print(f"shot {screen['name']}")

    if every:
        return
    grid = "".join(
        f'<div class="cell"><img src="{png.name}"><div class="cap">{screen["genre"]}'
        f' · {screen["name"]}</div></div>' for screen, png in cells)
    sheet = f"""<!doctype html><meta charset="utf-8"><style>
html,body{{margin:0;background:#05080e;font-family:'Microsoft YaHei'}}
.grid{{display:grid;grid-template-columns:repeat(3,640px);gap:12px;padding:12px}}
.cell{{position:relative}} .cell img{{width:640px;height:400px;display:block;border-radius:10px}}
.cap{{position:absolute;left:10px;bottom:10px;color:#e8eef8;font-size:16px;
background:#0a1018cc;padding:4px 10px;border-radius:6px}}
</style><div class="grid">{grid}</div>"""
    sheet_html = SHOTS / "genres.html"
    sheet_html.write_text(sheet, "utf-8")
    rows = (len(cells) + 2) // 3
    assemble.shoot(sheet_html, SHOTS / "genres.png", 1968, 12 + rows * 412)
    print("sheet:", SHOTS / "genres.png")


if __name__ == "__main__":
    main()
