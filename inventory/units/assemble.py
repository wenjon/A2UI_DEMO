"""把六族版面编译成 A2UI v0.9 消息 + 预览图 + 覆盖率报告。

用法：python assemble.py
产出：
  demo/shared/families/<key>.json       A2UI 消息（createSurface / updateComponents / updateDataModel）
  inventory/units/preview/<key>.html    1:1 预览（浏览器渲染）
  inventory/units/preview/<key>.png     预览截图（Edge headless）
  inventory/units/preview/sheet.png     6 族接触表
  inventory/units/coverage.json         138 卡映射与断言结果
"""
import json
import subprocess
from pathlib import Path

from families import FAMILIES

import panels  # noqa: F401  注册五族面板态版面

ROOT = Path(r"D:\Ai\A2UI")
UNITS = ROOT / "inventory" / "units"
OUT = ROOT / "demo" / "shared" / "families"
PREVIEW = UNITS / "preview"
HMI_CATALOG = "https://luckplusone.cfifa.com/a2ui/hmi/catalog.json"
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
CANVAS = (1920, 1200)
MIN_HOT = 44

units = json.loads((UNITS / "units.json").read_text("utf-8"))
UNIT = {u["key"]: u for u in units["units"]}

errors = []
warnings = []


def check(cond, msg):
    if not cond:
        errors.append(msg)


def build(fam):
    comps = []
    ids = {}

    def add(comp):
        cid = f"{fam['key']}-{len(comps) + 1}"
        comp["id"] = cid
        ids[cid] = comp
        comps.append(comp)
        return cid

    children = []
    for item in fam["items"]:
        kind = item["kind"]
        if kind == "asset":
            u = UNIT.get(item["asset"])
            if not u:
                check(False, f"{fam['key']}: 缺单元件 {item['asset']}")
                continue
            w, h = item["width"], item["height"]
            check(0 <= item["x"] and item["x"] + w <= CANVAS[0] + 2, f"{fam['key']}: {item['asset']} 横向越界")
            check(0 <= item["y"] and item["y"] + h <= CANVAS[1] + 2, f"{fam['key']}: {item['asset']} 纵向越界")
            children.append(add(dict(component="HmiAsset", asset=item["asset"], variant="3d",
                                     x=item["x"], y=item["y"], width=w, height=h)))
        elif kind == "panel":
            w, h = item["width"], item["height"]
            check(0 <= item["x"] and item["x"] + w <= CANVAS[0] + 2, f"{fam['key']}: 面板横向越界")
            check(0 <= item["y"] and item["y"] + h <= CANVAS[1] + 2, f"{fam['key']}: 面板纵向越界")
            panel = dict(component="HmiPanel", variant="3d", x=item["x"], y=item["y"],
                         width=w, height=h, fill=item.get("fill", "#0B1220"),
                         radius=item.get("radius", 18))
            if item.get("border"):
                panel["border"] = item["border"]
            children.append(add(panel))
        elif kind == "text":
            comp = dict(component="HmiText", x=item["x"], y=item["y"], size=item["size"],
                        color=item["color"], align=item["align"], font=item["font"],
                        bold=item["bold"], variant="3d")
            if "text" in item:
                comp["text"] = item["text"]
            if "path" in item:
                comp["text"] = {"path": item["path"]}
            if "width" in item:
                comp["width"] = item["width"]
            if item["y"] + item["size"] * 1.4 > CANVAS[1]:
                warnings.append(f"{fam['key']}: 文本越底 {item.get('text', item.get('path'))}")
            children.append(add(comp))
        elif kind == "hotspot":
            check(item["width"] >= MIN_HOT and item["height"] >= MIN_HOT,
                  f"{fam['key']}: 热区过小 {item['label']} {item['width']}×{item['height']}")
            comp = dict(component="HmiHotspot", x=item["x"], y=item["y"],
                        width=item["width"], height=item["height"], variant="3d",
                        action={"event": {"name": item["action"], "context": {}}},
                        label=item["label"])
            if item.get("bind"):
                comp["bind"] = {"path": item["bind"]}
            children.append(add(comp))

    root = dict(id="root", component="HmiScreen", variant="3d", children=children,
                mapAssets=[], slots=[], assembly="panel")
    comps.insert(0, root)

    # 必需件断言
    used = {c.get("asset") for c in comps if c.get("component") == "HmiAsset"}
    for key in fam["required"]:
        check(key in used, f"{fam['key']}: 必需单元件未使用 {key}")

    surface = f"fam-{fam['key']}"
    messages = [
        {"version": "v0.9", "createSurface": {"surfaceId": surface, "catalogId": HMI_CATALOG, "sendDataModel": True}},
        {"version": "v0.9", "updateComponents": {"surfaceId": surface, "components": comps}},
        {"version": "v0.9", "updateDataModel": {"surfaceId": surface, "value": fam["data"]}},
    ]
    return messages, comps


def preview_page(fam, comps, scale=0.5):
    W, H = CANVAS
    parts = []
    for c in comps:
        comp = c.get("component")
        if comp == "HmiPanel":
            border = f'border:1px solid {c["border"]};' if c.get("border") else ""
            parts.append(f'<div style="position:absolute;left:{c["x"]}px;top:{c["y"]}px;'
                         f'width:{c["width"]}px;height:{c["height"]}px;background:{c["fill"]};'
                         f'border-radius:{c.get("radius", 18)}px;{border}"></div>')
        elif comp == "HmiAsset":
            u = UNIT[c["asset"]]
            parts.append(f'<img src="../{u["file"]}" style="position:absolute;left:{c["x"]}px;top:{c["y"]}px;'
                         f'width:{c["width"]}px;height:{c["height"]}px">')
        elif comp == "HmiText":
            txt = c["text"] if isinstance(c["text"], str) else resolve(fam["data"], c["text"]["path"])
            w = f'width:{c["width"]}px;' if c.get("width") else ""
            parts.append(f'<div style="position:absolute;left:{c["x"]}px;top:{c["y"]}px;{w}'
                         f'font-size:{c["size"]}px;line-height:{int(c["size"] * 1.3)}px;color:{c["color"]};'
                         f'text-align:{c["align"]};font-weight:{"600" if c["bold"] else "400"};'
                         f'font-family:{"Consolas,monospace" if c["font"] == "num" else "Microsoft YaHei,sans-serif"};'
                         f'white-space:nowrap">{txt}</div>')
    return f"""<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;background:#05080e}}
.stage{{position:relative;width:{W}px;height:{H}px;transform:scale({scale});transform-origin:top left;background:#0A1018;overflow:hidden}}
</style><div class="stage">"{"".join(parts)}"</div>"""


def resolve(data, path):
    cur = data
    for seg in path.strip("/").split("/"):
        if isinstance(cur, dict) and seg in cur:
            cur = cur[seg]
        else:
            return ""
    return cur


def shoot(html, png, w, h):
    profile = str(ROOT / ".tmp-fam-edge")
    cmd = [EDGE, "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
           f"--window-size={w},{h}", f"--user-data-dir={profile}", "--virtual-time-budget=2500",
           f"--screenshot={png}", "file:///" + str(html).replace("\\", "/")]
    subprocess.run(cmd, capture_output=True, text=True, errors="replace")




def main():
    # ---- 生成 ----
    OUT.mkdir(parents=True, exist_ok=True)
    PREVIEW.mkdir(parents=True, exist_ok=True)
    built = {}
    for key, fam in FAMILIES.items():
        messages, comps = build(fam)
        (OUT / f"{key}.json").write_text(json.dumps(messages, ensure_ascii=False, indent=1), "utf-8")
        page = PREVIEW / f"{key}.html"
        page.write_text(preview_page(fam, comps, 1.0), "utf-8")
        built[key] = comps

    # ---- 单族截图 1920×1200 ----
    for key in built:
        shoot(PREVIEW / f"{key}.html", PREVIEW / f"{key}.png", *CANVAS)

    # ---- 6 族接触表 ----
    cells = []
    for key, fam in FAMILIES.items():
        cells.append(f'<div class="cell"><img src="{key}.png"><div class="cap">{fam["title"]}</div></div>')
    sheet = f"""<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;background:#05080e;font-family:'Microsoft YaHei'}}
    .grid{{display:grid;grid-template-columns:repeat(3,640px);gap:12px;padding:12px}}
    .cell{{position:relative}} .cell img{{width:640px;height:400px;display:block;border-radius:10px}}
    .cap{{position:absolute;left:10px;bottom:10px;color:#e8eef8;font-size:16px;background:#0a1018cc;padding:4px 10px;border-radius:6px}}
    </style><div class="grid">{"".join(cells)}</div>"""
    sheet_html = PREVIEW / "sheet.html"
    sheet_html.write_text(sheet, "utf-8")
    rows = (len(FAMILIES) + 2) // 3
    shoot(sheet_html, PREVIEW / "sheet.png", 1968, 12 + rows * 412)

    # ---- 覆盖率 ----
    ALIAS = {"seat": "座椅", "space": "空间", "guard": "守卫", "voice": "语音", "swap": "换电", "trip": "行程"}
    matrix = json.loads((ROOT / "inventory" / "taskcard-ui-matrix.json").read_text("utf-8"))
    counts = {}
    for m in matrix["matrix"]:
        counts[m["family"]] = counts.get(m["family"], 0) + 1

    covered = sum(counts.get(ALIAS.get(k), 0) for k in FAMILIES)
    card_map = {k: [m["code"] for m in matrix["matrix"] if m["family"] == ALIAS.get(k)] for k in FAMILIES}

    coverage = dict(
        families={k: dict(cards=counts.get(ALIAS.get(k), 0), units=len(f["required"]),
                          components=sum(1 for c in built[k]),
                          required_ok=all(u in {c.get("asset") for c in built[k]} for u in f["required"]))
                  for k, f in FAMILIES.items()},
        total_cards=matrix["cards"], covered_cards=covered,
        covered_rate=round(covered / matrix["cards"], 4),
        errors=errors, warnings=warnings,
        demo_cards=card_map,
    )
    (UNITS / "coverage.json").write_text(json.dumps(coverage, ensure_ascii=False, indent=1), "utf-8")
    print(json.dumps(dict(errors=errors, warnings=warnings, covered=covered,
                          total=matrix["cards"],
                          families={k: counts.get(ALIAS.get(k), 0) for k in FAMILIES}), ensure_ascii=False))



if __name__ == '__main__':
    main()
