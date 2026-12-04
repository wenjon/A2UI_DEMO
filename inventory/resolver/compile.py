"""把「参考库里的一个屏幕 + 一份数据」编译成 A2UI v0.9 消息，并做几何/绑定校验。

和六族页面共用同一条生产线（inventory/units/assemble.py），所以配色、字号、
热区下限（44×44）、越界断言完全一致。
"""
import json
import sys
from pathlib import Path

RESOLVER = Path(__file__).resolve().parent
UNITS = RESOLVER.parent / "units"
sys.path.insert(0, str(UNITS))
sys.path.insert(0, str(RESOLVER))

import assemble  # noqa: E402
import recipes  # noqa: E402

CANVAS = (1920, 1200)
HMI_CATALOG = "https://luckplusone.cfifa.com/a2ui/hmi/catalog.json"
MIN_HOT = 44


def _resolve(data, path):
    cur = data
    for seg in path.strip("/").split("/"):
        if isinstance(cur, dict) and seg in cur:
            cur = cur[seg]
        elif isinstance(cur, list) and seg.isdigit() and int(seg) < len(cur):
            cur = cur[int(seg)]
        else:
            return None
    return cur


def check_bindings(comps, data):
    """数据绑定必须能取到值，否则运行时会画出空白。"""
    problems = []
    for c in comps:
        text = c.get("text")
        if isinstance(text, dict) and "path" in text:
            value = _resolve(data, text["path"])
            if value in (None, ""):
                problems.append(f"数据缺失 {text['path']}（组件 {c['id']}）")
    return problems


def check_geometry(comps):
    errors, warnings = [], []
    for c in comps:
        kind = c.get("component")
        if kind == "HmiScreen":
            continue
        x, y = c.get("x", 0), c.get("y", 0)
        w, h = c.get("width", 0), c.get("height", 0)
        if kind == "HmiText":
            h = h or round(c.get("size", 20) * 1.3)
        if x < 0 or y < 0:
            errors.append(f"{c['id']} 负坐标 ({x},{y})")
        if kind != "HmiText" and (x + w > CANVAS[0] + 2 or y + h > CANVAS[1] + 2):
            errors.append(f"{c['id']} 越界 x+w={x + w} y+h={y + h}")
        if kind == "HmiText" and c.get("width") and x + c["width"] > CANVAS[0] + 2:
            errors.append(f"{c['id']} 文本越界 x+width={x + c['width']}")
        if kind == "HmiHotspot" and (w < MIN_HOT or h < MIN_HOT):
            errors.append(f"{c['id']} 热区过小 {w}×{h}")
        if kind == "HmiText" and y + round(c.get("size", 20) * 1.4) > CANVAS[1]:
            warnings.append(f"{c['id']} 文本越底")
    return errors, warnings


def _set_path(data, path, value):
    """把 "veh/cabin/temp" 写成嵌套字典，供绑定模式占位。"""
    cur = data
    segs = [s for s in path.strip("/").split("/") if s]
    for seg in segs[:-1]:
        nxt = cur.get(seg)
        if not isinstance(nxt, dict):
            nxt = {}
            cur[seg] = nxt
        cur = nxt
    cur[segs[-1]] = value


def apply_bind(fam, data, bind):
    """把绑定槽位的字面量改成 {"path": ...}，并在数据模型里放占位值。

    按「演示值字面量」匹配组件，所以不需要每个 recipe 都改签名：
    同一句话出现两次（如 hero_caption 与 stats）会一起被绑定，语义上也正确。
    """
    replaced = []
    for data_path, model_path in bind.items():
        demo = _resolve(data, data_path)
        if demo in (None, ""):
            continue
        demo = str(demo)
        hit = False
        for item in fam["items"]:
            if item.get("text") == demo:
                item.pop("text", None)
                item["path"] = model_path
                hit = True
            elif item.get("label") == demo:
                item["label"] = demo  # 热区文字保持可读，不绑
        if hit:
            replaced.append((data_path, model_path, demo))
            _set_path(fam["data"], model_path, "—")
    return replaced


def compile_screen(screen, data=None, mode="demo"):
    """屏幕 → {messages, components, data, errors, warnings, fam, bound}。

    mode="demo"：用 SCREEN_DATA 里的演示值直接出字（截图、联调用）。
    mode="bind"：把 BIND_DATA 登记的槽位换成数据绑定，数据模型里放 "—" 占位，
                 运行时由整车/服务数据填充，避免把编出来的数字当需求真值。
    """
    fam = recipes.build_fam(screen, data)
    bound = []
    if mode == "bind" and screen.get("bind"):
        bound = apply_bind(fam, fam["data"], screen["bind"])
    assemble.errors.clear()
    assemble.warnings.clear()
    messages, comps = assemble.build(fam)
    errors = list(assemble.errors)
    warnings = list(assemble.warnings)
    geo_errors, geo_warnings = check_geometry(comps)
    errors += geo_errors
    warnings += geo_warnings
    errors += check_bindings(comps, fam["data"])
    return dict(messages=messages, components=comps, data=fam["data"],
                errors=errors, warnings=warnings, fam=fam, bound=bound)


SENTINEL = "⟪{}⟫"


def _sentinel_data(value, path=""):
    """把所有字符串换成唯一哨兵，用来在编译结果里反查「哪个组件承载哪个槽位」。"""
    if isinstance(value, str):
        return SENTINEL.format(path)
    if isinstance(value, (list, tuple)):
        return [_sentinel_data(v, f"{path}.{i}") for i, v in enumerate(value)]
    if isinstance(value, dict):
        return {k: _sentinel_data(v, f"{path}.{k}" if path else k) for k, v in value.items()}
    return value


def compile_template(screen):
    """编译一个「槽位用哨兵占位」的模板，导出 哨兵 → 组件 id 的映射。

    TS 侧做完推理后只需按 id 替换文字，既不用实现布局，也不会写错坐标。
    """
    data = _sentinel_data(recipes.sample_data(screen))
    fam = recipes.build_fam(screen, data)
    assemble.errors.clear()
    assemble.warnings.clear()
    messages, comps = assemble.build(fam)
    patch = {}
    for c in comps:
        text = c.get("text")
        if isinstance(text, str) and text.startswith("⟪") and text.endswith("⟫"):
            patch.setdefault(text, []).append(c["id"])
    return dict(genre=screen["genre"], layout=screen.get("layout"), messages=messages,
                patch=patch, errors=list(assemble.errors) + check_geometry(comps)[0])


def preview_html(comp, scale=1.0):
    """1:1 预览（数据绑定在这里被解开，方便人眼验收）。"""
    comps, data = comp["components"], comp["data"]
    W, H = CANVAS
    parts = []
    for c in comps:
        kind = c.get("component")
        if kind == "HmiScreen":
            continue
        if kind == "HmiPanel":
            border = f'border:1px solid {c["border"]};' if c.get("border") else ""
            parts.append(f'<div style="position:absolute;left:{c["x"]}px;top:{c["y"]}px;'
                         f'width:{c["width"]}px;height:{c["height"]}px;background:{c["fill"]};'
                         f'border-radius:{c.get("radius", 18)}px;{border}"></div>')
        elif kind == "HmiText":
            text = c.get("text")
            if isinstance(text, dict):
                text = _resolve(data, text["path"]) or ""
            width = f'width:{c["width"]}px;' if c.get("width") else ""
            fill = f'background:rgba(54,224,200,0.10);' if c.get("font") == "num" else ""
            parts.append(f'<div style="position:absolute;left:{c["x"]}px;top:{c["y"]}px;{width}{fill}'
                         f'font-size:{c["size"]}px;line-height:{round(c["size"] * 1.3)}px;'
                         f'color:{c["color"]};text-align:{c["align"]};'
                         f'font-weight:{"600" if c["bold"] else "400"};'
                         f'font-family:{"Consolas,monospace" if c["font"] == "num" else "Microsoft YaHei,sans-serif"};'
                         f'white-space:nowrap">{text}</div>')
        elif kind == "HmiHotspot":
            parts.append(f'<div style="position:absolute;left:{c["x"]}px;top:{c["y"]}px;'
                         f'width:{c["width"]}px;height:{c["height"]}px;'
                         f'outline:1px dashed rgba(255,255,255,0.08)"></div>')
    return f"""<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;background:#05080e}}
.stage{{position:relative;width:{W}px;height:{H}px;transform:scale({scale});transform-origin:top left;
background:#070C14;overflow:hidden}}</style><div class="stage">{"".join(parts)}</div>"""


def main():
    import argparse
    from library import load_library

    ap = argparse.ArgumentParser()
    ap.add_argument("screen", nargs="?", help="屏幕名，如「氛围灯-色轮」")
    ap.add_argument("--all", action="store_true", help="编译全部屏幕")
    ap.add_argument("--out", default=str(RESOLVER / "build"))
    ap.add_argument("--mode", choices=["demo", "bind"], default="demo")
    args = ap.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    lib = load_library()
    targets = lib["screens"] if args.all else [s for s in lib["screens"] if s["name"] == args.screen]
    if not targets:
        raise SystemExit(f"参考库里没有这个屏幕：{args.screen}")

    report = []
    for screen in targets:
        if screen["genre"] == "none":
            report.append(dict(screen=screen["name"], skipped="非车机界面"))
            continue
        comp = compile_screen(screen, mode=args.mode)
        name = screen["key"]
        (out / f"{name}.json").write_text(json.dumps(comp["messages"], ensure_ascii=False, indent=1), "utf-8")
        (out / f"{name}.html").write_text(preview_html(comp), "utf-8")
        report.append(dict(screen=screen["name"], genre=screen["genre"], mode=args.mode,
                           components=len(comp["components"]), bound=len(comp["bound"]),
                           errors=comp["errors"], warnings=comp["warnings"]))
    (out / "compile-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), "utf-8")
    bad = [r for r in report if r.get("errors")]
    print(json.dumps(dict(compiled=len(report), failed=len(bad),
                          failures=[dict(screen=r["screen"], errors=r["errors"][:3]) for r in bad]),
                     ensure_ascii=False))


if __name__ == "__main__":
    main()
