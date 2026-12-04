"""五族面板态版面：常驻壳 + 右侧 1040×980 功能面板。

families.py 里的 helper（text/asset/hot/btn/stat/tile_s）直接复用；
本模块在导入时把结果注册进 families.FAMILIES。
"""
from families import FAMILIES, asset, btn, hot, label, stat, text, tile_s

NAV_Y = (90, 250, 410, 570, 730, 890)


def shell_items(slot, time_text="21:31", right="车外 22°C · 车内 24°C"):
    return [
        asset("map-underlay", 0, 56, 1920, 1040),
        asset("status-strip", 0, 0, 1920, 56),
        asset("nav-rail", 0, 56, 88, 1040),
        asset("nav-active", 0, 56 + NAV_Y[slot] - 32, 88, 64),
        asset("dock", 0, 1096, 1920, 104),
        text(60, 16, 20, txt=time_text, font="num"),
        text(130, 16, 18, txt="P 挡 · 驻车", color="SUB", bold=False),
        text(1440, 16, 20, txt=right, color="SUB", align="right", bold=False, width=300),
        label(700, 1128, 120, 48, "首页", 18),
        label(840, 1128, 120, 48, "车辆", 18, color="SUB", bold=False),
        label(980, 1128, 120, 48, "地图", 18, color="SUB", bold=False),
        label(1120, 1128, 120, 48, "设置", 18, color="SUB", bold=False),
    ]


def panel(title, subtitle, time_text="21:31", right="车外 22°C · 车内 24°C", slot=0):
    return shell_items(slot, time_text, right) + [
        asset("panel-base", 800, 96, 1040, 980),
        text(840, 126, 36, txt=title),
        text(840, 172, 18, txt=subtitle, color="SUB", bold=False),
        text(1780, 124, 22, txt="×", color="SUB", align="right", width=60),
        asset("divider", 840, 206, 960, 2),
    ]


def nav_card(x=120, y=560):
    return [
        asset("panel-base", x, y, 600, 200),
        text(x + 32, y + 28, 20, txt="导航"),
        text(x + 32, y + 62, 22, txt="公司 · 22 km"),
        text(x + 32, y + 98, 17, txt="预计 32 分钟 · 途经 2 个红绿灯", color="SUB", bold=False),
        asset("btn-ghost", x + 32, y + 140, 160, 48),
        label(x + 32, y + 140, 160, 48, "开始导航", 18),
        hot(x + 32, y + 140, 160, 48, "nav.start", "开始导航"),
    ]


def tile_v(x, y, title, path, sub, action, active=False):
    """220×150 的窄瓦片（语音页 4 连排用）。"""
    return [
        asset("tile-active" if active else "tile", x, y, 220, 150),
        text(x + 66, y + 20, 20, txt=title),
        text(x + 66, y + 50, 22, path=path),
        text(x + 66, y + 96, 15, txt=sub, color="SUB", bold=False),
        hot(x, y, 220, 150, action, title),
    ]


# ---------------------------------------------------------------- 空间
space = dict(
    key="space-panel", title="空间与装载", subtitle="座舱空间 · 装载容积 · 座舱布局",
    data={"space": dict(head="980 mm", leg="905 mm", trunk="1005 mm", volume="579 L",
                        layout="5 座")},
    required=["map-underlay", "status-strip", "nav-rail", "dock", "panel-base",
              "hero-vehicle", "stat-block", "seg-2", "btn-primary", "btn-ghost", "list-row"],
    items=panel("空间与装载", "座舱空间 · 装载容积 · 座舱布局", slot=1) + [
        asset("hero-vehicle", 840, 226, 520, 215),
        asset("stat-block", 1400, 226, 300, 110),
        text(1424, 242, 18, txt="前排头部", color="SUB", bold=False),
        text(1420, 272, 32, path="/space/head", font="num"),
        asset("stat-block", 1400, 352, 300, 110),
        text(1424, 368, 18, txt="后排腿部", color="SUB", bold=False),
        text(1420, 398, 32, path="/space/leg", font="num"),
        asset("stat-block", 1400, 478, 300, 110),
        text(1424, 494, 18, txt="后备厢进深", color="SUB", bold=False),
        text(1420, 524, 32, path="/space/trunk", font="num"),
        asset("stat-block", 1400, 604, 300, 110),
        text(1424, 620, 18, txt="行李容积", color="SUB", bold=False),
        text(1420, 650, 32, path="/space/volume", font="num"),
        asset("seg-2", 840, 470, 300, 56),
        label(840, 470, 150, 56, "5 座", 20),
        label(990, 470, 150, 56, "6 座", 20, color="SUB", bold=False),
        asset("btn-primary", 840, 560, 220, 56),
        label(840, 576 - 16, 220, 56, "切换布局", 20),
        asset("btn-ghost", 1080, 560, 200, 56),
        label(1080, 576 - 16, 200, 56, "3D 查看", 20),
        asset("list-row", 840, 740, 960, 96),
        text(880, 754, 18, txt="后排座椅放倒", color="SUB", bold=False),
        text(880, 786, 24, txt="4:6 分折 · 最大进深 1900 mm"),
        asset("list-row", 840, 850, 960, 96),
        text(880, 864, 18, txt="前备厢", color="SUB", bold=False),
        text(880, 896, 24, txt="32 L · 可放充电线"),
        text(840, 965, 17, txt="空间数据来自车身配置，不随驾驶状态变化", color="SUB", bold=False),
        # 左侧浮卡
        asset("panel-base", 120, 96, 600, 220),
        text(152, 124, 26, txt="座舱布局"),
        text(152, 164, 18, txt="5 座 · 后排可放倒", color="SUB", bold=False),
        asset("status-pill", 152, 196, 140, 36),
        text(174, 204, 16, txt="已同步 App", color="ACCENT", bold=False),
        text(152, 250, 18, txt="当前布局", color="SUB", bold=False),
        text(260, 246, 22, path="/space/layout"),
        asset("panel-base", 120, 348, 600, 160),
        text(152, 376, 20, txt="装载提示"),
        asset("toggle-on", 152, 412, 96, 48),
        text(264, 424, 18, txt="超载提醒 · 超过 579 L 时提示", color="SUB", bold=False),
    ] + nav_card() + [
        hot(840, 470, 300, 56, "space.layout", "切换 5 座 / 6 座"),
        hot(840, 560, 220, 56, "space.layout", "切换布局"),
        hot(1080, 560, 200, 56, "space.view3d", "3D 查看"),
        hot(840, 740, 960, 96, "space.row", "后排座椅放倒"),
        hot(840, 850, 960, 96, "space.frunk", "前备厢"),
    ],
)
FAMILIES["space-panel"] = space

# ---------------------------------------------------------------- 守卫
guard = dict(
    key="guard-panel", title="守卫模式", subtitle="实时监控 · 事件记录 · 紧急录像",
    data={"guard": dict(state="正在录像", clips="3 段", storage="32 GB", usage="32 GB · 78%",
                        last="刚刚 · 异常震动")},
    required=["map-underlay", "status-strip", "nav-rail", "dock", "panel-base",
              "status-pill", "list-thumb", "list-row", "btn-ghost", "btn-primary"],
    items=panel("守卫模式", "实时监控 · 事件记录 · 紧急录像", slot=2) + [
        asset("status-pill", 840, 226, 140, 36),
        text(864, 236, 16, txt="正在录像", color="ACCENT", bold=False),
        asset("list-thumb", 840, 300, 230, 230),
        asset("list-thumb", 1110, 300, 230, 230),
        text(840, 546, 18, txt="18:42 异常震动", color="SUB", bold=False),
        text(1110, 546, 18, txt="17:05 靠近提醒", color="SUB", bold=False),
        text(840, 600, 18, path="/guard/usage", color="SUB", bold=False),
        asset("list-row", 1400, 226, 400, 96),
        text(1420, 240, 16, txt="18:42 · 异常震动", color="WARN", bold=False),
        text(1420, 266, 20, txt="主驾侧 · 12 秒"),
        asset("list-row", 1400, 336, 400, 96),
        text(1420, 350, 16, txt="17:05 · 靠近提醒", color="SUB", bold=False),
        text(1420, 376, 20, txt="前保险杠 · 8 秒"),
        asset("list-row", 1400, 446, 400, 96),
        text(1420, 460, 16, txt="16:20 · 正常锁车", color="SUB", bold=False),
        text(1420, 486, 20, txt="守卫模式已激活"),
        asset("btn-ghost", 840, 700, 220, 56),
        label(840, 716 - 16, 220, 56, "导出片段", 20),
        asset("btn-primary", 1080, 700, 220, 56),
        label(1080, 716 - 16, 220, 56, "紧急录像", 20),
        text(840, 820, 17, txt="导出到 U 盘需驻车；紧急录像可在离车状态触发", color="SUB", bold=False),
        asset("panel-base", 120, 96, 600, 220),
        text(152, 124, 26, txt="守卫状态"),
        text(152, 164, 18, path="/guard/last", color="SUB", bold=False),
        asset("status-pill", 152, 196, 140, 36),
        text(174, 204, 16, txt="正在录像", color="ACCENT", bold=False),
        text(152, 250, 18, txt="已记录", color="SUB", bold=False),
        text(260, 246, 22, path="/guard/clips"),
        asset("panel-base", 120, 348, 600, 160),
        text(152, 376, 20, txt="存储策略"),
        text(152, 410, 18, txt="循环覆盖 30 天 · 紧急片段锁定", color="SUB", bold=False),
        asset("toggle-on", 152, 446, 96, 48),
        text(264, 458, 18, txt="离车自动开启", color="SUB", bold=False),
    ] + nav_card() + [
        hot(840, 300, 500, 230, "guard.clip.live", "查看实时画面"),
        hot(1400, 226, 400, 316, "guard.clip", "查看事件片段"),
        hot(840, 700, 220, 56, "guard.export", "导出片段"),
        hot(1080, 700, 220, 56, "guard.record", "紧急录像"),
    ],
)
FAMILIES["guard-panel"] = guard

# ---------------------------------------------------------------- 语音
voice = dict(
    key="voice-panel", title="NOMI 语音", subtitle="唤醒 · 连续对话 · 可见即可说",
    data={"voice": dict(wake="你好 NOMI", continuous="开", visible="开", zone="全车",
                        history="3 条", reply="已调到 24 度，主驾座椅通风已打开")},
    required=["map-underlay", "status-strip", "nav-rail", "dock", "panel-base",
              "voice-orb", "tile", "toggle-on", "toggle-off"],
    items=panel("NOMI 语音", "唤醒 · 连续对话 · 可见即可说", slot=3,
                right="12-01 21:26 · 行驶可用") + [
        asset("voice-orb", 1170, 226, 300, 300),
        text(840, 570, 24, txt="“把空调调到 24 度”", color="SUB", align="center", bold=False, width=960),
        text(840, 614, 30, path="/voice/reply", color="ACCENT", align="center", width=960),
        text(840, 664, 16, txt="语音在行车中可用；屏幕内容仅作确认", color="SUB", align="center", bold=False, width=960),
    ] + tile_v(840, 700, "唤醒词", "/voice/wake", "自定义唤醒词", "voice.wake") \
      + tile_v(1080, 700, "连续对话", "/voice/continuous", "一次唤醒多轮", "voice.continuous", True) \
      + tile_v(1320, 700, "可见即可说", "/voice/visible", "屏幕上看到的都能说", "voice.visible") \
      + tile_v(1560, 700, "音区", "/voice/zone", "全车 / 主驾 / 副驾", "voice.zone") + [
        asset("toggle-on", 840, 880, 96, 48),
        text(952, 892, 20, txt="连续对话"),
        asset("toggle-off", 1080, 880, 96, 48),
        text(1192, 892, 20, txt="可见即可说", color="SUB", bold=False),
        text(840, 950, 17, txt="历史指令 3 条 · 唤醒词与音区可在设置里改", color="SUB", bold=False),
        asset("panel-base", 120, 96, 600, 220),
        text(152, 124, 26, txt="唤醒词"),
        text(152, 164, 18, txt="自定义 · 支持 4 字以内", color="SUB", bold=False),
        asset("status-pill", 152, 196, 140, 36),
        text(174, 204, 16, txt="已启用", color="ACCENT", bold=False),
        text(152, 246, 28, path="/voice/wake", color="ACCENT"),
        asset("panel-base", 120, 348, 600, 160),
        text(152, 376, 20, txt="音区"),
        text(152, 410, 18, txt="全车 / 主驾 / 副驾 · 免唤醒", color="SUB", bold=False),
        asset("toggle-on", 152, 446, 96, 48),
        text(264, 458, 18, txt="主驾免唤醒", color="SUB", bold=False),
    ] + nav_card() + [
        hot(840, 700, 220, 150, "voice.wake", "唤醒词"),
        hot(1080, 700, 220, 150, "voice.continuous", "连续对话"),
        hot(1320, 700, 220, 150, "voice.visible", "可见即可说"),
        hot(1560, 700, 220, 150, "voice.zone", "音区"),
    ],
)
FAMILIES["voice-panel"] = voice

# ---------------------------------------------------------------- 换电
swap = dict(
    key="swap-panel", title="换电", subtitle="状态 · 排队 · 流程",
    data={"swap": dict(soc="68%", stage="换电中", station="上海维风大厦", distance="22 km",
                       queue="2 辆", eta="8 分钟", count="4 次", expire="12-31")},
    required=["map-underlay", "status-strip", "nav-rail", "dock", "panel-base",
              "battery-ring", "step-node-on", "step-node-off", "step-line",
              "stat-block", "tile-active", "btn-ghost", "btn-primary"],
    items=panel("换电", "状态 · 排队 · 流程", slot=4, right="12-01 21:28 · 驻车") + [
        asset("battery-ring", 840, 226, 260, 260),
        text(840, 316, 46, path="/swap/soc", font="num", align="center", width=260),
        text(840, 372, 16, txt="当前电量", color="SUB", align="center", bold=False, width=260),
        asset("step-node-on", 1140, 260, 40, 40),
        asset("step-line", 1180, 278, 110, 4),
        asset("step-node-on", 1290, 260, 40, 40),
        asset("step-line", 1330, 278, 110, 4),
        asset("step-node-off", 1440, 260, 40, 40),
        text(1090, 312, 16, txt="车辆质检", color="SUB", align="center", bold=False, width=140),
        text(1240, 312, 16, txt="换电中", color="ACCENT", align="center", bold=False, width=140),
        text(1390, 312, 16, txt="车辆重启", color="SUB", align="center", bold=False, width=140),
        asset("tile-active", 1150, 370, 380, 180),
        text(1268, 394, 18, txt="站点", color="SUB", bold=False),
        text(1268, 424, 26, path="/swap/station"),
        text(1268, 468, 15, path="/swap/distance", color="SUB", bold=False),
        text(1268, 500, 15, txt="空闲 3 位", color="ACCENT", bold=False),
        asset("stat-block", 840, 540, 220, 110),
        text(860, 556, 18, txt="排队", color="SUB", bold=False),
        text(860, 586, 32, path="/swap/queue", font="num"),
        asset("stat-block", 1080, 540, 220, 110),
        text(1100, 556, 18, txt="预计", color="SUB", bold=False),
        text(1100, 586, 32, path="/swap/eta", font="num"),
        asset("btn-ghost", 840, 690, 220, 56),
        label(840, 706 - 16, 220, 56, "取消订单", 20),
        asset("btn-primary", 1080, 690, 220, 56),
        label(1080, 706 - 16, 220, 56, "联系客服", 20),
        asset("list-row", 840, 800, 960, 96),
        text(880, 814, 18, txt="换电权益", color="SUB", bold=False),
        text(880, 846, 24, txt="本月剩余 4 次 · 有效期至 12-31"),
        asset("list-row", 840, 910, 960, 96),
        text(880, 924, 18, txt="上次换电", color="SUB", bold=False),
        text(880, 956, 24, txt="11-28 上海维风大厦 · 用时 5 分钟"),
        asset("panel-base", 120, 96, 600, 220),
        text(152, 124, 26, txt="当前电量"),
        text(152, 164, 18, path="/swap/stage", color="SUB", bold=False),
        asset("status-pill", 152, 196, 140, 36),
        text(174, 204, 16, txt="已预约", color="ACCENT", bold=False),
        text(152, 246, 34, path="/swap/soc", color="ACCENT", font="num"),
        asset("panel-base", 120, 348, 600, 160),
        text(152, 376, 20, txt="本月权益"),
        text(152, 410, 18, txt="剩余 4 次 · 12-31 到期", color="SUB", bold=False),
        asset("toggle-on", 152, 446, 96, 48),
        text(264, 458, 18, txt="到站自动排队", color="SUB", bold=False),
    ] + nav_card() + [
        hot(840, 226, 260, 260, "swap.soc", "电量详情"),
        hot(1150, 370, 380, 180, "swap.station", "站点详情"),
        hot(840, 690, 220, 56, "swap.cancel", "取消订单"),
        hot(1080, 690, 220, 56, "swap.support", "联系客服"),
    ],
)
FAMILIES["swap-panel"] = swap

# ---------------------------------------------------------------- 行程
trip = dict(
    key="trip-panel", title="行程与能耗", subtitle="本次行程 · 能耗曲线 · 历史",
    data={"trip": dict(distance="126.4 km", avg="14.9 kWh/100km", cost="¥ 22.6",
                        last1="通勤 · 42.6 km", last2="往返机场 · 83.8 km",
                        last3="露营往返 · 已同步 App")},
    required=["map-underlay", "status-strip", "nav-rail", "dock", "panel-base",
              "chart-grid", "spark-area", "bar-pair", "stat-block", "list-row"],
    items=panel("行程与能耗", "本次行程 · 能耗曲线 · 历史", slot=5,
                right="12-01 21:30 · 行车可用") + [
        asset("chart-grid", 840, 226, 600, 260),
        asset("spark-area", 840, 226, 600, 260),
        text(860, 240, 16, txt="本次行程能耗", color="SUB", bold=False),
        text(1180, 240, 16, txt="近 30 分钟", color="SUB", align="right", bold=False, width=60),
        asset("stat-block", 1480, 226, 300, 110),
        text(1504, 242, 18, txt="本次里程", color="SUB", bold=False),
        text(1500, 272, 32, path="/trip/distance", font="num"),
        asset("stat-block", 1480, 352, 300, 110),
        text(1504, 368, 18, txt="平均能耗", color="SUB", bold=False),
        text(1500, 398, 28, path="/trip/avg", font="num"),
        asset("stat-block", 1480, 478, 300, 110),
        text(1504, 494, 18, txt="本次电费", color="SUB", bold=False),
        text(1500, 524, 32, path="/trip/cost", font="num"),
        asset("bar-pair", 840, 520, 240, 120),
        text(840, 650, 16, txt="本次 / 上次", color="SUB", bold=False),
        asset("list-row", 840, 680, 960, 96),
        text(880, 694, 16, txt="12-01", color="SUB", bold=False),
        text(940, 694, 20, path="/trip/last1"),
        asset("list-row", 840, 790, 960, 96),
        text(880, 804, 16, txt="11-30", color="SUB", bold=False),
        text(940, 804, 20, path="/trip/last2"),
        asset("list-row", 840, 900, 960, 96),
        text(880, 914, 16, txt="11-28", color="SUB", bold=False),
        text(940, 914, 20, path="/trip/last3"),
        text(840, 1010, 17, txt="能耗数据来自车端统计；单次行程按上电到下电计算", color="SUB", bold=False),
        asset("panel-base", 120, 96, 600, 220),
        text(152, 124, 26, txt="本次行程"),
        text(152, 164, 18, txt="12-01 08:12 → 08:48", color="SUB", bold=False),
        asset("status-pill", 152, 196, 140, 36),
        text(174, 204, 16, txt="已同步", color="ACCENT", bold=False),
        text(152, 246, 34, path="/trip/distance", font="num"),
        asset("panel-base", 120, 348, 600, 160),
        text(152, 376, 20, txt="平均能耗"),
        text(152, 412, 30, path="/trip/avg", color="ACCENT", font="num"),
        text(152, 456, 17, txt="低于近 7 天均值 6%", color="SUB", bold=False),
    ] + nav_card() + [
        hot(840, 226, 600, 260, "trip.chart", "能耗曲线"),
        hot(840, 680, 960, 316, "trip.history", "历史行程"),
    ],
)
FAMILIES["trip-panel"] = trip

if __name__ == "__main__":
    print(f"panel pages: {[k for k in FAMILIES if k.endswith('-panel')]}")
