"""六族 HMI 版面声明（1920×1200 设计空间）。

只放坐标、单元件引用、文字槽（字面量或数据绑定路径）、热区与默认数据；
编译器（assemble.py）据此产出 A2UI v0.9 消息与预览图。
"""

TEXT = "#E8EEF8"
SUB = "#9FB0C8"
ACCENT = "#36E0C8"
ACCENT2 = "#4A8DFF"
WARN = "#FFB454"


def text(x, y, size, txt=None, path=None, color=TEXT, align="left", font="cn", bold=True, width=None):
    item = dict(kind="text", x=x, y=y, size=size, color=color, align=align, font=font, bold=bold)
    if txt is not None:
        item["text"] = txt
    if path is not None:
        item["path"] = path
    if width is not None:
        item["width"] = width
    return item


def asset(key, x, y, w, h):
    return dict(kind="asset", asset=key, x=x, y=y, width=w, height=h)


def hot(x, y, w, h, action, label, bind=None):
    item = dict(kind="hotspot", x=x, y=y, width=w, height=h, action=action, label=label)
    if bind:
        item["bind"] = bind
    return item


def label(x, y, w, h, txt, size, color=TEXT, bold=True, font="cn", path=None):
    """控件内文字：水平居中 + 垂直居中。

    HmiText 没有 valign，渲染时 height = round(size*1.3)、top = y，
    所以垂直居中必须由布局侧算出偏移，不能让手写 y 碰运气。
    """
    off = round((h - round(size * 1.3)) / 2)
    return text(x, y + off, size, txt=txt, path=path, color=color,
                align="center", font=font, bold=bold, width=w)


def btn(x, y, caption, action, primary=True, w=240):
    key = "btn-primary" if primary else "btn-ghost"
    return [asset(key, x, y, w, 64),
            label(x, y, w, 64, caption, 24),
            hot(x, y, w, 64, action, caption)]


def tile(x, y, title, value_path, sub, action, bind=None, active=False):
    """380×220 瓦片：图标环 + 标题/数值/说明。"""
    return [
        asset("tile-active" if active else "tile", x, y, 380, 220),
        text(x + 112, y + 34, 30, txt=title),
        text(x + 112, y + 84, 36, path=value_path, color=ACCENT, font="num"),
        text(x + 112, y + 138, 20, txt=sub, color=SUB, bold=False),
        hot(x, y, 380, 220, action, title, bind),
    ]


def stat(x, y, title, path):
    return [
        asset("stat-block", x, y, 300, 120),
        text(x + 20, y + 16, 20, txt=title, color=SUB, bold=False),
        text(x + 20, y + 50, 38, path=path, color=TEXT, font="num"),
    ]


def header(title, subtitle, right):
    return [
        text(72, 44, 46, txt=title),
        text(72, 106, 22, txt=subtitle, color=SUB, bold=False),
        text(1528, 50, 22, txt=right, color=SUB, align="right", font="num", bold=False, width=320),
    ]


FAMILIES = {}

# ---------------------------------------------------------------- 座椅
seat = dict(
    key="seat", title="座椅调节", subtitle="位置调节 · 主驾 / 副驾 / 后排 · 驻车全屏",
    right="12-01 21:20 · 驻车",
    data={"seat": dict(zone="主驾", recline="118°", legrest="已展开", heat="2 档",
                       vent="1 档", massage="波浪", preset="驾驶位置", cushion="510 mm", backrest="640 mm")},
    required=["hero-seat", "tile", "seg-3", "slider", "btn-ghost", "toggle-on"],
    items=[],
)
seat["items"] = [asset("screen-base", 0, 0, 1920, 1200)] + header(seat["title"], seat["subtitle"], seat["right"]) + [
    asset("hero-seat", 80, 190, 760, 438),
    text(80, 644, 20, txt="座椅 3D 示意 · 主驾", color=SUB, bold=False),
    text(80, 684, 24, txt="当前记忆位置", color=ACCENT, bold=False),
    text(80, 720, 32, path="/seat/preset"),
    text(80, 776, 22, txt="长按可更新记忆位置 · 驻车可调", color=SUB, bold=False),
    asset("stat-block", 80, 836, 300, 120),
    text(100, 852, 20, txt="坐垫长度", color=SUB, bold=False),
    text(100, 886, 38, path="/seat/cushion", font="num"),
    asset("stat-block", 400, 836, 300, 120),
    text(420, 852, 20, txt="靠背高度", color=SUB, bold=False),
    text(420, 886, 38, path="/seat/backrest", font="num"),
    asset("seg-3", 880, 940, 480, 64),
    text(940, 956, 26, txt="主驾", align="center"),
    text(1100, 956, 26, txt="副驾", color=SUB, align="center", bold=False),
    text(1260, 956, 26, txt="后排", color=SUB, align="center", bold=False),
    text(880, 1016, 22, txt="靠背角度", color=SUB, bold=False),
    text(1300, 1016, 24, path="/seat/recline", color=ACCENT, font="num"),
    asset("slider", 880, 1050, 420, 32),
    asset("toggle-on", 1520, 940, 96, 48),
    text(1640, 952, 24, txt="通风", bold=False),
    asset("toggle-off", 1520, 1016, 96, 48),
    text(1640, 1028, 24, txt="加热", color=SUB, bold=False),
    hot(880, 940, 480, 64, "seat.zone", "切换主驾/副驾/后排"),
    hot(880, 1044, 420, 64, "seat.recline", "拖动靠背角度", "/seat/reclineOpen"),
    hot(1520, 940, 96, 48, "seat.vent", "通风开关", "/seat/ventOpen"),
    hot(1520, 1016, 96, 48, "seat.heat", "加热开关", "/seat/heatOpen"),
] + btn(600, 684, "一键复位", "seat.preset", primary=False, w=200) + tile(880, 190, "靠背调节", "/seat/recline", "前倾 / 后仰 · 4° 步进", "seat.recline.set") \
  + tile(1284, 190, "腿托", "/seat/legrest", "展开 / 收起", "seat.legrest") \
  + tile(880, 434, "加热", "/seat/heat", "主驾坐垫 + 靠背", "seat.heat.set", "/seat/heatOpen") \
  + tile(1284, 434, "通风", "/seat/vent", "坐垫吸风 · 低噪", "seat.vent.set", "/seat/ventOpen", active=True) \
  + tile(880, 678, "按摩", "/seat/massage", "波浪 / 腰部 / 肩部", "seat.massage") \
  + tile(1284, 678, "复位", "/seat/preset", "回到驾驶位置", "seat.reset")
FAMILIES["seat"] = seat

# ---------------------------------------------------------------- 空间
space = dict(
    key="space", title="空间与装载", subtitle="整车空间 · 座椅布局 · 行李厢",
    right="12-01 21:22 · 驻车",
    data={"space": dict(front="980 mm", rear="905 mm", head="1005 mm", trunk="579 L", layout="5 座")},
    required=["hero-vehicle", "stat-block", "seg-2", "btn-primary", "btn-ghost"],
    items=[],
)
space["items"] = [asset("screen-base", 0, 0, 1920, 1200)] + header(space["title"], space["subtitle"], space["right"]) + [
    asset("hero-vehicle", 80, 210, 820, 340),
    text(80, 566, 20, txt="3D 车模 · 俯视 / 侧视可切换", color=SUB, bold=False),
    text(80, 620, 26, txt="前排腿部空间", color=SUB, bold=False),
    text(80, 660, 52, path="/space/front", color=ACCENT, font="num"),
    text(80, 742, 26, txt="后排腿部空间", color=SUB, bold=False),
    text(80, 782, 52, path="/space/rear", color=ACCENT, font="num"),
    asset("seg-2", 1000, 470, 320, 64),
    text(1080, 486, 26, txt="5 座", align="center"),
    text(1240, 486, 26, txt="6 座", color=SUB, align="center", bold=False),
    asset("list-row", 1000, 700, 900, 96),
    text(1040, 712, 22, txt="座椅布局", color=SUB, bold=False),
    text(1040, 742, 26, path="/space/layout"),
    asset("list-row", 1000, 810, 900, 96),
    text(1040, 822, 22, txt="行李厢容积", color=SUB, bold=False),
    text(1040, 852, 26, path="/space/trunk"),
    text(1000, 940, 22, txt="空间数据来自车辆配置；不随驾驶状态变化", color=SUB, bold=False),
    hot(1000, 470, 320, 64, "space.layout", "切换 5 座 / 6 座"),
    hot(1000, 700, 900, 206, "space.detail", "查看空间与装载说明"),
] + stat(1000, 190, "前排腿部", "/space/front") + stat(1340, 190, "后排腿部", "/space/rear") \
  + stat(1000, 330, "头部空间", "/space/head") + stat(1340, 330, "行李厢", "/space/trunk") \
  + btn(1000, 570, "切换布局", "space.confirm") + btn(1270, 570, "3D 查看", "space.view3d", primary=False)
FAMILIES["space"] = space

# ---------------------------------------------------------------- 守卫
guard = dict(
    key="guard", title="守卫模式", subtitle="实时监控 · 事件记录 · 紧急录像 · 驻车全屏",
    right="12-01 21:24 · 离车",
    data={"guard": dict(state="正在录像", clips="3 段", last="18:42 异常震动", storage="32 GB · 78%")},
    required=["status-pill", "list-thumb", "list-row", "btn-primary", "btn-ghost"],
    items=[],
)
guard["items"] = [asset("screen-base", 0, 0, 1920, 1200)] + header(guard["title"], guard["subtitle"], guard["right"]) + [
    asset("status-pill", 80, 200, 140, 36),
    text(112, 208, 18, txt="正在录像", color=ACCENT, bold=False),
    text(80, 256, 44, path="/guard/state"),
    text(80, 318, 22, txt="车辆锁车后持续监测，异常时自动录像并推送 App", color=SUB, bold=False),
    asset("list-thumb", 80, 390, 180, 180),
    text(80, 586, 22, txt="18:42 异常震动"),
    asset("list-thumb", 280, 390, 180, 180),
    text(280, 586, 22, txt="17:05 靠近提醒", color=SUB, bold=False),
    text(80, 660, 22, txt="记录片段", color=SUB, bold=False),
    text(180, 660, 24, path="/guard/clips", color=ACCENT, font="num"),
    text(80, 700, 22, txt="存储", color=SUB, bold=False),
    text(150, 700, 24, path="/guard/storage", font="num"),
    asset("list-row", 760, 190, 1080, 96),
    text(800, 204, 22, txt="18:42 · 异常震动", color=WARN, bold=False),
    text(800, 236, 26, txt="主驾侧 · 已保存 12 秒片段"),
    asset("list-row", 760, 300, 1080, 96),
    text(800, 314, 22, txt="17:05 · 靠近提醒", color=SUB, bold=False),
    text(800, 346, 26, txt="前保险杠 · 已保存 8 秒片段"),
    asset("list-row", 760, 410, 1080, 96),
    text(800, 424, 22, txt="16:20 · 正常锁车", color=SUB, bold=False),
    text(800, 456, 26, txt="守卫模式已激活"),
    text(760, 540, 22, txt="导出到 U 盘需驻车；紧急录像可在离车状态触发", color=SUB, bold=False),
    asset("list-row", 80, 760, 640, 96),
    text(120, 772, 22, txt="自动推送", color=SUB, bold=False),
    text(120, 802, 26, txt="18:42 已推送 App · 3 台设备"),
    asset("list-row", 80, 870, 640, 96),
    text(120, 882, 22, txt="存储策略", color=SUB, bold=False),
    text(120, 912, 26, txt="循环覆盖 30 天 · 紧急片段锁定"),
] + btn(760, 610, "导出片段", "guard.export", primary=False) + btn(1030, 610, "紧急录像", "guard.record") + [
    hot(760, 190, 1080, 316, "guard.clip", "查看事件片段"),
    hot(80, 380, 380, 220, "guard.clip.live", "查看实时画面"),
]
FAMILIES["guard"] = guard

# ---------------------------------------------------------------- 语音
voice = dict(
    key="voice", title="NOMI 语音", subtitle="唤醒 · 连续对话 · 可见即可说 · 驻车全屏",
    right="12-01 21:26 · 行驶可用",
    data={"voice": dict(wake="你好 NOMI", continuous="开", visible="开", zone="全车", history="3 条")},
    required=["voice-orb", "tile", "toggle-on", "toggle-off"],
    items=[],
)
voice["items"] = [asset("screen-base", 0, 0, 1920, 1200)] + header(voice["title"], voice["subtitle"], voice["right"]) + [
    asset("voice-orb", 760, 180, 400, 400),
    text(520, 600, 30, txt="“把空调调到 24 度”", align="center", color=SUB, bold=False, width=880),
    text(520, 650, 32, txt="已调到 24 度，主驾座椅通风已打开", align="center", color=ACCENT, width=880),
    asset("toggle-on", 80, 1020, 96, 48),
    text(196, 1032, 24, txt="连续对话", bold=False),
    asset("toggle-off", 420, 1020, 96, 48),
    text(536, 1032, 24, txt="可见即可说", color=SUB, bold=False),
    text(760, 1032, 22, txt="音区：全车 · 历史指令 3 条", color=SUB, bold=False),
    hot(80, 1020, 96, 48, "voice.continuous", "连续对话开关", "/voice/continuousOpen"),
    hot(420, 1020, 96, 48, "voice.visible", "可见即可说开关", "/voice/visibleOpen"),
] + tile(80, 780, "唤醒词", "/voice/wake", "自定义唤醒词", "voice.wake") \
  + tile(480, 780, "连续对话", "/voice/continuous", "一次唤醒多轮", "voice.continuous.set") \
  + tile(880, 780, "可见即可说", "/voice/visible", "屏幕上看到的都能说", "voice.visible.set") \
  + tile(1280, 780, "音区", "/voice/zone", "全车 / 主驾 / 副驾", "voice.zone")
FAMILIES["voice"] = voice

# ---------------------------------------------------------------- 换电
swap = dict(
    key="swap", title="换电", subtitle="站点 · 排队 · 流程",
    right="12-01 21:28 · 驻车",
    data={"swap": dict(soc="68%", station="上海维风大楼", distance="22 km", queue="2 辆",
                       eta="8 分钟", stage="换电中", price="180 元/次")},
    required=["battery-ring", "step-node-on", "step-node-off", "step-line", "tile-active", "stat-block"],
    items=[],
)
swap["items"] = [asset("screen-base", 0, 0, 1920, 1200)] + header(swap["title"], swap["subtitle"], swap["right"]) + [
    asset("battery-ring", 100, 210, 320, 320),
    text(120, 330, 60, path="/swap/soc", align="center", color=ACCENT, font="num", width=280),
    text(120, 404, 22, txt="当前电量", align="center", color=SUB, bold=False, width=280),
    asset("step-node-on", 560, 250, 64, 64),
    asset("step-line", 628, 280, 180, 4),
    asset("step-node-on", 812, 250, 64, 64),
    asset("step-line", 880, 280, 180, 4),
    asset("step-node-off", 1064, 250, 64, 64),
    text(500, 340, 24, txt="车辆自检", align="center", width=184),
    text(752, 340, 24, txt="换电中", align="center", color=ACCENT, width=184),
    text(1004, 340, 24, txt="车辆重启", align="center", color=SUB, bold=False, width=184),
    text(342, 600, 26, path="/swap/stage", align="center", color=ACCENT, width=520),
    text(342, 646, 22, txt="换电时车辆将自动熄屏 · 请勿开门", color=SUB, bold=False, align="center", width=520),
    asset("tile-active", 1200, 190, 380, 220),
    text(1328, 224, 28, txt="站点"),
    text(1328, 272, 34, path="/swap/station"),
    text(1328, 330, 22, path="/swap/distance", color=SUB, bold=False),
    text(1200, 700, 22, txt="支持卡券抵扣 · 换电权益自动核销", color=SUB, bold=False),
    asset("list-row", 80, 700, 720, 96),
    text(120, 712, 22, txt="换电权益", color=SUB, bold=False),
    text(120, 742, 26, txt="本月剩余 4 次 · 有效期至 12-31"),
    asset("list-row", 80, 810, 720, 96),
    text(120, 822, 22, txt="上次换电", color=SUB, bold=False),
    text(120, 852, 26, txt="11-28 上海维风大楼 · 用时 5 分钟"),
    hot(80, 700, 720, 206, "swap.records", "查看换电记录"),
] + stat(1200, 450, "排队", "/swap/queue") + stat(1520, 450, "预计", "/swap/eta") \
  + btn(1200, 610, "取消订单", "swap.cancel.order", primary=False) + btn(1470, 610, "服务热线", "swap.hotline") + [
    hot(812, 250, 540, 64, "swap.cancel", "取消换电"),
    hot(1200, 190, 380, 220, "swap.station", "查看站点详情"),
]
FAMILIES["swap"] = swap

# ---------------------------------------------------------------- 行程
trip = dict(
    key="trip", title="行程与能耗", subtitle="本次行程 · 能耗曲线 · 历史 · 驻车全屏",
    right="12-01 21:30 · 驻车",
    data={"trip": dict(distance="126.4 km", avg="14.9 kWh/100km", cost="¥ 22.6",
                       last1="通勤 · 42.6 km", last2="往返机场 · 83.8 km", last3="露营往返 · 已同步 App")},
    required=["chart-grid", "spark-area", "stat-block", "list-row", "bar-pair"],
    items=[],
)
trip["items"] = [asset("screen-base", 0, 0, 1920, 1200)] + header(trip["title"], trip["subtitle"], trip["right"]) + [
    text(80, 176, 28, txt="本次行程能耗"),
    text(560, 182, 22, txt="近 30 分钟", color=SUB, align="right", bold=False, width=280),
    asset("chart-grid", 80, 220, 760, 280),
    asset("spark-area", 80, 220, 760, 280),
    text(80, 516, 20, txt="单位：kWh/100km · 折线为瞬时值", color=SUB, bold=False),
    asset("bar-pair", 1240, 190, 240, 120),
    text(1240, 320, 20, txt="本次 / 上次", color=SUB, bold=False),
    asset("list-row", 880, 620, 900, 96),
    text(920, 634, 22, txt="12-01", color=SUB, bold=False),
    text(1000, 634, 24, path="/trip/last1", align="left"),
    asset("list-row", 880, 730, 900, 96),
    text(920, 744, 22, txt="11-30", color=SUB, bold=False),
    text(1000, 744, 24, path="/trip/last2"),
    asset("list-row", 880, 840, 900, 96),
    text(920, 854, 22, txt="11-28", color=SUB, bold=False),
    text(1000, 854, 24, path="/trip/last3"),
    text(880, 950, 22, txt="能耗数据来自车端统计；单次行程按上电到下电计算", color=SUB, bold=False),
    hot(880, 620, 900, 316, "trip.history", "查看历史行程详情"),
    hot(1240, 190, 240, 120, "trip.compare", "切换对比口径"),
] + stat(880, 190, "本次里程", "/trip/distance") + stat(880, 330, "平均电耗", "/trip/avg") \
  + stat(880, 470, "电费", "/trip/cost")
FAMILIES["trip"] = trip


# ---------------------------------------------------------------- 座椅（面板态，带常驻壳）
seat_panel = dict(
    key="seat-panel", title="座椅调节 · 面板态", subtitle="壳常驻：状态栏 / 导航轨 / 底栏 / 地图底",
    right="12-01 21:20 · 驻车",
    data={"seat": dict(zone="主驾", recline="118°", legrest="已展开", heat="2 档",
                       vent="1 档", massage="波浪", preset="驾驶位置",
                       cushion="510 mm", backrest="640 mm")},
    required=["map-underlay", "status-strip", "nav-rail", "dock", "panel-base",
              "hero-seat", "tile", "seg-3", "slider", "btn-ghost", "toggle-on"],
    items=[],
)


def tile_s(x, y, title, path, sub, action, bind=None, active=False):
    """300×170 的小瓦片（面板态用，密度比全屏低一档）。"""
    return [
        asset("tile-active" if active else "tile", x, y, 300, 170),
        text(x + 112, y + 26, 24, txt=title),
        text(x + 112, y + 62, 28, path=path, color=ACCENT, font="num"),
        text(x + 112, y + 108, 17, txt=sub, color=SUB, bold=False),
        hot(x, y, 300, 170, action, title, bind),
    ]


seat_panel["items"] = [
    asset("map-underlay", 0, 56, 1920, 1040),
    asset("status-strip", 0, 0, 1920, 56),
    asset("nav-rail", 0, 56, 88, 1040),
    asset("nav-active", 0, 114, 88, 64),
    asset("dock", 0, 1096, 1920, 104),
    text(60, 16, 20, txt="21:20", font="num"),
    text(130, 16, 18, txt="P 挡 · 驻车", color=SUB, bold=False),
    text(1440, 16, 20, txt="车外 22°C · 车内 24°C", color=SUB, align="right", bold=False, width=300),
    # 左侧两张浮卡：面板外仍然有信息
    asset("panel-base", 120, 96, 600, 220),
    text(152, 124, 26, txt="主驾座椅"),
    text(152, 164, 18, txt="通风 1 档 · 加热 2 档", color=SUB, bold=False),
    asset("status-pill", 152, 196, 140, 36),
    label(152, 196, 140, 36, "记忆已保存", 16, color=ACCENT, bold=False),
    text(152, 250, 18, txt="记忆位置", color=SUB, bold=False),
    text(260, 246, 22, path="/seat/preset"),
    asset("panel-base", 120, 348, 600, 160),
    text(152, 376, 20, txt="座椅迎宾"),
    asset("toggle-on", 152, 412, 96, 48),
    text(264, 424, 18, txt="上车自动恢复位置", color=SUB, bold=False),
    # 功能面板
    asset("panel-base", 800, 96, 1040, 980),
    text(840, 126, 36, txt="座椅调节"),
    text(840, 172, 18, txt="位置调节 · 主驾 / 副驾 / 后排", color=SUB, bold=False),
    text(1780, 124, 22, txt="×", color=SUB, align="right", width=60),
    asset("divider", 840, 206, 960, 2),
    asset("hero-seat", 840, 226, 480, 277),
    asset("stat-block", 1360, 226, 300, 120),
    text(1380, 242, 20, txt="坐垫长度", color=SUB, bold=False),
    text(1380, 276, 38, path="/seat/cushion", font="num"),
    asset("stat-block", 1360, 370, 300, 120),
    text(1380, 386, 20, txt="靠背高度", color=SUB, bold=False),
    text(1380, 420, 38, path="/seat/backrest", font="num"),
    asset("seg-3", 840, 530, 360, 56),
    label(840, 530, 120, 56, "主驾", 20),
    label(960, 530, 120, 56, "副驾", 20, color=SUB, bold=False),
    label(1080, 530, 120, 56, "后排", 20, color=SUB, bold=False),
    text(1240, 512, 18, txt="靠背角度", color=SUB, bold=False),
    text(1660, 510, 22, path="/seat/recline", color=ACCENT, font="num", align="right", width=80),
    asset("slider", 1240, 552, 380, 32),
    asset("toggle-on", 1480, 620, 96, 48),
    text(1588, 632, 20, txt="通风"),
    asset("toggle-off", 1480, 690, 96, 48),
    text(1588, 702, 20, txt="加热", color=SUB, bold=False),
    asset("panel-base", 120, 560, 600, 200),
    text(152, 588, 20, txt="导航"),
    text(152, 622, 22, txt="公司 · 22 km"),
    text(152, 658, 17, txt="预计 32 分钟 · 途经 2 个红绿灯", color=SUB, bold=False),
    asset("btn-ghost", 152, 700, 160, 48),
    label(152, 700, 160, 48, "开始导航", 18),
    label(700, 1128, 120, 48, "首页", 18),
    label(840, 1128, 120, 48, "车辆", 18, color=SUB, bold=False),
    label(980, 1128, 120, 48, "地图", 18, color=SUB, bold=False),
    label(1120, 1128, 120, 48, "设置", 18, color=SUB, bold=False),
] + tile_s(840, 620, "靠背调节", "/seat/recline", "前倾 / 后仰 · 4° 步进", "seat.recline.set") \
  + tile_s(1160, 620, "腿托", "/seat/legrest", "展开 / 收起", "seat.legrest") \
  + tile_s(840, 810, "按摩", "/seat/massage", "波浪 / 腰部 / 肩部", "seat.massage") \
  + tile_s(1160, 810, "复位", "/seat/preset", "回到驾驶位置", "seat.reset") + [
    asset("btn-ghost", 1480, 810, 200, 56),
    label(1480, 810, 200, 56, "一键复位", 20),
    text(840, 1000, 17, txt="长按可更新记忆位置 · 驻车可调", color=SUB, bold=False),
    hot(840, 530, 360, 56, "seat.zone", "切换主驾/副驾/后排"),
    hot(1240, 544, 380, 60, "seat.recline", "拖动靠背角度", "/seat/reclineOpen"),
    hot(1480, 620, 96, 48, "seat.vent", "通风开关", "/seat/ventOpen"),
    hot(1480, 690, 96, 48, "seat.heat", "加热开关", "/seat/heatOpen"),
    hot(1480, 810, 200, 56, "seat.preset", "一键复位"),
]
FAMILIES["seat-panel"] = seat_panel
