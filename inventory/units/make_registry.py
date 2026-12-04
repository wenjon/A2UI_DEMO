"""把 units.json 转成端上素材注册表可吃的 hmi-units.json。

端上 registry 的条目字段与 hmi-registry.json 对齐：
key/name/group/kind/variant/src/rect/bleed/svg/childCount/text。
单元件是独立切片，rect 从 (0,0) 起，bleed 恒为 0；位置由 A2UI 组件的 x/y/width/height 覆盖。
"""
import json
from pathlib import Path

ROOT = Path(r"D:\Ai\A2UI")
units = json.loads((ROOT / "inventory" / "units" / "units.json").read_text("utf-8"))

assets = []
for u in units["units"]:
    assets.append(dict(
        key=u["key"], name=u["note"], group="units", kind=u["kind"], variant=None,
        src=f'/units/{u["file"]}', rect=dict(x=0, y=0, width=u["w"], height=u["h"]),
        bleed=dict(x=0, y=0), svg=dict(width=u["w"], height=u["h"], viewBox=None),
        childCount=0, text=None,
    ))

out = dict(catalogId="https://luckplusone.cfifa.com/a2ui/hmi/catalog.json",
           design=dict(width=1920, height=1200), assets=assets)
p = ROOT / "demo" / "shared" / "hmi-units.json"
p.write_text(json.dumps(out, ensure_ascii=False, indent=1), "utf-8")
print(json.dumps(dict(assets=len(assets), file=str(p)), ensure_ascii=False))
