"""用 v3.0 Excel 的 249 张任务卡验证「现在已经实现到什么程度」，并把缺口整理成清单。

判据（三层，全部可复算）
------------------------
1. 期望：Excel「车机界面」列 → 参考库 screens.json 里的屏幕，带 genre / 应有版面。
2. 现状 A（inventory 六族）：`inventory/units/intent.route(卡片名)` 落到哪个族。
3. 现状 B（demo 原型）：`demo/server/hmi-archetypes.matchArchetype(卡片名)` 命中哪个原型，
   `matched=false` 说明是**兜底**（今天兜底一律是 navigation），不是命中。

结论分四类：
- 已实现       现状 A 或 B 与期望版面一致
- 路由错       期望版面存在，但两条链路都没选中它
- 未实现·无版面 参考库里这个屏幕本来就没有对应版面
- 非车机界面   Excel 标了「无（物理空间/搬运项）」，不需要车机 UI

产物：
- inventory/verification/report.json
- inventory/verification/未实现清单.md
- inventory/verification/未实现场景UI清单.xlsx
"""
import json
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(r"D:\Ai\A2UI")
INV = ROOT / "inventory"
RESOLVER = INV / "resolver"
OUT = INV / "verification"
NODE = r"D:\nodejs\node.exe"
PY = sys.executable

sys.path.insert(0, str(INV / "units"))
sys.path.insert(0, str(RESOLVER))

import intent  # noqa: E402
from library import load_library, load_excel  # noqa: E402

SHIPPED = {
    "seat": "inventory 六族 · 座椅",
    "space": "inventory 六族 · 空间",
    "guard": "inventory 六族 · 守卫",
    "voice": "inventory 六族 · 语音",
    "swap": "inventory 六族 · 换电",
    "trip": "inventory 六族 · 行程",
    "navigation": "demo 原型 · 导航",
    "parking": "demo 原型 · 泊车",
    "media": "demo 原型 · 媒体",
    "music": "demo 原型 · 音乐",
    "climate": "demo 原型 · 空调",
    "game": "demo 原型 · 游戏",
    "rest": "demo 原型 · 小憩",
    "cluster": "demo 原型 · 仪表",
    "adas": "demo 原型 · 智驾",
    "arrival": "demo 原型 · 到达",
    "stargaze": "demo 原型 · 星空",
}

CN2KEY = {"座椅": "seat", "空间": "space", "守卫": "guard",
          "语音": "voice", "换电": "swap", "行程": "trip"}


def demo_batch(queries):
    tmp = OUT / "_queries.json"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_text(json.dumps(queries, ensure_ascii=False), encoding="utf-8")
    proc = subprocess.run([NODE, str(ROOT / "demo" / "server" / "archetype-batch.ts"), str(tmp)],
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0:
        raise SystemExit(f"archetype-batch 失败：{proc.stderr[:800]}")
    return {row["id"]: row for row in json.loads(proc.stdout)}


def classify(card, lib_screens, units_route, demo_row):
    screen = lib_screens.get(card["screen"])
    expected_genre = screen["genre"] if screen else "?"
    expected_layout = screen["layout"] if screen else None
    row = dict(
        id=card["id"], code=card["code"], name=card["name"], scene=card["scene"],
        phase=card["phase"], screen=card["screen"], genre=expected_genre,
        expected_layout=expected_layout,
        units_route=units_route[0] if units_route else None,
        units_score=units_route[1].get(units_route[0]) if units_route else None,
        demo_archetype=demo_row["archetype"], demo_matched=demo_row["matched"],
        demo_evidence=demo_row["evidence"],
    )

    if expected_genre == "none":
        row["verdict"] = "非车机界面"
        return row

    units_ok = units_route and units_route[0] == expected_layout
    demo_ok = demo_row["matched"] and demo_row["archetype"] == expected_layout
    if units_ok or demo_ok:
        row["verdict"] = "已实现"
        row["how"] = SHIPPED.get(expected_layout, expected_layout)
        return row
    if expected_layout is None:
        row["verdict"] = "未实现·无版面"
        return row
    row["verdict"] = "路由错"
    row["expected_page"] = SHIPPED.get(expected_layout, expected_layout)
    return row


def main():
    lib = load_library()
    lib_screens = {s["name"]: s for s in lib["screens"]}
    cards, _gallery = load_excel()

    items = []
    queries = []
    for i, card in enumerate(cards):
        name = card.get("G", "")
        desc = card.get("J", "") or ""
        screen = card.get("R") or "无（物理空间/搬运项）"
        items.append(dict(id=i, code=card.get("F", ""), name=name, desc=desc,
                          scene=card.get("C", ""), phase=card.get("D", ""), screen=screen))
        # 用「卡片名 + 一句描述」当输入，贴近用户真实说法
        queries.append(dict(id=i, text=f"{name}。{desc[:60]}"))

    demo = demo_batch(queries)

    rows = []
    for item in items:
        # inventory 六族只看卡片名（它的检索库也是卡片名）
        fam_key, scores, _cards = intent.route(item["name"])
        rows.append(classify(item, lib_screens, (fam_key, scores) if fam_key else None, demo[item["id"]]))

    verdicts = Counter(r["verdict"] for r in rows)
    report = dict(
        generated_at=None,
        source=str(ROOT / "deliverables" / "原声构建用户体验任务卡_v3.0_含车机截图.xlsx"),
        total_cards=len(rows),
        verdicts=dict(verdicts),
        screens=len(lib_screens),
        implemented_screens=lib["stats"]["implemented_screens"],
        shipped_pages=list(SHIPPED),
        rows=rows,
    )

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")

    write_markdown(rows, verdicts, lib)
    write_xlsx(rows)
    return report


def group_by_screen(rows):
    groups = defaultdict(list)
    for r in rows:
        groups[r["screen"]].append(r)
    return groups


def write_markdown(rows, verdicts, lib):
    by_screen = group_by_screen(rows)
    lines = []
    lines.append("# v3.0 任务卡 · 车机界面实现缺口清单")
    lines.append("")
    lines.append(f"数据源：`deliverables/原声构建用户体验任务卡_v3.0_含车机截图.xlsx` "
                 f"（任务卡 sheet，{len(rows)} 张卡）")
    lines.append("")
    lines.append("## 总览")
    lines.append("")
    lines.append("| 结论 | 卡片数 | 说明 |")
    lines.append("| --- | --- | --- |")
    notes = {
        "已实现": "期望版面存在，且现有链路能选中它",
        "路由错": "期望版面存在，但 inventory/demo 两条链路都没选中（含静默兜底到导航）",
        "未实现·无版面": "参考库里这个屏幕今天根本没有对应版面",
        "非车机界面": "Excel 标「无（物理空间/搬运项）」，不需要车机 UI",
    }
    for key in ["已实现", "路由错", "未实现·无版面", "非车机界面"]:
        lines.append(f"| {key} | {verdicts.get(key, 0)} | {notes[key]} |")
    lines.append("")
    lines.append(f"- 参考库屏幕数：{lib['stats']['screens']}，其中有已交付版面的："
                 f"{lib['stats']['implemented_screens']}")
    lines.append(f"- 需要车机 UI 的卡片：{len(rows) - verdicts.get('非车机界面', 0)}")
    lines.append("")

    # 未实现·无版面，按屏幕聚合
    lines.append("## 一、还没做版面的屏幕（按卡片数排序）")
    lines.append("")
    lines.append("| 车机界面 | 卡片数 | 建议骨架 | 已经有的参考图（图库） |")
    lines.append("| --- | --- | --- | --- |")
    gaps = [(name, rs) for name, rs in by_screen.items() if rs[0]["verdict"] == "未实现·无版面"]
    gaps.sort(key=lambda kv: -len(kv[1]))
    for name, rs in gaps:
        refs = lib_screens_refs(lib, name)
        lines.append(f"| {name} | {len(rs)} | {rs[0]['genre']} | {refs} |")
    lines.append("")

    # 路由错
    lines.append("## 二、版面有但选不中的屏幕（路由缺口）")
    lines.append("")
    lines.append("| 车机界面 | 卡片数 | 期望页面 | 实际 inventory | 实际 demo |")
    lines.append("| --- | --- | --- | --- | --- |")
    bad = [(name, rs) for name, rs in by_screen.items() if rs[0]["verdict"] == "路由错"]
    bad.sort(key=lambda kv: -len(kv[1]))
    for name, rs in bad:
        misses = [r for r in rs if r["verdict"] == "路由错"] or rs
        units = Counter(str(r["units_route"]) for r in misses).most_common(1)[0][0]
        demo = Counter(f"{r['demo_archetype']}{'' if r['demo_matched'] else '(兜底)'}"
                       for r in misses).most_common(1)[0][0]
        lines.append(f"| {name} | {len(misses)} | {misses[0]['expected_page']} | {units} | {demo} |")
    lines.append("")

    # 已实现
    lines.append("## 三、已实现的屏幕")
    lines.append("")
    lines.append("| 车机界面 | 卡片数 | 命中页面 |")
    lines.append("| --- | --- | --- |")
    done = [(name, rs) for name, rs in by_screen.items() if rs[0]["verdict"] == "已实现"]
    done.sort(key=lambda kv: -len(kv[1]))
    for name, rs in done:
        lines.append(f"| {name} | {len(rs)} | {rs[0].get('how', '')} |")
    lines.append("")

    # 逐卡清单（未实现 + 路由错）
    lines.append("## 四、逐卡明细（未实现 / 路由错）")
    lines.append("")
    lines.append("| 任务卡 | 卡片名 | 用车阶段 | 车机界面 | 结论 | 建议骨架 |")
    lines.append("| --- | --- | --- | --- | --- | --- |")
    for r in rows:
        if r["verdict"] in ("未实现·无版面", "路由错"):
            lines.append(f"| {r['code']} | {r['name']} | {r['phase']} | {r['screen']} | "
                         f"{r['verdict']} | {r['genre']} |")
    lines.append("")
    (OUT / "未实现清单.md").write_text("\n".join(lines), encoding="utf-8")


def lib_screens_refs(lib, name):
    for s in lib["screens"]:
        if s["name"] == name:
            refs = s.get("references") or []
            if not refs:
                return "—"
            return "；".join(f"#{r['id']} {r['screen']}" for r in refs[:2])
    return "—"


def write_xlsx(rows):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    wb = Workbook()
    ws = wb.active
    ws.title = "逐卡结论"
    head = ["任务卡编号", "任务卡名称", "场景", "用车阶段", "车机界面", "建议骨架",
            "期望版面", "结论", "inventory 路由", "demo 原型", "是否兜底"]
    ws.append(head)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="2F5597")
        c.alignment = Alignment(horizontal="center", vertical="center")
    for r in rows:
        ws.append([r["code"], r["name"], r["scene"], r["phase"], r["screen"], r["genre"],
                   r.get("expected_page") or r["expected_layout"] or "—",
                   r["verdict"], r["units_route"] or "—", r["demo_archetype"],
                   "否" if r["demo_matched"] else "是"])
    widths = [16, 22, 16, 14, 18, 12, 18, 16, 16, 14, 10]
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[ws.cell(1, i).column_letter].width = w
    ws.freeze_panes = "A2"

    ws2 = wb.create_sheet("缺口汇总")
    ws2.append(["车机界面", "卡片数", "结论", "建议骨架", "参考图"])
    verdict_first = {}
    counts = Counter()
    for r in rows:
        counts[(r["screen"], r["verdict"])] += 1
        verdict_first.setdefault(r["screen"], r)
    for (screen, verdict), n in sorted(counts.items(), key=lambda kv: -kv[1]):
        if verdict == "已实现":
            continue
        ws2.append([screen, n, verdict, verdict_first[screen]["genre"], ""])
    for i, w in enumerate([20, 10, 18, 12, 40], start=1):
        ws2.column_dimensions[ws2.cell(1, i).column_letter].width = w
    for c in ws2[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="2F5597")

    path = OUT / "未实现场景UI清单.xlsx"
    wb.save(path)
    return path


if __name__ == "__main__":
    report = main()
    print(json.dumps(dict(total=report["total_cards"], verdicts=report["verdicts"]), ensure_ascii=False))
