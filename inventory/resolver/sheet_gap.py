"""把「以前没有版面的屏幕」出成接触表，证明补场景不用写代码。"""
import sys
from pathlib import Path

RESOLVER = Path(__file__).resolve().parent
sys.path.insert(0, str(RESOLVER))
sys.path.insert(0, str(RESOLVER.parent / "units"))

import assemble  # noqa: E402
import compile as compiler  # noqa: E402
from library import load_library  # noqa: E402

GAP = ["驾驶模式-列表", "氛围灯-色轮", "氛围灯-车模预览", "宠物-主界面",
       "充电-站点列表", "智驾-设置", "场景-快捷卡", "应用-图标网格", "音响-音效模式"]


def main():
    lib = load_library()
    by_name = {s["name"]: s for s in lib["screens"]}
    shots = RESOLVER / "shots"
    shots.mkdir(exist_ok=True)
    cells = []
    for name in GAP:
        screen = by_name[name]
        comp = compiler.compile_screen(screen)
        assert not comp["errors"], (name, comp["errors"])
        html = RESOLVER / "build" / f"gap-{screen['key']}.html"
        html.write_text(compiler.preview_html(comp), encoding="utf-8")
        png = shots / f"gap-{screen['key']}.png"
        assemble.shoot(html, png, 1920, 1200)
        cells.append((screen, png))
    grid = "".join(
        f'<div class="cell"><img src="{png.name}"><div class="cap">{s["genre"]} · {s["name"]}'
        f'（Excel {s["cards"]} 卡）</div></div>' for s, png in cells)
    sheet = f"""<!doctype html><meta charset="utf-8"><style>
html,body{{margin:0;background:#05080e;font-family:'Microsoft YaHei'}}
.grid{{display:grid;grid-template-columns:repeat(3,640px);gap:12px;padding:12px}}
.cell{{position:relative}} .cell img{{width:640px;height:400px;display:block;border-radius:10px}}
.cap{{position:absolute;left:10px;bottom:10px;color:#e8eef8;font-size:16px;
background:#0a1018cc;padding:4px 10px;border-radius:6px}}
</style><div class="grid">{grid}</div>"""
    html = shots / "gap.html"
    html.write_text(sheet, "utf-8")
    rows = (len(cells) + 2) // 3
    assemble.shoot(html, shots / "gap-sheet.png", 1968, 12 + rows * 412)
    print("sheet:", shots / "gap-sheet.png")


if __name__ == "__main__":
    main()
