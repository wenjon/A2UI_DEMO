"""把参考库 + 预编译消息 + 检索词表导出成一份 JSON，供 TypeScript 运行时直接使用。

设计取舍：**布局只在 Python 侧算一次**，TS 运行时只做「检索 → 查表 → 可选推理 → 替换文字」。
这样两套代码不重复实现几何，TS 也不可能写出越界坐标；唯一需要同步的是这份导出物，
它由 `python export.py` 重建，并由 249 张卡对账脚本守护。

    python export.py               # 生成 inventory/resolver/export.json 并同步到 demo/shared/
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

RESOLVER = Path(__file__).resolve().parent
INV = RESOLVER.parent
sys.path.insert(0, str(RESOLVER))
sys.path.insert(0, str(INV / "units"))

import compile as compiler  # noqa: E402
import recipes  # noqa: E402
import resolve as resolver_mod  # noqa: E402
from library import GENRES, load_library  # noqa: E402

DEMO_SHARED = RESOLVER.parent.parent / "demo" / "shared"
CANVAS = [1920, 1200]


def prompt_parts():
    import infer
    return infer.load_prompt()


def fallback_template(genre):
    screen = dict(key=f"fallback-{genre}", name="临时版面", genre=genre, layout=None,
                  parked_only=False, implemented=False, cards=0, references=[], data={})
    tpl = compiler.compile_template(screen)
    return dict(messages=tpl["messages"], patch=tpl["patch"])


def main():
    lib = load_library()
    r = resolver_mod.Resolver()
    screens = []
    bound_total = 0
    for screen in lib["screens"]:
        spec, fam = r.keywords_for(screen)
        item = dict(
            key=screen["key"], name=screen["name"], genre=screen["genre"],
            layout=screen.get("layout"), parkedOnly=bool(screen.get("parked_only")),
            implemented=bool(screen.get("implemented")), cards=screen.get("cards", 0),
            source=screen.get("source", "excel"),
            refs=[dict(id=x["id"], screen=x["screen"], desc=x["desc"]) for x in (screen["references"] or [])[:3]],
            specWords=spec, famWords=fam,
        )
        if screen["genre"] == "none":
            item["messages"] = []
            screens.append(item)
            continue
        demo = compiler.compile_screen(screen)
        if demo["errors"]:
            raise SystemExit(f"{screen['name']} 编译失败：{demo['errors'][:3]}")
        item["messages"] = demo["messages"]
        item["data"] = demo["data"]
        item["bind"] = screen.get("bind") or {}
        if item["bind"]:
            bind = compiler.compile_screen(screen, mode="bind")
            if bind["errors"]:
                raise SystemExit(f"{screen['name']} 绑定模式编译失败：{bind['errors'][:3]}")
            item["messagesBind"] = bind["messages"]
            bound_total += len(bind["bound"])
        screens.append(item)

    genres = sorted({s["genre"] for s in screens if s["genre"] != "none"})
    export = dict(
        version="resolver-index-v1",
        generated=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        canvas=CANVAS,
        catalog=compiler.HMI_CATALOG,
        thresholds=dict(libHit=resolver_mod.LIB_HIT, libStrong=resolver_mod.LIB_STRONG),
        zoneWords=sorted(resolver_mod.ZONE_WORDS),
        drivingSafe=sorted(resolver_mod.DRIVING_SAFE),
        nonUi=sorted(resolver_mod.NON_UI),
        genres={k: GENRES[k] for k in genres},
        fallbackKeywords=[[pat, genre] for pat, genre in resolver_mod.FALLBACK_KEYWORDS],
        fallbackTemplates={g: fallback_template(g) for g in genres},
        prompt=prompt_parts(),
        stats=dict(screens=len(screens), bound_slots=bound_total,
                   with_bind=sum(1 for s in screens if s.get("bind"))),
        screens=screens,
    )
    out = RESOLVER / "export.json"
    text = json.dumps(export, ensure_ascii=False, separators=(",", ":"))
    out.write_text(text, "utf-8")
    if DEMO_SHARED.is_dir():
        (DEMO_SHARED / "hmi-resolver.json").write_text(text, "utf-8")
    print(json.dumps(dict(out=str(out), bytes=len(text.encode("utf-8")),
                          screens=export["stats"]["screens"],
                          with_bind=export["stats"]["with_bind"],
                          bound_slots=export["stats"]["bound_slots"],
                          genres=len(genres)), ensure_ascii=False))


if __name__ == "__main__":
    main()
