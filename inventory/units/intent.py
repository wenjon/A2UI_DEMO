"""文本意图 → 六族界面 A2UI JSON。

用法：
    python intent.py "副驾靠背调到 110 度，打开通风"
    python intent.py --audit            # 用 136 张任务卡的名字回测路由准确率
    python intent.py "…" --preview out/  # 顺带出预览 PNG
    python intent.py "…" --full  # 出满屏（驻车 takeover）版面

路由是闭集判定：关键词命中 + 任务卡名 token 重合，落在 6 个族之一；
族内数值从文本里抽（抽不到用族默认值），最终交给 families/assemble 的确定性编译。
"""
import copy
import json
import re
import sys
from pathlib import Path

import assemble
from families import FAMILIES

ROOT = Path(r"D:\Ai\A2UI")
UNITS = ROOT / "inventory" / "units"
OUT = UNITS / "out"

CN2KEY = {"座椅": "seat", "空间": "space", "守卫": "guard",
          "语音": "voice", "换电": "swap", "行程": "trip"}

KEYWORDS = {
    "seat": ["座椅", "靠背", "腿托", "腰托", "坐垫", "按摩", "通风", "加热", "记忆位置",
             "主驾", "副驾", "后排", "零重力", "躺平", "复位"],
    "space": ["空间", "装载", "行李", "后备箱", "车模", "布局", "六座", "五座", "头部", "腿部"],
    "guard": ["守卫", "哨兵", "监控", "录像", "震动", "防盗", "离车", "异常", "挪车", "远程查看"],
    "voice": ["语音", "NOMI", "唤醒", "对话", "可见即可说", "指令", "音区", "免唤醒"],
    "swap": ["换电", "电池", "电量", "站点", "排队", "补能", "换电站", "权益", "续航"],
    "trip": ["行程", "能耗", "里程", "电耗", "电费", "出行", "统计", "能耗曲线", "历史行程"],
}

NAME_HINTS = {  # 任务卡名字里的强特征，命中直接加 3 分
    "seat": ["座椅", "靠背", "腿托", "按摩", "通风", "加热", "坐姿"],
    "space": ["空间", "装载", "行李", "车模", "布局"],
    "guard": ["守卫", "哨兵", "监控", "录像", "防盗"],
    "voice": ["语音", "唤醒", "对话", "指令"],
    "swap": ["换电", "电池", "补能"],
    "trip": ["行程", "能耗", "里程", "电耗"],
}


def bigrams(s):
    s = re.sub(r"[\s，。；：、,.!?！？()（）]+", "", s.lower())
    return {s[i:i + 2] for i in range(len(s) - 1)} or {s}


def score_family(text, cards):
    """闭集路由：先把输入和 249 张任务卡做字面相似，再按卡所属族累加。"""
    q = bigrams(text)
    best = []
    for card in cards:
        b = bigrams(card["name"])
        dice = 2 * len(q & b) / (len(q) + len(b))
        kw = sum(3 for kw in KEYWORDS[CN2KEY[card["family"]]] if kw in text)
        best.append((dice + kw * 0.15, card))
    best.sort(key=lambda x: -x[0])
    fam_score = {}
    for sim, card in best[:6]:
        fam_score[card["family"]] = fam_score.get(card["family"], 0) + sim
    scores = {CN2KEY[f]: round(v, 3) for f, v in fam_score.items()}
    return scores


def extract(fam_key, text):
    out = {}
    if fam_key == "seat":
        for zone in ("主驾", "副驾", "后排"):
            if zone in text:
                out["zone"] = zone
        m = re.search(r"(?:靠背|角度|调[到低])[^\d]{0,6}(\d{2,3})\s*[°度]?", text)
        if m:
            out["recline"] = f"{m.group(1)}°"
        m = re.search(r"加热\s*(\d)\s*档", text)
        if m:
            out["heat"] = f"{m.group(1)} 档"
        m = re.search(r"通风\s*(\d)\s*档", text)
        if m:
            out["vent"] = f"{m.group(1)} 档"
        if "按摩" in text:
            out["massage"] = "波浪"
    elif fam_key == "swap":
        m = re.search(r"(\d{1,3})\s*%", text)
        if m:
            out["soc"] = f"{m.group(1)}%"
        m = re.search(r"(\d+)\s*辆", text)
        if m:
            out["queue"] = f"{m.group(1)} 辆"
        if "换电" in text and "中" in text:
            out["stage"] = "换电中"
    elif fam_key == "voice":
        m = re.search(r"[“\"「](.+?)[”\"」]", text)
        if m:
            out["wake"] = m.group(1)
        if "连续对话" in text:
            out["continuous"] = "开"
        if "可见即可说" in text:
            out["visible"] = "开"
    elif fam_key == "trip":
        m = re.search(r"(\d+(?:\.\d+)?)\s*(?:km|公里)", text)
        if m:
            out["distance"] = f"{m.group(1)} km"
    elif fam_key == "space":
        for layout in ("5 座", "6 座", "五座", "六座"):
            if layout in text:
                out["layout"] = layout.replace("五", "5").replace("六", "6")
    elif fam_key == "guard":
        out["state"] = "正在录像"
        if "震动" in text:
            out["last"] = "刚刚 · 异常震动"
        elif "靠近" in text:
            out["last"] = "刚刚 · 靠近提醒"
        elif "挪车" in text:
            out["last"] = "刚刚 · 车辆挪动"
    return out


def route(text):
    matrix = json.loads((ROOT / "inventory" / "taskcard-ui-matrix.json").read_text("utf-8"))
    cards = [c for c in matrix["matrix"] if c["family"] in
             ("座椅", "空间", "守卫", "语音", "换电", "行程")]
    scores = score_family(text, cards)
    if not scores:
        return None, {}, []
    best = max(scores, key=scores.get)
    # 同分时按行车可用性优先（语音 / 行程）
    if scores[best] == 0:
        return None, scores, []
    q = bigrams(text)
    cn = {v: k for k, v in CN2KEY.items()}[best]
    pool = [c for c in cards if c["family"] == cn]
    pool.sort(key=lambda c: -2 * len(q & bigrams(c["name"])) / (len(q) + len(bigrams(c["name"]))))
    pool = [c for c in pool if c.get("code")]
    uniq, seen = [], set()
    for c in pool:
        if c["code"] in seen:
            continue
        seen.add(c["code"])
        uniq.append(c)
    return best, scores, uniq[:6]


def build_intent(text, slug=None, preview=False, full=False):
    base_key, scores, cards = route(text)
    if not base_key:
        return dict(ok=False, reason="no_family_match", scores=scores,
                    hint="补一句领域词：座椅/空间/守卫/语音/换电/行程")
    page_key = base_key if full else base_key + "-panel"
    fam = copy.deepcopy(FAMILIES[page_key])
    overrides = extract(base_key, text)
    if overrides:
        fam["data"][base_key].update(overrides)
    messages, comps = assemble.build(fam)
    OUT.mkdir(parents=True, exist_ok=True)
    slug = slug or f"intent-{page_key}"
    path = OUT / f"{slug}.json"
    path.write_text(json.dumps(messages, ensure_ascii=False, indent=1), "utf-8")
    png = None
    if preview:
        page = OUT / f"{slug}.html"
        page.write_text(assemble.preview_page(fam, comps, 1.0), "utf-8")
        png = OUT / f"{slug}.png"
        assemble.shoot(page, png, 1920, 1200)
        png = str(png)
    return dict(ok=True, family=base_key, page=page_key, title=fam["title"],
                score=scores[base_key], match_cards=[c["code"] for c in cards],
                overrides=overrides, messages=3, components=len(comps),
                file=str(path), png=png)


def audit():
    matrix = json.loads((ROOT / "inventory" / "taskcard-ui-matrix.json").read_text("utf-8"))
    fam_cn = {"seat": "座椅", "space": "空间", "guard": "守卫", "voice": "语音",
              "swap": "换电", "trip": "行程"}
    rows = [c for c in matrix["matrix"] if c["family"] in fam_cn.values()]
    hit, miss = 0, []
    for card in rows:
        fam_key, scores, _ = route(card["name"])
        if fam_key and fam_cn[fam_key] == card["family"]:
            hit += 1
        else:
            miss.append(dict(code=card["code"], name=card["name"], family=card["family"],
                             routed=fam_key, score=scores.get(fam_key, 0)))
    report = dict(covered=len(rows), hit=hit, rate=round(hit / len(rows), 4), miss=miss)
    (UNITS / "routing-audit.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), "utf-8")
    return report


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if "--audit" in sys.argv:
        r = audit()
        print(json.dumps({k: r[k] for k in ("covered", "hit", "rate")}, ensure_ascii=False))
        raise SystemExit
    text = args[0] if args else ""
    slug = None
    for a in sys.argv[1:]:
        if a.startswith("--slug="):
            slug = a.split("=", 1)[1]
    result = build_intent(text, slug, "--preview" in sys.argv, "--full" in sys.argv)
    print(json.dumps(result, ensure_ascii=False))
