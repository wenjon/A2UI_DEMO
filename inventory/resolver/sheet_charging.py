"""充电地图（map 变体）+ demo/bind 两种编译模式的实际出图对比。"""
import sys
from pathlib import Path

RESOLVER = Path(__file__).resolve().parent
sys.path.insert(0, str(RESOLVER))
sys.path.insert(0, str(RESOLVER.parent / "units"))

import assemble  # noqa: E402
import compile as compiler  # noqa: E402
from library import load_library  # noqa: E402

SHOTS = RESOLVER / "shots"


def shot(screen, mode, tag):
    comp = compiler.compile_screen(screen, mode=mode)
    assert not comp["errors"], (screen["name"], mode, comp["errors"])
    html = RESOLVER / "build" / f"cmp-{screen['key']}-{mode}.html"
    html.write_text(compiler.preview_html(comp), encoding="utf-8")
    png = SHOTS / f"cmp-{screen['key']}-{mode}.png"
    assemble.shoot(html, png, 1920, 1200)
    return png, comp


def main():
    SHOTS.mkdir(exist_ok=True)
    lib = load_library()
    by_name = {s["name"]: s for s in lib["screens"]}
    cells = []
    items = [("充电地图", "demo", "map 变体 · 充电地图（演示值）"),
             ("充电-主界面", "demo", "充电-主界面 · demo 模式（示例数字）"),
             ("充电-主界面", "bind", "充电-主界面 · bind 模式（数值走绑定，显示 —）")]
    for name, mode, cap in items:
        screen = by_name[name]
        png, comp = shot(screen, mode, name)
        cells.append((png, cap + f"<br>bound={len(comp['bound'])} errors={len(comp['errors'])}"))
    grid = "".join(f'<div class="cell"><img src="{png.name}"><div class="cap">{cap}</div></div>'
                   for png, cap in cells)
    sheet = f"""<!doctype html><meta charset="utf-8"><style>
html,body{{margin:0;background:#05080e;font-family:'Microsoft YaHei'}}
.grid{{display:grid;grid-template-columns:repeat(3,640px);gap:12px;padding:12px}}
.cell{{position:relative}} .cell img{{width:640px;height:400px;display:block;border-radius:10px}}
.cap{{position:absolute;left:10px;bottom:10px;right:10px;color:#e8eef8;font-size:15px;
background:#0a1018dd;padding:6px 10px;border-radius:6px;line-height:1.4}}
</style><div class="grid">{grid}</div>"""
    html = SHOTS / "charging-bind.html"
    html.write_text(sheet, "utf-8")
    out = SHOTS / "charging-bind.png"
    assemble.shoot(html, out, 1968, 424)
    print("sheet:", out)


if __name__ == "__main__":
    main()
