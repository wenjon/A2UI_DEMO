"""参考库（参考图库）：把 v3.0 Excel 的「车机界面」收敛成一张可检索的屏幕表。

为什么要有这一层
----------------
以前是「一句需求 → 猜一个原型」，猜不中就静默降级；每补一个场景都要改代码。
这里换一种做法：先把 Excel 里 249 张卡片的「车机界面」列去重成 73 个屏幕，
每个屏幕登记三件事——**它属于哪种版面骨架（genre）**、**现在有没有已实现的版面**、
**图库里对应的参考截图是哪几张**。之后任何输入都先在这张表里检索，而不是直接猜。

产物：`screens.json`
    {version, canvas, genres, screens:[{key, name, genre, layout, implemented,
      parked_only, cards, card_codes, references:[{id, screen, desc, url}], slots}]}

用法：
    python build_library.py           # 从 Excel 重建 screens.json
    python build_library.py --check   # 只校验：Excel 每个「车机界面」都要有登记
"""
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(r"D:\Ai\A2UI")
INV = ROOT / "inventory"
EXCEL_JSON = INV / "taskcard-v3.0.json"
OUT = Path(__file__).with_name("screens.json")

CANVAS = [1920, 1200]

# ---------------------------------------------------------------- 版面骨架
# genre 是「一屏长什么样」的闭集。73 个屏幕全部落在 12 种骨架里，
# 所以补场景不需要写新代码，只需要在表里登记 genre + 往数据里填字。
GENRES = {
    "hero": "整屏大状态：一个主视觉 + 一个大数值/一句状态 + 少量操作（宠物/露营/充电中/低电/服务热线）",
    "control": "控制面板：分区控件矩阵，每块一个标题 + 数值 + 步进/开关（座椅/空调/灯光）",
    "picker": "选择器：一排可选值 + 选中态（氛围灯色轮/驾驶模式/音效模式）",
    "map": "地图打底 + 浮动卡片（导航/智驾/换电网络/行程路线）",
    "camera": "影像打底 + 角标与操作条（360/守卫实时/泊车影像）",
    "list": "列表 + 右侧详情（站点/订单/记录/媒体内容）",
    "timeline": "纵向时间轴或曲线图 + 数值头（守卫记录/能耗曲线/行程统计）",
    "hud": "仪表式：中央大字数值 + 周边小指标（仪表/HUD/里程电量）",
    "settings": "设置项列表：分组标题 + 开关/档位行（语音/智驾/泊车/灯光/充电设置）",
    "chat": "对话流：气泡 + 指令候选（语音对话/连续对话/点餐）",
    "grid": "卡片/图标网格（应用中心/场景快捷卡/首页卡片/搜索建议）",
    "imm": "3D 车模：中央车身 + 热点区（车控/氛围灯预览/首页车模）",
    "none": "非车机界面（手机 App / 纯物理操作），不需要车机 UI",
}

# 屏幕 → (genre, 已实现版面 key | None, 是否仅驻车可用)
# 版面 key 指向**当前已交付**的版面：inventory/units 的六族，或 demo/server 的 11 个原型。
# 为 None 表示「这个屏幕今天没有对应版面」，就是本次要统计的缺口。
SCREEN_MAP = {
    "无（物理空间/搬运项）": ("none", None, False),

    "座椅-调节": ("control", "seat", True),
    "座椅-布局/后排": ("control", "seat", True),
    "座椅-按摩/功能": ("control", "seat", True),
    "座椅-通风/加热": ("control", "seat", True),

    "空调-后排/座椅": ("control", "climate", True),
    "空调-后排控制": ("control", "climate", True),
    "空调-出风": ("control", "climate", True),

    "灯光-夜间大灯": ("control", None, True),
    "灯光-列表": ("settings", None, True),

    "氛围灯-色轮": ("picker", None, True),
    "氛围灯-纯色": ("picker", None, True),
    "氛围灯-车模预览": ("imm", None, True),
    "氛围灯-夜间": ("hero", None, True),

    "驾驶模式-列表": ("picker", None, True),
    "驾驶模式-调节": ("picker", None, True),
    "音响-音效模式": ("picker", None, True),

    "导航-主界面": ("map", "navigation", False),
    "导航-POI/卡片": ("map", "navigation", False),
    "导航-同屏卡片": ("map", "navigation", False),
    "导航-手机接力": ("map", None, False),
    "导航-语音搜索": ("grid", None, False),

    "智驾-NOP 状态": ("hud", "adas", False),
    "智驾-变道/数据": ("map", "adas", False),
    "智驾-设置": ("settings", None, False),

    "仪表-主界面": ("hud", "cluster", False),
    "仪表-NOP": ("hud", "cluster", False),
    "仪表-行程": ("hud", "cluster", False),
    "途中里程/电量": ("hud", None, False),

    "行程-能耗曲线": ("timeline", "trip", False),
    "行程-路线/补能": ("map", "trip", False),
    "行程-统计": ("timeline", "trip", False),

    "泊车-360 影像": ("camera", "parking", True),
    "泊车-影像": ("camera", "parking", True),
    "自动泊入": ("camera", "parking", True),
    "手动/360 泊入": ("camera", "parking", True),

    "守卫-实时画面": ("camera", "guard", True),
    "守卫-记录/导出": ("timeline", "guard", False),
    "守卫-激活": ("camera", "guard", False),

    "语音-设置": ("settings", "voice", False),
    "语音-对话": ("chat", "voice", False),
    "语音-连续对话": ("chat", "voice", False),
    "语音-点餐/服务": ("chat", None, False),

    "换电站网络": ("map", "swap", False),
    "换电站详情": ("list", "swap", False),
    "换电申请/下单": ("hero", "swap", False),
    "换电订单/退出": ("list", "swap", False),
    "排队叫号": ("hero", "swap", False),
    "换电进度": ("hero", "swap", False),
    "出站提示": ("hero", "swap", False),
    "换电结算": ("list", "swap", False),

    "充电-主界面": ("hero", None, True),
    "充电-站点列表": ("list", None, True),
    "充电-设置/预约": ("settings", None, True),
    "电量/低电提醒": ("hero", None, False),
    "馈电息屏": ("hero", None, True),

    "服务热线": ("hero", None, False),
    "宠物-主界面": ("hero", None, True),
    "宠物-确认": ("hero", None, True),
    "露营-离车不下电": ("hero", None, True),
    "小憩-确认": ("hero", "rest", True),

    "互联-手机投屏": ("hero", None, False),
    "互联-CarPlay": ("hero", None, False),
    "互联-应用/车控": ("grid", None, False),

    "应用-图标网格": ("grid", None, True),
    "首页-3D 车模": ("imm", None, True),
    "首页-横屏卡片": ("grid", None, True),
    "首页-壁纸": ("hero", None, True),
    "车控-3D 车模": ("imm", None, True),
    "场景-快捷卡": ("grid", None, True),

    "媒体-内容列表": ("list", "media", False),

    "App-首页": ("none", None, False),
    "App-车控": ("none", None, False),
}

# 屏幕示例数据：补缺口屏幕时**只填这里**，不写代码。
# 键与 `recipes.py` 里各骨架的槽位一致（可选，缺了就用骨架默认值）。
SCREEN_DATA = {
    "驾驶模式-列表": dict(
        title="驾驶模式", subtitle="舒适 / 运动 / 雪地 · 按路况切换",
        preview_caption="当前：舒适",
        options=[("舒适", True), ("运动", False), ("雪地", False),
                 ("节能", False), ("越野", False), ("自定义", False)],
        actions=[("应用", "apply_mode")]),
    "驾驶模式-调节": dict(
        title="驾驶模式调节", subtitle="转向 · 悬架 · 动能回收",
        preview_caption="运动 · 已调整 3 项",
        options=[("转向 舒适", False), ("转向 运动", True), ("悬架 软", False),
                 ("悬架 硬", True), ("回收 标准", False), ("回收 强", True)],
        actions=[("保存为自定义", "save_mode")]),
    "氛围灯-色轮": dict(
        title="氛围灯", subtitle="色轮取色 · 实时预览",
        preview_fill="rgba(150,110,255,0.45)", preview_caption="当前：暮光紫 #8A5CFF",
        options=[("暮光紫", True), ("破晓橙", False), ("深海蓝", False),
                 ("苔原绿", False), ("雪松白", False), ("自定义", False)],
        actions=[("应用灯色", "apply_color")]),
    "氛围灯-纯色": dict(
        title="氛围灯纯色", subtitle="单一颜色 · 全车同步",
        preview_fill="rgba(255,170,90,0.40)", preview_caption="当前：暖橙 #FF9A3C",
        options=[("暖橙", True), ("冰蓝", False), ("玫红", False),
                 ("青绿", False), ("琥珀", False), ("关闭", False)],
        actions=[("应用", "apply_color")]),
    "音响-音效模式": dict(
        title="音效模式", subtitle="声场与听感预设",
        preview_fill="rgba(90,150,255,0.35)", preview_caption="当前：环绕声",
        options=[("环绕声", True), ("音乐厅", False), ("沉浸声", False),
                 ("主驾优先", False), ("全景声", False), ("原声", False)],
        actions=[("应用", "apply_sound")]),
    "智驾-设置": dict(
        title="智驾设置", subtitle="NOP · 变道 · 灵敏度",
        groups=["辅助驾驶", "安全"],
        rows=[("变道确认", "需确认", True), ("变道灵敏度", "标准", True),
              ("跟车距离", "2 档", False), ("限速偏移", "+5 km/h", True),
              ("车道保持", "居中", True), ("紧急避让", "开启", True)]),
    "灯光-夜间大灯": dict(
        title="灯光", subtitle="夜间大灯 · 随动",
        zone="近光 / 自动", hero_icon="☀", hero_caption="夜间大灯示意",
        tiles=[("大灯", "自动", ""), ("远光", "关闭", ""), ("高度", "2", "档"),
               ("随动转向", "开启", ""), ("雾灯", "关闭", ""), ("日行灯", "开启", "")],
        actions=[("自动大灯", "auto_light"), ("灯光设置", "light_set"),
                 ("车外预览", "preview_light"), ("节能", "eco_light")]),
    "灯光-列表": dict(
        title="灯光设置", subtitle="车外 / 车内 灯光",
        groups=["车外", "车内"],
        rows=[("自动大灯", "开启", True), ("迎宾灯", "开启", True),
              ("大灯高度", "2 档", False), ("氛围灯随动", "开启", True),
              ("阅读灯", "自动", False), ("下车延时", "30 秒", True)]),
    "宠物-主界面": dict(
        title="宠物模式", subtitle="车内 26.5° · 主人马上回来",
        hero_icon="🐾", hero_value="26.5°", hero_caption="车内舒适 · 车窗留缝 · 音乐轻放",
        actions=[("立即返回", "come_back"), ("联系客服", "call_service")],
        stats=[("剩余电量", "既有数据"), ("空调", "保持 24°"), ("车门", "已上锁")]),
    "宠物-确认": dict(
        title="宠物模式确认", subtitle="确认后车窗留缝、空调保持",
        hero_icon="🐾", hero_value="即将开启", hero_caption="电量充足 · 预计可维持 8 小时",
        actions=[("确认开启", "pet_on"), ("取消", "cancel")],
        stats=[("车内温度", "26.5°"), ("车窗", "留缝 2 cm"), ("提示屏", "已开启")]),
    "露营-离车不下电": dict(
        title="离车不下电", subtitle="露营 · 空调与供电保持",
        hero_icon="⛺", hero_value="保持中", hero_caption="电量低于 20% 时自动退出",
        actions=[("结束露营", "camp_off"), ("设置阈值", "camp_set")],
        stats=[("剩余电量", "既有数据"), ("空调", "保持 24°"), ("外放电", "已开启")]),
    "充电-主界面": dict(
        title="充电中", subtitle="快充 · 预计 32 分钟充满",
        hero_icon="⚡", hero_value="68%", hero_caption="已充 12.4 kWh · 当前功率 92 kW",
        actions=[("结束充电", "stop_charge"), ("设置", "charge_set")],
        stats=[("剩余时间", "32 min"), ("当前功率", "92 kW"), ("目标电量", "90%")]),
    "充电-站点列表": dict(
        title="充电站", subtitle="按距离排序 · 空闲优先",
        list_title="附近充电站",
        rows=[("中央商场快充站", "180 米 · 空闲 6/8", True),
              ("老码头超充", "420 米 · 空闲 2/4", False),
              ("世纪大道 P3 桩群", "910 米 · 空闲 9/12", False),
              ("陆家嘴环路充电区", "1.2 公里 · 全满", False),
              ("滨江公园快充", "1.6 公里 · 空闲 3/6", False)],
        detail_title="站点详情", detail_value="中央商场快充站",
        detail_sub="世纪大道 88 号 B2 · 停车免费 2 小时",
        stats=[("空闲桩", "6 / 8"), ("功率", "120 kW"), ("电价", "1.28 元/度")],
        actions=[("导航前往", "navigate"), ("预约", "book")]),
    "场景-快捷卡": dict(
        title="快捷场景", subtitle="一键触发的整车预设",
        list_title="我的场景",
        rows=[("上班通勤", "导航 + 座椅 + 音乐"), ("下班放松", "座椅按摩 + 氛围灯"),
              ("露营模式", "空调保持 + 外放电"), ("观星", "天窗 + 遮光帘 + 星空"),
              ("宠物留守", "空调保持 + 提示屏"), ("小憩 20 分钟", "躺平 + 闹钟"),
              ("洗车模式", "折叠后视 + 关窗"), ("加油/充电", "低电提醒")]),
    "应用-图标网格": dict(
        title="应用中心", subtitle="全部应用",
        list_title="全部应用",
        rows=[("音乐", "QQ 音乐 · 收藏"), ("导航", "高德地图"),
              ("视频", "爱奇艺"), ("电台", "NIO Radio"),
              ("场景", "快捷场景"), ("充电", "找桩"),
              ("设置", "系统设置"), ("应用", "更多")]),
    "首页-横屏卡片": dict(
        title="首页", subtitle="卡片布局 · 常驻信息",
        list_title="我的卡片",
        rows=[("导航", "回家 · 36 分钟"), ("音乐", "正在播放"),
              ("行程", "今日 26 km"), ("电量", "84% · 420 km"),
              ("场景", "一键通勤"), ("天气", "晴 18°"),
              ("空调", "24° 自动"), ("座椅", "通风 1 档")]),
    "首页-壁纸": dict(
        title="壁纸首页", subtitle="Fireplace Chill",
        hero_icon="🔥", hero_value="10:21", hero_caption="壁纸 + 音乐/车控浮层",
        actions=[("更换壁纸", "change_wallpaper"), ("进入车控", "to_control")],
        stats=[("电量", "84%"), ("温度", "18°"), ("音乐", "正在播放")]),
    "语音-点餐/服务": dict(
        title="语音点餐", subtitle="说一句就下单",
        bubbles=[("我", "帮我点杯美式"), ("NOMI", "找到 3 家 · 最近的排队 4 分钟"),
                 ("我", "就这家")],
        list_title="你可以这样说",
        actions=[("导航去取", "go_pick"), ("换个口味", "change"), ("取消", "cancel")]),
    "排队叫号": dict(
        title="排队叫号", subtitle="换电站 · 前方 3 台车",
        hero_icon="⏱", hero_value="第 4 位", hero_caption="预计等待 12 分钟",
        actions=[("继续排队", "keep_queue"), ("退出排队", "quit_queue")],
        stats=[("前方车辆", "3 台"), ("预计等待", "12 min"), ("站点", "世纪大道站")]),
    "换电进度": dict(
        title="换电中", subtitle="请留在车内 · 约 3 分钟",
        hero_icon="🔄", hero_value="换电中", hero_caption="车辆自检完成 · 正在举升",
        actions=[("取消换电", "cancel_swap"), ("服务热线", "call_service")],
        stats=[("步骤", "2 / 3"), ("剩余", "约 2 分钟"), ("电量", "既有数据")]),
    "出站提示": dict(
        title="换电完成", subtitle="电量充足 · 可以出发",
        hero_icon="✓", hero_value="已完成", hero_caption="换电 3 分 12 秒 · 电量 93%",
        actions=[("开始导航", "start_nav"), ("返回首页", "home")],
        stats=[("电量", "93%"), ("耗时", "3:12"), ("下一站", "—")]),
    "换电结算": dict(
        title="换电结算", subtitle="本次换电账单",
        list_title="费用明细",
        rows=[("电费", "0 元 · 免费换电权益", True), ("服务费", "0 元", False),
              ("停车费", "0 元", False), ("合计", "0 元", False)],
        detail_title="本次换电", detail_value="0 元",
        detail_sub="已使用免费换电权益 · 剩余 4 次",
        stats=[("电量", "93%"), ("耗时", "3:12"), ("权益", "剩余 4 次")],
        actions=[("完成", "done"), ("开票", "invoice")]),
    "服务热线": dict(
        title="服务热线", subtitle="7×24 小时",
        hero_icon="📞", hero_value="400-999-6699", hero_caption="点击拨打 · 车内免提",
        actions=[("拨打", "call"), ("文字客服", "chat_service")],
        stats=[("等待", "约 1 分钟"), ("历史", "上次 12-01"), ("工单", "0")]),
    "馈电息屏": dict(
        title="节能保护", subtitle="电量过低 · 屏幕已降功率",
        hero_icon="🔋", hero_value="低电", hero_caption="仅保留必要信息 · 请尽快补能",
        actions=[("找充电站", "find_charge"), ("关闭屏幕", "screen_off")],
        stats=[("电量", "既有数据"), ("续航", "既有数据"), ("建议", "就近补能")]),
    "电量/低电提醒": dict(
        title="低电提醒", subtitle="续航不足 · 建议补能",
        hero_icon="🔋", hero_value="18%", hero_caption="预计剩余续航 76 km",
        actions=[("去充电", "find_charge"), ("稍后提醒", "later")],
        stats=[("剩余续航", "76 km"), ("最近桩", "3.2 km"), ("预计", "可到达")]),
    "导航-手机接力": dict(
        title="手机路线已发送", subtitle="高德路线同步到车机",
        card_title="已接收路线", card_value="36 分钟", card_sub="到人民广场 · 全程 12.4 km",
        stats=[("距离", "12.4 km"), ("时间", "36 分钟"), ("路况", "畅通")],
        actions=[("开始导航", "start_nav"), ("换一条", "reroute")]),
    "导航-语音搜索": dict(
        title="语音搜索", subtitle="说地名 · 出候选",
        list_title="猜你想去",
        rows=[("人民广场", "最近 · 12.4 km"), ("人民公园", "11.8 km"),
              ("人民路地铁站", "6.2 km"), ("人民广场地下车库", "12.4 km"),
              ("人民广场步行街", "12.6 km")]),
    "自动泊入": dict(
        title="自动泊入", subtitle="已识别车位 · 请松开方向盘",
        hero_value="正在泊入", hero_caption="继续行驶 0.5 m",
        actions=[("切换视角", "view"), ("暂停", "pause"),
                 ("继续", "resume"), ("退出", "exit")]),
    "手动/360 泊入": dict(
        title="360 泊入", subtitle="手动控制 · 全景辅助",
        hero_value="R 挡", hero_caption="后方 0.8 m · 请慢速",
        actions=[("左视", "view_left"), ("右视", "view_right"),
                 ("前视", "view_front"), ("退出", "exit")]),
    "互联-手机投屏": dict(
        title="手机投屏", subtitle="扫码连接 · 全屏映射",
        hero_icon="📱", hero_value="已连接", hero_caption="iPhone · 镜像模式",
        actions=[("开始投屏", "start_cast"), ("断开", "disconnect")],
        stats=[("设备", "iPhone 16"), ("延迟", "80 ms"), ("电量", "62%")]),
    "互联-CarPlay": dict(
        title="CarPlay", subtitle="已连接 · 无线",
        hero_icon="🚗", hero_value="已连接", hero_caption="iPhone · 无线 CarPlay",
        actions=[("进入 CarPlay", "open_carplay"), ("断开", "disconnect")],
        stats=[("设备", "iPhone 16"), ("信号", "强"), ("电量", "62%")]),
    "仪表-行程": dict(
        title="仪表行程", subtitle="当前 / 累计",
        hero_value="48", hero_caption="km/h · 本段 12.4 km",
        stats=[("本段", "12.4 km"), ("累计", "268 km"), ("续航", "420 km"),
               ("温度", "18°")],
        card_title="平均能耗", card_value="15.9 kWh"),
    "途中里程/电量": dict(
        title="途中电量", subtitle="距离下一站 42 km",
        hero_value="64%", hero_caption="预计到达剩余 31%",
        stats=[("剩余续航", "310 km"), ("下一站", "42 km"), ("预计到达", "31%"),
               ("空调", "24°")],
        card_title="平均能耗", card_value="15.9 kWh"),
}

# 数值真值：`数据位置 → 数据模型路径`（都用 / 分段）。
# 规则：**业务数值一律走绑定**。`SCREEN_DATA` 里的数字只当演示值（demo），用于出图和联调；
# 列在这里的槽位在 bind 模式下会被编译成 {"path": ...}，运行时由整车/服务数据填充，
# 取不到值时界面显示 "—"，而不是把编出来的数字当需求真值。
# 没列在这里的屏，要么沿用旧版面的专用数据模型，要么只含名词/动作（不涉及数值）。
BIND_DATA = {
    "宠物-主界面": {"hero_value": "veh/cabin/temp", "hero_caption": "veh/cabin/state",
                    "stats/0/1": "veh/battery/soc", "stats/1/1": "veh/climate/target"},
    "宠物-确认": {"hero_value": "veh/cabin/temp", "stats/0/1": "veh/cabin/temp"},
    "露营-离车不下电": {"hero_value": "veh/camp/state", "stats/0/1": "veh/battery/soc",
                        "stats/1/1": "veh/climate/target"},
    "充电-主界面": {"hero_value": "veh/charge/soc", "hero_caption": "veh/charge/state",
                    "stats/0/1": "veh/charge/remain", "stats/1/1": "veh/charge/power",
                    "stats/2/1": "veh/charge/target"},
    "充电-站点列表": {"detail_value": "svc/charger/name", "stats/0/1": "svc/charger/free",
                      "stats/1/1": "svc/charger/power", "stats/2/1": "svc/charger/price"},
    "充电地图": {"card_title": "svc/charger/name", "card_value": "svc/charger/dist",
                 "card_sub": "svc/charger/detail",
                 "stats/0/1": "svc/charger/free", "stats/1/1": "svc/charger/power",
                 "stats/2/1": "svc/charger/price"},
    "排队叫号": {"hero_value": "svc/queue/position", "hero_caption": "svc/queue/wait",
                 "stats/0/1": "svc/queue/ahead", "stats/1/1": "svc/queue/wait"},
    "换电进度": {"hero_caption": "svc/swap/state", "stats/0/1": "svc/swap/step",
                 "stats/1/1": "svc/swap/remain"},
    "换电结算": {"detail_value": "svc/swap/fee", "detail_sub": "svc/swap/rights",
                 "stats/0/1": "veh/charge/soc", "stats/1/1": "svc/swap/duration",
                 "stats/2/1": "svc/swap/rights"},
    "出站提示": {"hero_caption": "svc/swap/state", "stats/0/1": "veh/charge/soc",
                 "stats/1/1": "svc/swap/duration"},
    "电量/低电提醒": {"hero_value": "veh/battery/soc",
                      "hero_caption": "veh/battery/range_text",
                      "stats/0/1": "veh/battery/range",
                      "stats/1/1": "svc/charger/nearest",
                      "stats/2/1": "veh/battery/reach_text"},
    "途中里程/电量": {"hero_value": "veh/battery/soc", "hero_caption": "veh/trip/arrive_text",
                      "stats/0/1": "veh/battery/range", "stats/1/1": "veh/trip/next",
                      "stats/2/1": "veh/trip/arrive", "card_value": "veh/trip/consumption"},
    "仪表-行程": {"hero_value": "veh/speed", "hero_caption": "veh/trip/segment_text",
                  "stats/0/1": "veh/trip/segment", "stats/1/1": "veh/trip/total",
                  "stats/2/1": "veh/battery/range", "card_value": "veh/trip/consumption"},
    "导航-手机接力": {"card_value": "nav/route/duration", "card_sub": "nav/route/summary",
                      "stats/0/1": "nav/route/distance", "stats/1/1": "nav/route/duration"},
}

# ---------------------------------------------------------------- 待定数值结论（12-03）
# 按「动态量 → 绑定；取不到值 → 运行时显示 —；静态文案 → 允许演示」批量定下的结论。
# 这些路径是新增的绑定契约（建议 schema）：端上/服务按同名实现，取不到就显示 —，不许编数。
_BIND_SETTLE = {
    "灯光-夜间大灯": {"tiles/2/1": "veh/light/level"},
    "灯光-列表": {"rows/2/1": "veh/light/level", "rows/5/1": "veh/light/auto_delay"},
    "氛围灯-色轮": {"preview_caption": "veh/ambient/preview_text"},
    "氛围灯-纯色": {"preview_caption": "veh/ambient/preview_text"},
    "驾驶模式-调节": {"preview_caption": "veh/drive/preview_text"},
    "导航-语音搜索": {"rows/0/1": "svc/poi/0/summary", "rows/1/1": "svc/poi/1/summary", "rows/2/1":
        "svc/poi/2/summary", "rows/3/1": "svc/poi/3/summary", "rows/4/1": "svc/poi/4/summary"},
    "智驾-设置": {"rows/2/1": "veh/adas/sensitivity", "rows/3/1": "veh/adas/speed_offset"},
    "仪表-行程": {"stats/3/1": "veh/weather/temp"},
    "途中里程/电量": {"subtitle": "veh/trip/next_text", "stats/3/1": "veh/climate/target"},
    "自动泊入": {"hero_caption": "veh/park/instruction"},
    "手动/360 泊入": {"hero_caption": "veh/park/rear_text"},
    "语音-点餐/服务": {"bubbles/1/1": "svc/service/result_text"},
    "排队叫号": {"subtitle": "svc/queue/ahead_text"},
    "换电进度": {"subtitle": "svc/swap/hint"},
    "换电结算": {"rows/0/1": "svc/swap/rights", "rows/1/1": "svc/swap/fee", "rows/2/1": "svc/swap/fee",
        "rows/3/1": "svc/swap/fee"},
    "充电-主界面": {"subtitle": "svc/charger/eta_text"},
    "充电-站点列表": {"rows/0/1": "svc/charger/list/0/summary", "rows/1/1": "svc/charger/list/1/summary", "rows/2/0":
        "svc/charger/list/2/name", "rows/2/1": "svc/charger/list/2/summary", "rows/3/1": "svc/charger/list/3/summary", "rows/4/1": "svc/charger/list/4/summary", "detail_sub": "svc/charger/address"},
    "服务热线": {"stats/0/1": "svc/hotline/wait", "stats/1/1": "svc/hotline/last", "stats/2/1":
        "svc/hotline/missed"},
    "宠物-主界面": {"subtitle": "veh/cabin/summary_text"},
    "宠物-确认": {"hero_caption": "veh/pet/endurance_text", "stats/1/1": "veh/pet/vent_gap"},
    "互联-手机投屏": {"stats/0/1": "svc/phone/model", "stats/1/1": "svc/phone/latency", "stats/2/1":
        "svc/phone/battery"},
    "互联-CarPlay": {"stats/0/1": "svc/phone/model", "stats/2/1": "svc/phone/battery"},
    "首页-横屏卡片": {"rows/0/1": "nav/home/eta_text", "rows/2/1": "veh/trip/today", "rows/3/1":
        "veh/battery/summary_text", "rows/5/1": "env/weather/summary", "rows/6/1":
        "veh/climate/summary_text", "rows/7/1": "veh/climate/fan_text"},
    "首页-壁纸": {"hero_value": "veh/clock", "stats/0/1": "veh/battery/soc", "stats/1/1": "veh/weather/temp"},
    "场景-快捷卡": {"rows/5/0": "veh/scene/rest_text"},
    "星空模式": {"hero_value": "env/sky/star_count", "hero_caption": "env/sky/summary", "stats/0/1":
        "env/sky/window", "stats/2/1": "env/sky/constellation"},
    "露营模式": {"hero_value": "veh/cabin/temp", "stats/1/1": "veh/climate/target"},
    "充电地图": {"pins/0/3": "svc/charger/pin/0/free", "pins/1/3": "svc/charger/pin/1/free", "pins/2/0":
        "svc/charger/pin/2/name", "pins/2/3": "svc/charger/pin/2/free", "pins/3/3":
        "svc/charger/pin/3/free"},
}
for _screen, _locs in _BIND_SETTLE.items():
    BIND_DATA.setdefault(_screen, {}).update(_locs)

# 静态文案 / 产品策略：保留演示值（出图、联调用它），端上按同一句话实现，不参与数值真值。
ALLOW_DEMO = {
    ("服务热线", "hero_value"): "静态客服号码（运营信息，不随车况变化）",
    ("服务热线", "subtitle"): "静态服务时间（7×24 运营信息）",
    ("手动/360 泊入", "title"): "静态模式名（画面标题，不是读数）",
    ("露营-离车不下电", "hero_caption"): "产品策略文案（20% 阈值是产品定义，非实时读数）",
}


SLOTS = {
    "hero": ["hero-visual", "hero-value", "hero-caption", "primary-action"],
    "control": ["zones", "value-tiles", "steppers", "presets"],
    "picker": ["options", "selected", "preview"],
    "map": ["map", "instruction-card", "info-bar", "actions"],
    "camera": ["camera", "corner-overlay", "action-bar"],
    "list": ["list", "detail", "actions"],
    "timeline": ["axis", "points", "summary"],
    "hud": ["center-value", "side-metrics", "unit"],
    "settings": ["groups", "rows", "toggles"],
    "chat": ["bubbles", "candidates", "mic"],
    "grid": ["tiles", "section-title"],
    "imm": ["car-model", "hotspots", "summary"],
    "none": [],
}


def bigrams(text: str) -> set:
    cleaned = re.sub(r"[\s，。；：、,.!?！？()（）/·\-]+", "", text.lower())
    return {cleaned[i:i + 2] for i in range(len(cleaned) - 1)} or {cleaned}


def load_excel():
    data = json.loads(EXCEL_JSON.read_text("utf-8"))
    sheets = data["sheets"]
    cards = sheets[[n for n in sheets if "任务卡" in n][0]][1:]
    gallery = sheets[[n for n in sheets if "图库" in n][0]]
    return cards, gallery


def match_references(screen_name: str, gallery: list) -> list:
    """在 Excel「车机截图库」里按字面相似度找这个屏幕的参考截图（最多 3 张）。"""
    q = bigrams(screen_name)
    scored = []
    for row in gallery:
        label = str(row.get("C", "")) + str(row.get("D", ""))
        if row.get("C") == "界面/状态":      # 表头
            continue
        g = bigrams(label)
        shared = len(q & g)
        if not shared:
            continue
        score = shared / max(1, len(q))
        if score < 0.25:
            continue
        scored.append((score, row))
    scored.sort(key=lambda x: -x[0])
    refs = []
    for score, row in scored[:3]:
        refs.append({
            "id": row.get("A"),
            "screen": row.get("C"),
            "desc": row.get("D"),
            "model": row.get("E"),
            "match": row.get("F"),
            "url": row.get("I"),
            "keyword": row.get("J"),
            "score": round(score, 2),
        })
    return refs


# 参考库不止 Excel：有些屏幕没有任务卡但产品里确实存在（星空、露营）。
# 这类条目挂在扩展表里，cards=0，不参与覆盖率统计，但要能被检索到。
EXTENSIONS = [
    dict(name="星空模式", genre="hero", layout="stargaze", parked_only=True,
         data=dict(title="星空", subtitle="天窗已开 · 银河中心东南", hero_value="42",
                   hero_caption="今晚可见星等 6 · 云量 8%",
                   actions=[("开启天窗", "open_roof"), ("遮光帘", "curtain")],
                   stats=[("最佳时段", "22:40 – 23:30"), ("银河方位", "东南"),
                          ("流星雨", "双子座 · 12/14")])),
    dict(name="露营模式", genre="hero", layout=None, parked_only=True,
         data=dict(title="露营", subtitle="离车不下电 · 空调保持", hero_value="26.5°",
                   hero_caption="车内保持舒适 · 电量充足",
                   actions=[("开启露营", "camp_on"), ("设置", "camp_set")],
                   stats=[("剩余电量", "既有数据绑定"), ("空调", "保持 24°"),
                          ("氛围灯", "暖光")])),
    dict(name="充电地图", genre="map", layout="charging-map", parked_only=False,
         data=dict(title="充电地图", subtitle="地图选桩 · 空闲优先",
                   card_title="中央商场快充站", card_value="180 米",
                   card_sub="空闲 6/8 · 120 kW · 1.28 元/度",
                   stats=[("空闲桩", "6 / 8"), ("快充功率", "120 kW"), ("电价", "1.28 元/度")],
                   actions=[("筛选", "filter"), ("站点列表", "station_list")],
                   pins=[("中央商场快充站", 1210, 420, "6/8", True),
                         ("老码头超充", 1470, 640, "2/4", False),
                         ("世纪大道 P3 桩群", 980, 760, "9/12", False),
                         ("滨江公园快充", 1650, 900, "3/6", False)])),
]


def build():
    cards, gallery = load_excel()
    by_screen = defaultdict(list)
    for card in cards:
        screen = card.get("R") or "无（物理空间/搬运项）"
        by_screen[screen].append(card)

    missing = sorted(set(by_screen) - set(SCREEN_MAP))
    if missing:
        raise SystemExit(f"SCREEN_MAP 缺登记：{missing}")
    unused = sorted(set(SCREEN_MAP) - set(by_screen))
    if unused:
        raise SystemExit(f"SCREEN_MAP 有 Excel 里不存在的屏幕：{unused}")

    screens = []
    for name, (genre, layout, parked_only) in SCREEN_MAP.items():
        rows = by_screen.get(name, [])
        screens.append({
            "key": make_key(name),
            "name": name,
            "genre": genre,
            "layout": layout,
            "implemented": layout is not None,
            "parked_only": parked_only,
            "cards": len(rows),
            "card_codes": [r.get("F") for r in rows][:40],
            "slots": SLOTS[genre],
            "references": match_references(name, gallery),
            "data": SCREEN_DATA.get(name) or {},
            "bind": BIND_DATA.get(name) or {},
            "source": "excel",
        })
    for ext in EXTENSIONS:
        screens.append({
            "key": make_key(ext["name"]),
            "name": ext["name"],
            "genre": ext["genre"],
            "layout": ext["layout"],
            "implemented": ext["layout"] is not None,
            "parked_only": ext["parked_only"],
            "cards": 0,
            "card_codes": [],
            "slots": SLOTS[ext["genre"]],
            "references": match_references(ext["name"], gallery),
            "data": ext["data"],
            "bind": BIND_DATA.get(ext["name"]) or {},
            "source": "extension",
        })

    lib = {
        "version": "screen-lib-v1",
        "source": str(EXCEL_JSON),
        "canvas": CANVAS,
        "genres": GENRES,
        "stats": {
            "screens": len(screens),
            "excel_screens": len(SCREEN_MAP),
            "extensions": len(EXTENSIONS),
            "cards": sum(s["cards"] for s in screens),
            "implemented_screens": sum(1 for s in screens if s["implemented"]),
            "implemented_cards": sum(s["cards"] for s in screens if s["implemented"]),
            "genres": dict(Counter(s["genre"] for s in screens)),
        },
        "screens": screens,
    }
    OUT.write_text(json.dumps(lib, ensure_ascii=False, indent=1), encoding="utf-8")
    return lib


def make_key(name: str) -> str:
    table = {
        "无（物理空间/搬运项）": "none-cabin",
        "App-首页": "app-home",
        "App-车控": "app-control",
    }
    if name in table:
        return table[name]
    slug = re.sub(r"[^\w\u4e00-\u9fa5]+", "-", name).strip("-")
    return slug.lower()


def load_library():
    if not OUT.exists():
        return build()
    return json.loads(OUT.read_text("utf-8"))


if __name__ == "__main__":
    lib = build()
    print(json.dumps(lib["stats"], ensure_ascii=False))
