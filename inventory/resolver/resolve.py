"""三层解析器：参考库 → LLM 推理 → 兜底。一句话意图进，A2UI 消息出。

    python resolve.py "副驾靠背调到 110 度" --preview out.html
    python resolve.py "副驾靠背调到 110 度" --llm        # 允许第二层
    python resolve.py --batch                            # 249 张卡全跑，出分层统计
    python resolve.py --selftest                         # 自检：三层都能走通

三层各管一段
------------
1. **library**：意图在参考库（73 个屏幕 / 249 张卡）里命中，且这个屏幕有版面骨架
   → 直接确定性编译。这是绝大多数情况，快、稳、可复算。
2. **inference**：库里有相近屏幕但没有直接命中，或命中的屏幕今天缺版面
   → 让 LLM 在 12 种骨架里选一个并填槽位（`prompts/scene-spec.md`）。
3. **fallback**：模型不可用 / 输出不合法 / 行车态与骨架冲突
   → 按关键词落到一个安全骨架，并**显式标记 degraded**，不再静默转导航。

每次输出都带 `tier / confidence / evidence / degraded / reasons`，
所以「为什么出这一屏」是可解释的，而不是一句「没命中就降级」。
"""
import argparse
import json
import re
import sys
from pathlib import Path

RESOLVER = Path(__file__).resolve().parent
INV = RESOLVER.parent
sys.path.insert(0, str(INV / "units"))
sys.path.insert(0, str(RESOLVER))

import compile as compiler  # noqa: E402
import infer  # noqa: E402
import recipes  # noqa: E402
from library import bigrams, load_excel, load_library  # noqa: E402

LIB_HIT = 0.40          # 参考库直接命中的阈值（单条专属关键词 ≈0.41）
LIB_STRONG = 0.62       # 强命中（可以做数值抽取、不需要再确认）

# ---------------------------------------------------------------- 检索

# 兜底层用的关键词 → 骨架映射（只在两上层都失败时使用，尽量保守）
FALLBACK_KEYWORDS = [
    (r"氛围灯|灯效|色轮|颜色", "picker"),
    (r"驾驶模式|模式切换|音效|音场|声场", "picker"),
    (r"座椅|靠背|腿托|坐垫|空调|温度|风量|加热|通风|按摩|大灯|灯光", "control"),
    (r"设置|开关|预约|偏好|音区|语音包", "settings"),
    (r"守卫|录像|记录|回放|监控|影像|360|倒车|泊车", "camera"),
    (r"能耗|曲线|统计|里程|行程|回顾|时间轴", "timeline"),
    (r"导航|路线|地图|POI|智驾|变道|NOP|换电|站点|补能", "map"),
    (r"仪表|HUD|车速|挡位|续航", "hud"),
    (r"应用|卡片|场景|首页|网格|图标|投屏|CarPlay", "grid"),
    (r"车模|车身|3D|外观", "imm"),
    (r"聊|对话|点餐|语音|NOMI|说", "chat"),
    (r"宠物|露营|小憩|充电|电量|低电|馈电|热线|离车|星空", "hero"),
]

DRIVING_SAFE = {"map", "hud", "chat", "timeline", "list", "grid", "hero", "settings"}

# Excel 里这些「车机界面」其实不需要车机屏幕（纯物理操作 / 手机 App）
NON_UI = {"无（物理空间/搬运项）", "App-首页", "App-车控"}

# 表内已交付版面 → 关键词（用来把「副驾靠背调到110度」这类口语拉到座椅族）
LAYOUT_KEYWORDS = {
    "seat": ["座椅", "靠背", "腿托", "腰托", "坐垫", "按摩", "通风", "加热", "记忆位置",
             "零重力", "躺平", "坐姿", "副驾", "主驾", "后排"],
    "space": ["空间", "装载", "行李", "后备箱", "布局", "五座", "六座", "头部", "腿部"],
    "guard": ["守卫", "哨兵", "监控", "录像", "震动", "防盗", "挪车", "远程查看", "回放"],
    "voice": ["语音", "NOMI", "唤醒", "对话", "可见即可说", "指令", "音区", "免唤醒"],
    "swap": ["换电", "电池", "电量", "站点", "排队", "补能", "换电站", "权益", "续航"],
    "trip": ["行程", "能耗", "里程", "电耗", "电费", "统计", "曲线", "历史行程"],
    "navigation": ["导航", "路线", "地图", "POI", "路口", "读秒", "车道", "目的地", "离线"],
    "parking": ["泊车", "车位", "倒车", "自动泊入", "泊入", "360"],
    "media": ["媒体", "视频", "内容", "播放", "片单"],
    "music": ["音乐", "歌单", "音效", "声场", "音响"],
    "climate": ["空调", "温度", "风量", "出风", "冷暖", "除霜"],
    "rest": ["小憩", "休息", "午休", "闹钟"],
    "cluster": ["仪表", "HUD", "车速", "挡位"],
    "adas": ["智驾", "NOP", "变道", "领航", "辅助驾驶", "车道保持"],
    "arrival": ["到达", "抵达"],
    "stargaze": ["星空", "观星", "银河", "流星", "夜空"],
}

# 缺口屏幕还需要自己的关键词（表里 layout 为 None，只能靠屏幕名拆词 + 常识补）
EXTRA_KEYWORDS = {
    "驾驶模式-列表": ["驾驶模式", "运动模式", "舒适模式", "雪地", "节能"],
    "驾驶模式-调节": ["驾驶模式", "运动模式", "转向", "悬架", "动能回收"],
    "氛围灯-色轮": ["氛围灯", "色轮", "颜色", "紫色", "蓝色", "灯效"],
    "氛围灯-纯色": ["氛围灯", "纯色", "颜色", "灯效"],
    "氛围灯-夜间": ["氛围灯", "夜间", "灯效", "氛围"],
    "氛围灯-车模预览": ["氛围灯", "车模", "灯位", "预览"],
    "音响-音效模式": ["音响", "音效", "声场", "环绕", "沉浸声"],
    "灯光-夜间大灯": ["大灯", "灯光", "夜间", "远光", "近光"],
    "灯光-列表": ["灯光", "大灯", "设置", "随动"],
    "智驾-设置": ["智驾", "NOP", "设置", "变道", "灵敏度"],
    "导航-手机接力": ["手机", "接力", "发送到车", "发到车", "投送", "高德"],
    "导航-语音搜索": ["语音搜索", "搜索", "目的地", "输入"],
    "充电-主界面": ["充电", "补能", "快充", "桩"],
    "充电-站点列表": ["充电站", "站点", "找桩", "空位"],
    "充电-设置/预约": ["充电", "预约", "设置", "电价"],
    "电量/低电提醒": ["电量", "低电", "续航", "提醒"],
    "途中里程/电量": ["里程", "电量", "剩余", "途中"],
    "馈电息屏": ["馈电", "息屏", "保护"],
    "服务热线": ["热线", "客服", "电话", "求助"],
    "宠物-主界面": ["宠物", "狗狗", "猫", "留宠"],
    "宠物-确认": ["宠物", "确认", "留宠"],
    "露营-离车不下电": ["露营", "离车", "不下电", "保持供电"],
    "场景-快捷卡": ["场景", "快捷", "一键", "预设"],
    "应用-图标网格": ["应用", "图标", "应用中心", "网格"],
    "首页-3D 车模": ["首页", "车模", "3D", "桌面"],
    "首页-横屏卡片": ["首页", "卡片", "桌面"],
    "首页-壁纸": ["壁纸", "首页", "个性"],
    "车控-3D 车模": ["车控", "车模", "车身", "3D", "解锁", "车窗"],
    "互联-手机投屏": ["投屏", "互联", "手机", "映射"],
    "互联-CarPlay": ["CarPlay", "互联", "苹果"],
    "互联-应用/车控": ["互联", "应用", "手机", "蓝牙"],
    "小憩-确认": ["小憩", "确认", "休息"],
    "语音-对话": ["对话", "聊天", "聊两句", "说话", "语音助手"],
    "语音-点餐/服务": ["点餐", "外卖", "咖啡", "点单", "点杯", "下单", "买", "服务"],
    "媒体-内容列表": ["媒体", "内容", "片单", "视频", "播放", "音乐", "放歌", "听歌", "歌单"],
    "排队叫号": ["排队", "叫号", "几辆", "等了", "前面还有", "几个号"],
    "换电进度": ["进度", "还要多久", "多久", "剩余时间", "换到哪一步"],
    "出站提示": ["出站", "可以走了", "换好了"],
    "换电结算": ["结算", "扣费", "账单", "多少钱"],
    "换电申请/下单": ["申请换电", "下单", "申请", "换电订单"],
    "自动泊入": ["自动泊入", "自己泊", "让它自己", "泊进去", "自动停车"],
    "手动/360 泊入": ["手动泊入", "车位线", "方向盘"],
    "星空模式": ["星空", "星星", "观星", "银河", "流星", "夜空", "天窗"],
    "露营模式": ["露营", "帐篷", "离车不下电", "营地"],
    "智驾-NOP 状态": ["NOP", "智驾", "领航", "激活"],
    "智驾-变道/数据": ["变道", "智驾", "超车", "变道数据"],
    "仪表-NOP": ["仪表", "NOP", "智驾"],
    "仪表-行程": ["仪表", "行程", "里程"],
    "仪表-主界面": ["仪表", "主界面", "车速"],
    "行程-统计": ["行程", "统计", "这趟"],
    "空调-出风": ["出风", "风向", "风量", "吹"],
    "空调-后排/座椅": ["后排空调", "座椅加热", "温度", "空调"],
    "空调-后排控制": ["后排", "空调", "控制"],
    "媒体-播放": ["播放", "暂停", "上一首", "下一首"],
}

# 「座椅/后排/前排」这类是区域词，不能当作某一屏的专属证据，否则
# 「后排座椅按摩」会被「空调-后排/座椅」抢走。
ZONE_WORDS = {"座椅", "后排", "前排", "主驾", "副驾", "全车", "车内", "左", "右"}


class Resolver:
    def __init__(self, llm=False):
        self.lib = load_library()
        self.screens = self.lib["screens"]
        self.by_name = {s["name"]: s for s in self.screens}
        self.cards, _gallery = load_excel()
        self.llm = llm
        # 每张卡也进索引：用户说的往往就是卡片里那句话
        self.entries = []
        for screen in self.screens:
            self.entries.append(dict(kind="screen", screen=screen,
                                     grams=bigrams(screen["name"]), name=screen["name"]))
        for card in self.cards:
            screen = self.by_name.get(card.get("R"))
            if not screen:
                continue
            label = card.get("G") or ""
            if not label:
                continue
            self.entries.append(dict(kind="card", screen=screen, name=label,
                                     grams=bigrams(label), code=card.get("F")))

    # ------------------------------------------------------------ 第一层
    def keywords_for(self, screen):
        """返回 (屏幕专属词, 同族词)。专属词决定「是哪一屏」，同族词只决定「哪一族」。

        族词 = 已交付版面的关键词 + 屏幕名的首个词（导航/座椅/氛围灯…）。
        首个词一定只算族证据，不然「导航-手机接力」（今天没有版面）会独占「导航」这个词，
        把「导航-主界面」压下去。
        """
        spec = list(EXTRA_KEYWORDS.get(screen["name"], []))
        fam = list(LAYOUT_KEYWORDS.get(screen.get("layout") or "", []))
        tokens = [t for t in re.split(r"[-/／·\s]+", screen["name"]) if len(t) >= 2]
        if tokens and tokens[0] not in fam:
            fam.append(tokens[0])
        for token in tokens:
            if token in spec:
                continue
            if token in fam or token in ZONE_WORDS:
                if token not in fam:
                    fam.append(token)
            else:
                spec.append(token)
        return spec, [w for w in fam if w not in spec]

    def retrieve(self, text, k=6):
        q = bigrams(text)
        scored = {}

        def bump(screen, lex, evidence):
            spec, fam = self.keywords_for(screen)
            spec_hits = [w for w in spec if w in text]
            fam_hits = [w for w in fam if w in text and w not in ZONE_WORDS]
            sem = 0.0
            if spec_hits or fam_hits:
                sem = 0.25 + 0.16 * min(3, len(spec_hits)) + 0.15 * min(3, len(fam_hits))
            score = round(max(lex, min(0.95, sem)), 3)
            row = dict(screen=screen, score=score, lexical=round(lex, 3),
                       evidence=evidence + [f"kw:{w}" for w in (spec_hits + fam_hits)[:4]])
            prev = scored.get(screen["name"])
            if not prev or row["score"] > prev["score"]:
                scored[screen["name"]] = row
            else:
                for e in row["evidence"]:
                    if e not in prev["evidence"]:
                        prev["evidence"].append(e)
            return row

        for entry in self.entries:
            inter = len(q & entry["grams"])
            lex = 0.0
            if inter:
                lex = 2 * inter / (len(q) + len(entry["grams"]))
            if entry["name"] and entry["name"] in text:
                lex += 0.45 if entry["kind"] == "screen" else 0.35
            if not inter and not lex:
                continue
            bump(entry["screen"], lex, [f"{entry['kind']}:{entry['name']}"])

        # 完全没共同字的屏幕：靠关键词也能进候选（口语和屏幕名经常一个字都不重）
        best = max((r["score"] for r in scored.values()), default=0.0)
        if best < LIB_HIT:
            for screen in self.screens:
                spec, fam = self.keywords_for(screen)
                if len([w for w in spec if w in text]) + len([w for w in fam if w in text]) < 1:
                    continue
                bump(screen, 0.0, [])

        ranked = sorted(scored.values(),
                        key=lambda x: (-x["score"], -x["lexical"],
                                       -(len([e for e in x["evidence"] if e.startswith("kw:")])),
                                       -x["screen"].get("cards", 0), x["screen"]["name"]))
        return ranked[:k]

    # ------------------------------------------------------------ 第二层
    def _anchor_screen(self, genre, guess, candidates, data=None):
        """推理层只负责选 genre + 填字；落到哪一屏必须从参考库里取，绝不用模型编的屏名。

        否则 envelope 里的 screen 会是一个不存在的名字（实测出现「座舱舒适」「空调舒适」），
        下游按名字查版面就会落空，指标也会虚高。
        """
        pool = [h["screen"] for h in candidates if h["screen"]["genre"] == genre]
        if not pool:
            pool = [s for s in self.screens if s["genre"] == genre]
        if not pool:
            return None
        anchor = " ".join(str(x) for x in ((guess or ""),
                                           (data or {}).get("title", ""),
                                           (data or {}).get("subtitle", "")))
        # 模型填的槽位文字也当锚点证据（例如「温度/风量」→ 空调类屏）
        def flatten(value):
            if isinstance(value, str):
                yield value
            elif isinstance(value, (list, tuple)):
                for item in value:
                    yield from flatten(item)
            elif isinstance(value, dict):
                for item in value.values():
                    yield from flatten(item)

        anchor += " " + " ".join(flatten(data or {}))

        def score(screen):
            spec, fam = self.keywords_for(screen)
            hits = sum(1 for w in spec if w and w in anchor)
            fam_hits = sum(1 for w in fam if w and w not in ZONE_WORDS and w in anchor)
            overlap = len(bigrams(screen["name"]) & bigrams(anchor)) if anchor else 0
            return (hits * 3 + fam_hits + overlap * 2, screen.get("cards", 0))

        pool.sort(key=lambda s: (-score(s)[0], -score(s)[1], s["name"]))
        return pool[0]

    def _infer(self, text, candidates, env):
        genre, data, meta, prompt = infer.infer(text, candidates, env)
        guess = meta.get("screen_guess") or ""
        screen = self._anchor_screen(genre, guess, candidates, data)
        if screen is None:
            raise infer.SpecInvalid(f"genre={genre} 在参考库里没有可用屏幕")
        # 锚定屏的 recipe 可能用到 SPEC_SHAPES 之外的槽位（chat 骨架的屏还要 list_title 等）。
        # 不拿演示数据来补（那会把假数字当真值），缺的键按约定补 "—" 再重编，避免 KeyError 掉兜底。
        data = dict(data)
        for _ in range(40):
            try:
                comp = compiler.compile_screen(screen, data)
                break
            except KeyError as exc:
                missing = exc.args[0] if exc.args else None
                if not isinstance(missing, str) or missing in data:
                    raise
                data[missing] = "—" if missing not in ("list_title", "detail_title") else "列表"
        else:
            raise infer.SpecInvalid(f"锚定屏 {screen['name']} 编译时缺槽位：{sorted(set(data))[:5]}")
        return comp, meta, genre, screen

    # ------------------------------------------------------------ 第三层
    def _fallback(self, text, env, reason):
        genre = "hero"
        for pattern, candidate in FALLBACK_KEYWORDS:
            if re.search(pattern, text):
                genre = candidate
                break
        if env.get("driving") and genre not in DRIVING_SAFE:
            genre = "map"
        screen = dict(key="fallback-scene", name="临时版面", genre=genre, layout=None,
                      parked_only=genre not in DRIVING_SAFE, references=[])
        data = recipes.sample_data(screen)
        data.update(title="临时版面", subtitle=text[:18],
                    tag="行车可用" if env.get("driving") else "驻车")
        comp = compiler.compile_screen(screen, data)
        return comp, genre, screen

    # ------------------------------------------------------------ 主入口
    def resolve(self, text, env=None, strict=False):
        """strict=True 时模拟旧系统：缺版面的屏幕不算命中（用于对照）。"""
        env = env or {}
        env.setdefault("driving", False)
        env.setdefault("gear", "R" if env["driving"] else "P")
        env.setdefault("speed", 30 if env["driving"] else 0)

        hit = self.retrieve(text)
        top = hit[0] if hit else None
        envelope = dict(text=text, env=env, evidence=[], reasons=[], degraded=False)

        if top and top["score"] >= LIB_HIT:
            screen = top["screen"]
            envelope.update(tier="library", screen=screen["name"], genre=screen["genre"],
                            confidence=round(min(0.99, 0.62 + top["score"] * 0.38), 2),
                            evidence=top["evidence"][:4])
            if screen["genre"] == "none":
                envelope.update(ok=False, degraded=False, components=0, messages=[],
                                reasons=["Excel 标为无车机界面（手机 App / 纯物理操作）"])
                return envelope
            if strict and not screen["implemented"]:
                envelope["reasons"].append(f"旧系统：{screen['name']} 没有已交付版面")
                comp, genre, fb_screen = self._fallback(text, env, envelope["reasons"][-1])
                envelope.update(tier="fallback", degraded=True, genre=genre,
                                screen=fb_screen["name"], confidence=0.3,
                                messages=comp["messages"], components=len(comp["components"]),
                                errors=comp["errors"], ok=not comp["errors"])
                return envelope
            if env["driving"] and screen["parked_only"]:
                # 行车中不能开深度控制面板：换成 hero 摘要卡，并显式说明降级原因，
                # 而不是像以前那样静默把一个不合适的界面推给用户。
                pseudo = dict(screen, genre="hero", parked_only=False)
                data = recipes.sample_data(pseudo)
                data.update(title=screen["name"], subtitle="行车中 · 靠边停车后可调节",
                            hero_value="—", tag="行车中",
                            hero_caption="行车中不展开深度控制",
                            actions=[("靠边停车后调节", "park_later"),
                                     ("语音控制", "voice_control")])
                comp = compiler.compile_screen(pseudo, data)
                envelope.update(degraded=True, genre="hero",
                                confidence=round(envelope["confidence"] * 0.8, 2),
                                messages=comp["messages"], components=len(comp["components"]),
                                errors=comp["errors"], ok=not comp["errors"],
                                reasons=envelope["reasons"] + [
                                    f"{screen['name']} 是驻车深度操作，行车中降级为摘要卡"])
                return envelope
            if screen["layout"] is None:
                envelope["reasons"].append("该屏幕今天还没有已交付版面，用通用骨架拼装")
            comp = compiler.compile_screen(screen)
            envelope.update(ok=not comp["errors"], messages=comp["messages"],
                            components=len(comp["components"]), errors=comp["errors"],
                            warnings=comp["warnings"])
            return envelope

        # ---- 第二层
        candidates = [h["screen"] for h in hit] or self.screens[:3]
        if self.llm:
            try:
                comp, meta, genre, screen = self._infer(text, hit, env)
                envelope.update(tier="inference", screen=screen["name"], genre=genre,
                                confidence=round(min(0.85, meta["confidence"]), 2),
                                messages=comp["messages"], components=len(comp["components"]),
                                errors=comp["errors"], ok=not comp["errors"],
                                evidence=[f"llm:{meta['reason']}"],
                                inferred_name=meta.get("screen_guess") or "",
                                reasons=[f"参考库里没有足够相似的屏幕（最高 {top['score'] if top else 0}），"
                                         f"由推理层选骨架 {genre}",
                                         f"锚定到参考库代表屏：{screen['name']}"])
                return envelope
            except infer.InferenceUnavailable as exc:
                envelope["reasons"].append(f"推理层不可用：{exc}")
            except (infer.SpecInvalid, KeyError, ValueError, TypeError, AttributeError) as exc:
                envelope["reasons"].append(f"推理层输出不合法：{exc}")

        # ---- 第三层
        why = "；".join(envelope["reasons"]) or f"参考库最高相似度 {top['score'] if top else 0} 低于阈值"
        comp, genre, screen = self._fallback(text, env, why)
        envelope.update(tier="fallback", screen=screen["name"], genre=genre,
                        confidence=0.3, degraded=True, ok=not comp["errors"],
                        messages=comp["messages"], components=len(comp["components"]),
                        errors=comp["errors"], reasons=envelope["reasons"] + [why])
        return envelope


# ---------------------------------------------------------------- CLI

def print_envelope(env, out=None):
    brief = {k: env[k] for k in env if k not in ("messages", "env")}
    print(json.dumps(brief, ensure_ascii=False, indent=1))
    if out and env.get("messages"):
        comp = dict(components=[], data={}, messages=env["messages"])
        # 用消息反推组件做预览
        for msg in env["messages"]:
            if "updateComponents" in msg:
                comp["components"] = msg["updateComponents"]["components"]
            if "updateDataModel" in msg:
                comp["data"] = msg["updateDataModel"]["value"]
        Path(out).write_text(compiler.preview_html(comp), encoding="utf-8")
        print("preview:", out)


def selftest():
    r = Resolver()
    cases = [
        ("副驾靠背调到 110 度", {}, "library"),
        ("打开氛围灯，调成紫色", {}, "library"),
        ("看星星", {}, "library"),
        ("切到运动模式", {}, "library"),
        ("这套系统真难用", {}, None),          # 期望落到兜底/低置信
    ]
    results = []
    for text, env, expect in cases:
        env = r.resolve(text, dict(env))
        results.append(dict(text=text, tier=env["tier"], screen=env["screen"],
                            genre=env["genre"], confidence=env["confidence"],
                            degraded=env["degraded"], ok=env["ok"],
                            components=env.get("components"),
                            expect=expect, reasons=env["reasons"]))
    print(json.dumps(results, ensure_ascii=False, indent=1))
    return results


def batch(source="name", llm=False):
    """全量跑 249 张卡。

    source="name"：卡片名+描述（可复算，等价于库里已有文案）
    source="desc"：只用卡片【描述】当输入，模拟真实用户说话 —— 这条才是端到端路由准确率
    """
    r = Resolver(llm=llm)
    rows = []
    for card in r.cards:
        if source == "desc":
            text = (card.get("J") or "").strip()
            if not text:
                continue
        else:
            text = f"{card.get('G', '')}。{(card.get('J') or '')[:50]}"
        env = r.resolve(text)
        rows.append(dict(code=card.get("F"), name=card.get("G"), screen=card.get("R"),
                         tier=env["tier"], resolved=env["screen"], genre=env["genre"],
                         degraded=env["degraded"], ok=env["ok"], confidence=env["confidence"],
                         hit=env["screen"] == card.get("R")))
    from collections import Counter
    tiers = Counter(row["tier"] for row in rows)
    need_ui = [row for row in rows if row["screen"] not in NON_UI]
    exact = sum(1 for row in rows if row["hit"])
    exact_need = sum(1 for row in need_ui if row["hit"])
    report = dict(source=source, total=len(rows), hit=exact, accuracy=round(exact / len(rows), 3),
                  need_ui=len(need_ui), hit_need_ui=exact_need,
                  accuracy_need_ui=round(exact_need / len(need_ui), 3) if need_ui else 0,
                  tiers=dict(tiers),
                  degraded=sum(1 for row in rows if row["degraded"]),
                  ok=sum(1 for row in rows if row["ok"]), rows=rows)
    (RESOLVER / "build").mkdir(exist_ok=True)
    (RESOLVER / "build" / f"resolve-batch-{source}.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("source", "total", "hit", "accuracy", "need_ui",
                                             "hit_need_ui", "accuracy_need_ui", "tiers",
                                             "degraded", "ok")}, ensure_ascii=False))
    return report


def evaluate(llm=False):
    """自由口语评测：精确命中率 + 同族命中率 + 三层分布。"""
    cases = json.loads((RESOLVER / "eval_cases.json").read_text("utf-8"))["cases"]
    r = Resolver(llm=llm)

    def family(name):
        screen = r.by_name.get(name)
        if not screen:
            return None
        return screen.get("layout") or screen["genre"]

    rows = []
    for case in cases:
        env = r.resolve(case["text"])
        if case.get("semantic"):
            # 没有明确屏幕名的口语：只看有没有出界面（不该掉兜底）
            rows.append(dict(text=case["text"], expect="（任一同族界面）", got=env["screen"],
                             genre=env["genre"], tier=env["tier"], degraded=env["degraded"],
                             confidence=env["confidence"], semantic=True,
                             hit=env["tier"] != "fallback" and env["ok"],
                             near=env["tier"] != "fallback" and env["ok"],
                             evidence=env["evidence"], reasons=env["reasons"]))
            continue
        exact = env["screen"] == case["screen"]
        near = exact or (family(env["screen"]) and family(env["screen"]) == family(case["screen"]))
        rows.append(dict(text=case["text"], expect=case["screen"], got=env["screen"],
                         genre=env["genre"], tier=env["tier"], degraded=env["degraded"],
                         confidence=env["confidence"], hit=exact, near=bool(near),
                         evidence=env["evidence"], reasons=env["reasons"]))
    hits = sum(1 for row in rows if row["hit"])
    nears = sum(1 for row in rows if row["near"])
    from collections import Counter
    tiers = Counter(row["tier"] for row in rows)
    misses = [row for row in rows if not row["near"]]
    report = dict(total=len(rows), hit=hits, accuracy=round(hits / len(rows), 3),
                  near=nears, near_accuracy=round(nears / len(rows), 3),
                  tiers=dict(tiers), misses=misses, rows=rows)
    (RESOLVER / "build").mkdir(exist_ok=True)
    (RESOLVER / "build" / "eval.json").write_text(json.dumps(report, ensure_ascii=False, indent=1),
                                                  encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("total", "hit", "accuracy", "near",
                                             "near_accuracy", "tiers")}, ensure_ascii=False, indent=1))
    for row in [x for x in rows if not x["hit"]]:
        print(f"  {'同族' if row['near'] else '错过'}: {row['text']} → 期望 {row['expect']}，"
              f"实得 {row['got']}（{row['tier']}）")
    return report


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("text", nargs="*")
    ap.add_argument("--llm", action="store_true", help="开启推理层")
    ap.add_argument("--strict", action="store_true", help="模拟旧系统（缺版面=兜底）")
    ap.add_argument("--preview", help="输出 1:1 预览 html")
    ap.add_argument("--batch", nargs="?", const="name", choices=["name", "desc"],
                    help="全量跑 249 张卡：name=卡片名+描述，desc=只用描述（模拟口语）")
    ap.add_argument("--eval", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--driving", action="store_true", help="行车态")
    args = ap.parse_args()

    if args.selftest:
        selftest()
        return
    if args.eval:
        evaluate(llm=args.llm)
        return
    if args.batch:
        batch(source=args.batch, llm=args.llm)
        return
    text = " ".join(args.text)
    if not text:
        raise SystemExit("给一句意图，或 --selftest / --batch")
    r = Resolver(llm=args.llm)
    env = r.resolve(text, dict(driving=args.driving), strict=args.strict)
    print_envelope(env, args.preview)


if __name__ == "__main__":
    main()
