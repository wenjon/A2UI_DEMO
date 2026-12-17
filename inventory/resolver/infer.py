"""推理层：参考库没命中时，让 LLM 做「选骨架 + 填槽位」的选择题。

提示词在 `prompts/scene-spec.md`。这一层不生成坐标、不生成代码，只产出 scene-spec JSON，
再由 `recipes.py` 编译——所以 LLM 出错时错在「选错骨架 / 填错字」，
不会错在「画出一团乱七八糟的图形」。

模型端点 / 模型名 / Key 读取 `config/a2ui.properties`（环境变量可覆盖）。
不可用时抛 `InferenceUnavailable`，由 `resolve.py` 落到兜底层。
"""
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_DIR = REPO_ROOT / "config"
if str(CONFIG_DIR) not in sys.path:
    sys.path.insert(0, str(CONFIG_DIR))
import a2ui_config  # noqa: E402

_LLM = a2ui_config.load_llm_settings()
LLM_BASE = _LLM["base_url"].rstrip("/")
LLM_MODEL = _LLM["model"]
LLM_API_KEY = _LLM["api_key"]
PROMPT_MD = Path(__file__).resolve().parent / "prompts" / "scene-spec.md"

GENRES = ["hero", "control", "picker", "map", "camera", "list",
          "timeline", "hud", "settings", "chat", "grid", "imm"]

# 每种骨架的槽位规格：(名字, 类型, 元素数下限, 元素数上限, 元素元数)
SPEC_SHAPES = {
    "hero": [("hero_value", "str"), ("hero_caption", "str"),
             ("actions", "list2", 1, 2, 2), ("stats", "list2", 1, 3, 2)],
    "control": [("zone", "str"), ("tiles", "list3", 3, 6, 3), ("actions", "list2", 1, 4, 2)],
    "picker": [("preview_caption", "str"), ("options", "list2", 2, 6, 2), ("actions", "list2", 1, 2, 2)],
    "map": [("card_title", "str"), ("card_value", "str"), ("card_sub", "str"),
            ("stats", "list2", 3, 3, 2), ("actions", "list2", 1, 2, 2)],
    "camera": [("hero_value", "str"), ("hero_caption", "str"), ("actions", "list2", 1, 4, 2)],
    "list": [("list_title", "str"), ("rows", "list3", 1, 5, 3), ("detail_title", "str"),
             ("detail_value", "str"), ("detail_sub", "str"), ("stats", "list2", 1, 3, 2),
             ("actions", "list2", 1, 2, 2)],
    "timeline": [("chart_title", "str"), ("axis", "list1", 2, 6, 1), ("stats", "list2", 1, 3, 2)],
    "hud": [("hero_value", "str"), ("hero_caption", "str"), ("stats", "list2", 1, 4, 2),
            ("card_title", "str"), ("card_value", "str")],
    "settings": [("groups", "list1", 1, 2, 1), ("rows", "list3", 3, 6, 3)],
    "chat": [("bubbles", "list2", 1, 3, 2), ("actions", "list2", 1, 3, 2)],
    "grid": [("list_title", "str"), ("rows", "list2", 2, 8, 2)],
    "imm": [("hero_caption", "str"), ("stats", "list2", 1, 3, 2)],
}

DEFAULTS = {
    "hero_value": "—", "hero_caption": "", "card_title": "", "card_value": "—",
    "card_sub": "", "list_title": "列表", "detail_title": "详情", "detail_value": "—",
    "detail_sub": "", "chart_title": "", "zone": "主驾", "preview_caption": "",
    "groups": ["基础", "高级"],
}


class InferenceUnavailable(RuntimeError):
    pass


class SpecInvalid(ValueError):
    pass


def load_prompt():
    return PROMPT_MD.read_text("utf-8")


def build_messages(text, candidates, env):
    """把 md 提示词拆成 system / user 两段。"""
    md = load_prompt()
    system = md.split("## system", 1)[1].split("## user（模板）", 1)[0].strip()
    env_line = f"{env.get('gear', 'P')} 挡 · {env.get('speed', 0)} km/h · " \
               f"{'行车中' if env.get('driving') else '驻车'}"
    cand_lines = []
    for i, c in enumerate(candidates[:3], start=1):
        ref = c.get("references") or []
        ref_text = "、".join(f"{r['screen']}：{r['desc']}" for r in ref[:1]) or "（图库暂无截图）"
        cand_lines.append(f"{i}. {c['name']} | genre={c['genre']} | 参考截图：{ref_text}")
    user = (f"用户意图：{text}\n环境：{env_line}\n"
            f"参考图库里最接近的 3 个屏幕（只看风格，不要改 genre 闭集）：\n"
            + "\n".join(cand_lines) + "\n\n请输出 scene-spec JSON。")
    return system, user


def call_llm(system, user, timeout=90, retries=2):
    """调本地模型。空回复/连接失败都重试，最终仍失败就抛 InferenceUnavailable 交给兜底层。"""
    return call_llm_messages([{"role": "system", "content": system},
                              {"role": "user", "content": user}],
                             timeout=timeout, retries=retries)


def call_llm_messages(messages, timeout=90, retries=2):
    if not LLM_BASE or not LLM_MODEL:
        raise InferenceUnavailable("未配置 llm.baseUrl / llm.model（请检查 config/a2ui.properties）")
    headers = {"Content-Type": "application/json"}
    if LLM_API_KEY:
        headers["Authorization"] = "Bearer " + LLM_API_KEY
    url = LLM_BASE + "/v1/chat/completions"
    body = json.dumps({
        "model": LLM_MODEL,
        "messages": messages,
        "temperature": 0.0,
        "max_tokens": 900,
    }).encode("utf-8")
    last = None
    for _ in range(retries):
        req = urllib.request.Request(url, data=body, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            last = f"本地模型不可用：{exc}"
            continue
        try:
            message = payload["choices"][0]["message"]
        except (KeyError, IndexError, TypeError):
            last = f"模型响应结构异常：{str(payload)[:120]}"
            continue
        content = message.get("content") or message.get("reasoning_content")
        if not content:
            last = "模型返回空内容"
            continue
        return content, payload.get("usage") or {}
    raise InferenceUnavailable(last or "模型无响应")


def parse_spec(content):
    """从模型输出里抠出 JSON 对象（容忍 ```json 围栏与前后废话）。"""
    if not content or not str(content).strip():
        raise SpecInvalid("模型返回空内容")
    text = str(content).strip()
    if "```" in text:
        parts = text.split("```")
        for part in parts:
            part = part.strip()
            if part.startswith("json"):
                part = part[4:].strip()
            if part.startswith("{"):
                text = part
                break
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise SpecInvalid("输出里没有 JSON 对象")
    spec = json.loads(text[start:end + 1])
    if not isinstance(spec, dict):
        raise SpecInvalid("scene-spec 不是对象")
    return spec


def normalize_spec(spec, env):
    """校验 + 补默认值。返回可交给 recipes 的 data 字典。

    这里做的是「不信任 LLM」的收口：骨架必须在闭集里、行车态不许选驻车深度骨架、
    列表元素数不够就补占位、类型不对就转字符串。
    """
    genre = spec.get("genre")
    if genre not in GENRES:
        raise SpecInvalid(f"genre 不在闭集：{genre!r}")
    if env.get("driving") and genre in ("control", "picker", "imm", "camera"):
        raise SpecInvalid(f"行车态不允许 {genre} 骨架")

    slots = spec.get("slots") or {}
    data = {
        "title": str(spec.get("title") or "")[:12],
        "subtitle": str(spec.get("subtitle") or "")[:24],
        "tag": "行车可用" if not env.get("driving") else "行车中",
        "clock": env.get("clock", "10:21"),
        "status": env.get("status", "5G · 84%"),
    }
    for field in SPEC_SHAPES[genre]:
        name, kind = field[0], field[1]
        value = slots.get(name, DEFAULTS.get(name))
        if kind == "str":
            data[name] = str(value if value is not None else DEFAULTS.get(name, ""))[:40]
            continue
        _min, _max, arity = field[2], field[3], field[4]
        rows = []
        if isinstance(value, list):
            for row in value[:_max]:
                if kind == "list1":
                    rows.append(str(row))
                else:
                    cells = row if isinstance(row, (list, tuple)) else [row]
                    cells = [str(c) for c in cells]
                    while len(cells) < arity:
                        cells.append("" if arity == 2 else "—")
                    if arity == 2 and name == "options":
                        cells[1] = bool(cells[1]) and cells[1] not in ("False", "0", "")
                    if arity == 3 and name == "rows":
                        cells[2] = cells[2] not in ("False", "0", "")
                    rows.append(tuple(cells[:arity]))
        while len(rows) < _min:
            filler = ("—", "") if arity == 2 else ("—", "—", False)
            rows.append(filler[:arity] if arity > 1 else "—")
        data[name] = rows
    return genre, data


def infer(text, candidates, env, rounds=3):
    """一次完整推理：prompt → LLM → 校验 → 数据，最多自我修 2 轮。

    校验失败时把「你错在哪」追加进对话再要一次 JSON，比直接掉兜底命中率高得多；
    仍然失败就抛出去，由 resolve 落到第三层。
    """
    system, user = build_messages(text, candidates, env)
    messages = [{"role": "system", "content": system},
                {"role": "user", "content": user}]
    last_error = None
    raw, usage = "", {}
    for attempt in range(rounds):
        raw, usage = call_llm_messages(messages)
        try:
            spec = parse_spec(raw)
            genre, data = normalize_spec(spec, env)
        except (SpecInvalid, ValueError, TypeError, KeyError) as exc:
            last_error = exc
            nudge = ("请只输出一个合法 JSON 对象，genre 必须是闭集之一，不要解释、不要 Markdown。")
            if attempt >= 1:
                nudge += ("如果你不确定用什么骨架，就输出 "
                          '{"genre":"hero","title":"临时卡片","slots":{},"confidence":0.4}'
                          "，绝不要输出没有 JSON 的回复。")
            messages = messages + [
                {"role": "assistant", "content": raw[:600]},
                {"role": "user", "content": f"上面的输出不合法：{exc}。" + nudge},
            ]
            continue
        meta = dict(confidence=float(spec.get("confidence") or 0.55),
                    reason=str(spec.get("reason") or "")[:120],
                    screen_guess=str(spec.get("screen_guess") or ""),
                    raw=raw, usage=usage, attempts=attempt + 1)
        return genre, data, meta, (system, user)
    raise last_error or SpecInvalid("推理层两次都没给出合法 JSON")

