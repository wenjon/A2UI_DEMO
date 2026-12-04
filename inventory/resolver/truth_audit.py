"""文案真值审计：把「哪些数字是演示值、绑到了哪里、哪些还没定」列成可评审的表。

产出：
  inventory/verification/文案真值清单.json
  inventory/verification/文案真值清单.xlsx
"""
import json
import re
import sys
from pathlib import Path

RESOLVER = Path(__file__).resolve().parent
INV = RESOLVER.parent
sys.path.insert(0, str(RESOLVER))
sys.path.insert(0, str(INV / "units"))

import compile as compiler  # noqa: E402
import recipes  # noqa: E402
from library import ALLOW_DEMO, BIND_DATA, load_library  # noqa: E402

OUT = INV / "verification"
COLOR_RE = re.compile(r"^(rgba?\(|#)")
NUM_RE = re.compile(r"\d")


def walk(value, path=""):
    """扁平化 (数据位置, 字符串值)。"""
    if isinstance(value, str):
        yield path, value
    elif isinstance(value, (list, tuple)):
        for i, v in enumerate(value):
            yield from walk(v, f"{path}/{i}" if path else str(i))
    elif isinstance(value, dict):
        for k, v in value.items():
            yield from walk(v, f"{path}/{k}" if path else str(k))


def main():
    lib = load_library()
    bound_rows, open_rows, allow_rows, default_rows = [], [], [], []
    seen_defaults = set()
    for screen in lib["screens"]:
        if screen["genre"] == "none":
            continue
        bind = BIND_DATA.get(screen["name"]) or {}
        own = dict(walk(screen.get("data") or {}))
        bound_locs = {loc: model for loc, model in bind.items()}
        for loc, model in bind.items():
            bound_rows.append(dict(
                screen=screen["name"], genre=screen["genre"], loc=loc,
                demo=str(own.get(loc, "—")), model=model,
                mode="运行时绑定（取不到显示 —）"))
        for loc, value in own.items():
            if not NUM_RE.search(value) or COLOR_RE.match(value.strip()):
                continue
            if loc in bound_locs:
                continue
            note = ALLOW_DEMO.get((screen["name"], loc))
            if note:
                allow_rows.append(dict(screen=screen["name"], genre=screen["genre"],
                                       loc=loc, demo=value, verdict=f"允许演示：{note}"))
                continue
            open_rows.append(dict(screen=screen["name"], genre=screen["genre"],
                                  loc=loc, demo=value,
                                  verdict="待定：绑定 / 允许演示 / 改 —"))
        # 骨架默认值（同一 genre 共享，列一次就够）
        for loc, value in walk(recipes.GENRE_DEFAULTS.get(screen["genre"], {})):
            if not NUM_RE.search(value) or COLOR_RE.match(value.strip()):
                continue
            key = (screen["genre"], loc, value)
            if key in seen_defaults:
                continue
            seen_defaults.add(key)
            default_rows.append(dict(genre=screen["genre"], loc=loc, demo=value,
                                     verdict="骨架默认：真实数据到位前先用占位"))
    report = dict(screens_with_bind=len({r["screen"] for r in bound_rows}),
                  bound=len(bound_rows), allow=len(allow_rows), open=len(open_rows),
                  defaults=len(default_rows),
                  bound_rows=bound_rows, allow_rows=allow_rows, open_rows=open_rows,
                  default_rows=default_rows)
    OUT.mkdir(exist_ok=True)
    (OUT / "文案真值清单.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), "utf-8")
    write_xlsx(report)
    print(json.dumps({k: report[k] for k in ("screens_with_bind", "bound", "allow", "open")},
                     ensure_ascii=False))


def write_xlsx(report):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    wb = Workbook()
    head_fill = PatternFill("solid", fgColor="1F3864")
    head_font = Font(color="FFFFFF", bold=True, size=10)
    body = Alignment(vertical="center", wrap_text=True)
    widths = {"A": 22, "B": 12, "C": 20, "D": 26, "E": 30, "F": 34}

    def sheet(title, headers, rows):
        ws = wb.create_sheet(title)
        ws.append(headers)
        for cell in ws[1]:
            cell.fill, cell.font = head_fill, head_font
            cell.alignment =  Alignment(horizontal="center", vertical="center", wrap_text=True)
        for row in rows:
            ws.append(row)
        for col, w in widths.items():
            ws.column_dimensions[col].width = w
        for row in ws.iter_rows(min_row=2):
            for cell in row:
                cell.alignment = body
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions
        ws.sheet_view.zoomScale = 90

    sheet("已绑定数值", ["屏幕", "骨架", "数据位置", "演示值（出图用）", "绑定路径（运行时）", "模式"],
          [[r["screen"], r["genre"], r["loc"], r["demo"], r["model"], r["mode"]]
           for r in report["bound_rows"]])
    sheet("允许演示数值", ["屏幕", "骨架", "数据位置", "演示值（出图/联调）", "结论"],
          [[r["screen"], r["genre"], r["loc"], r["demo"], r["verdict"]]
           for r in report["allow_rows"]])
    sheet("待定数值", ["屏幕", "骨架", "数据位置", "当前演示值", "结论"],
          [[r["screen"], r["genre"], r["loc"], r["demo"], r["verdict"]]
           for r in report["open_rows"]])
    sheet("骨架默认数值", ["骨架", "数据位置", "默认演示值", "结论"],
          [[r["genre"], r["loc"], r["demo"], r["verdict"]]
           for r in report["default_rows"]])

    ws = wb["Sheet"]
    ws.title = "说明"
    lines = [
        ("文案真值清单", ""),
        ("", ""),
        ("规则 1", "业务数值一律走数据绑定：编译成 {\"path\": ...}，运行时由整车/服务数据填充。"),
        ("规则 2", "取不到值时界面显示 \"—\"，不允许把编出来的数字当需求真值。"),
        ("规则 3", "演示值只用于出图和联调（compile_screen(..., mode=\"demo\")）。"),
        ("", ""),
        ("已绑定数值", f"{report['bound']} 处，覆盖 {report['screens_with_bind']} 屏（sheet「已绑定数值」）。"),
        ("允许演示数值", f"{report['allow']} 处（静态文案/产品策略，不是读数；sheet「允许演示数值」）。"),
        ("待定数值", f"{report['open']} 处（12-03 按推荐规则批量定：动态量全部绑定，无源运行时显示 —）。"),
        ("骨架默认数值", f"{report['defaults']} 处，各骨架共享的默认演示值（sheet「骨架默认数值」）。"),
        ("", ""),
        ("12-03 结论", "动态量 → 绑定（新增 65 处契约路径，取不到值一律显示 —）；静态文案 → 4 处允许演示；待定清零。"),
        ("", ""),
        ("重新生成", "python inventory/resolver/truth_audit.py"),
        ("改动入口", "inventory/resolver/library.py 里的 BIND_DATA（数据位置 → 数据模型路径）"),
    ]
    for row in lines:
        ws.append(row)
    ws.column_dimensions["A"].width = 16
    ws.column_dimensions["B"].width = 96
    for row in ws.iter_rows(min_row=1):
        row[0].font = Font(bold=True, size=11 if row[0].row == 1 else 10)
        for cell in row:
            cell.alignment = Alignment(vertical="center", wrap_text=True)

    path = OUT / "文案真值清单.xlsx"
    wb.save(path)
    print("xlsx:", path)


if __name__ == "__main__":
    main()
