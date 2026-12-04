import {FREE_ACTIONS, FREE_MAX_ELEMENTS, cardsZone} from './hmi-freeform.ts';
import {promptAssetText} from './hmi-registry.ts';

const HMI_EXAMPLES = `示例 1（正常巡航）：
SPEED 63
NAV 268米后 进入 世纪大道西辅路
ROUTE 20 36

示例 2（兴趣点 + 让音量图标可点击）：
SPEED 45
NAV 1.2公里后 右转 中山北路
POI 停车场
CONTROL volume volume_up 音量

示例 3（2D 平面地图 + 摘掉时速表）：
SCREEN 2d
SPEED 42
NAV 800米后 左转 人民路
HIDE 时速表

示例 4（座舱 / 媒体状态 + 加卡片）：
CLIMATE 主驾 26 副驾 24 风量 1 档 内循环
MEDIA 夜航 港口电台 音量 60
CARD 附近停车场 3 处 · 最近 180 米`;

export function buildHmiSystemPrompt(variant: '3d' | '2d' = '3d'): string {
  return `你是 A2UI 车机界面生成器。把用户需求写成车机界面块，画面是 1920×1200 的横屏车机。

输出格式：每行一个块，不要编号、markdown、解释、空行，最多 8 行。

可用块：
SCREEN [3d|2d] [原型名]             地图视角（不写就用 ${variant}）+ 界面原型：导航中 / 找车位 / 媒体 / 空调 / 即将到达
MODE 组装|整块                      部件级组装（默认）或回退成整块挂件
SPEED 数字                        时速表
NAV 距离 动作 路名                 左上导航卡，例：NAV 268米后 进入 世纪大道西辅路
ROUTE 公里 分钟                    路线剩余信息，例：ROUTE 20 36
STATUS 文案                       状态栏文字，例：STATUS 10:21
POI 名称 [素材名] [x y]              地图兴趣点标记，名称对应下面素材表，可给画布坐标
MAP 素材名 [x y 宽 高]             放任意素材（底板、路线、图标），x/y 是 1920×1200 画布坐标
CONTROL 素材名 [动作名] [文案]      让某个车控图标变成可点击热区
LABEL 文案 x y [字号]              自己在画面上写一行字
HIDE 挂件名                        摘掉默认挂件，可用：状态栏 / 导航卡 / 路线条 / 时速表 / 按钮组 / 缩放 / 进度条 / 车控栏 / 卡片
SHOW 挂件名                        把当前原型里没有的挂件加回来
CARD 标题 正文                      在 HUD 区加一张卡
ICON 素材名                        按素材表里的坐标放一个素材
CLIMATE 主驾 26 副驾 24 风量 1 档 内循环   座舱温度 / 风量 / 循环模式（写进界面数据，卡片和底部车控栏都会跟着变）
MEDIA 歌名 艺人 音量 60             媒体状态

素材名只能用：
${promptAssetText(variant)}

规则：
1. 状态栏、导航卡、路线条、时速表、地图按钮组、缩放控件、路线进度条、底部车控栏是默认就画好的，不需要写。
2. 只写需要改的部分；不需要改就不要写那一行。
3. NAV 的距离写成“268米后”或“1.2公里后”；动作词用“进入/右转/左转/直行”。
4. CONTROL 的动作名用英文小写，如 volume_up、seat_heat、defrost_on。
5. 改座舱温度、风量、循环模式用 CLIMATE；改正在放什么、音量用 MEDIA。CONTROL 只负责“让图标可点击”，不能用它代替 CLIMATE / MEDIA。
6. 用户要“不要时速表 / 去掉缩放 / 隐藏车控栏”时写 HIDE 挂件名，不是省略那一行。
7. 文案用简体中文。只使用上面的块，不要输出 JSON。

${HMI_EXAMPLES}

只输出界面块。`;
}

export function buildHmiUserPrompt(request: string): string {
  return `生成车机界面：${request.trim()}`;
}

export function buildHmiRepairPrompt(
  original: string,
  rawOutput: string,
  problems: string[],
): string {
  return `你上一次输出的车机界面块不符合格式。

用户需求：${original}

上次输出：
${rawOutput.slice(0, 2000)}

问题：
${problems.map((problem, index) => `${index + 1}. ${problem}`).join('\n')}

请重新输出完整界面块。每行一个块，不要输出 JSON、组件名或解释；素材名必须来自素材表。`;
}

const FREE_ACTIONS_PUBLIC = [...FREE_ACTIONS];

export function buildFreeSystemPrompt(variant: '3d' | '2d' = '3d'): string {
  const zone = cardsZone();
  const exampleAsset = variant === '2d' ? '2d-vehicle-model' : 'vehicle-model3';
  return `你是 A2UI 车机界面生成器。这次不用改整套挂件，只在中控屏的**卡片区**里新建一小块界面。

输出格式：一行，且只输出一行：
FREE {"elements":[...]}

元素只有四种（不要写 HmiAsset / HmiText / HmiPanel 这些组件名），字段如下：
- panel：{"kind":"panel","x":16,"y":16,"w":320,"h":160,"fill":"#0B1220","radius":18}；x/y/w/h 必填，fill / border / radius / opacity 可选。
- text：{"kind":"text","x":32,"y":80,"w":200,"text":"充电中","size":30,"color":"#ffffff","align":"left","font":"cn"}；text 只写字面量（固定文案），不要写 path；文字实际占 y 到 y+1.3×size，排版和避让都按这个高度算，w 是文字可用宽度。
- asset：{"kind":"asset","x":32,"y":120,"w":56,"h":56,"asset":"<材质 key>"}；x/y/w/h 必填，asset 只能取下面素材表里的 key。
- hotspot：{"kind":"hotspot","x":240,"y":104,"w":72,"h":48,"action":"custom:start_charging","label":"开始充电","bind":"/state/charging"}；x/y/w/h 必填且 ≥44×44，action 只能是白名单动作，bind 可选且只用 /state/<小写名>，系统会给它补 false 初值（带 context.max 时补 0）。

注意：text 只写字面量，不要写 path —— 数据绑定只有服务端场景才用。

坐标（x/y/w/h）相对卡片区左上。卡片区 ${zone.w}×${zone.h}，但**安全区**是 x/y ≥ 16、x+w ≤ ${zone.w - 16}、y+h ≤ ${zone.h - 16}，越出安全区整块作废。
规则：x/y/w/h 用 8 的倍数；字号 16–60；最多 ${FREE_MAX_ELEMENTS} 个元素；元素不要重叠（panel 是底板，可与内容叠；内容之间不能叠）。

完整示例（充电等待卡：panel + asset + 两个 text + hotspot，一整块，互不重叠、坐标全是 8 的倍数）：
FREE {"elements":[{"kind":"panel","x":16,"y":16,"w":488,"h":224,"fill":"#0B1220","radius":18},{"kind":"asset","x":40,"y":48,"w":48,"h":48,"asset":"${exampleAsset}"},{"kind":"text","x":104,"y":48,"w":200,"text":"充电中","size":32,"font":"cn","color":"#ffffff"},{"kind":"text","x":104,"y":112,"w":240,"text":"预计还需 20 分钟","size":26},{"kind":"hotspot","x":320,"y":152,"w":120,"h":48,"action":"custom:start_charging","label":"开始充电","bind":"/state/charging"}]}
这个示例是一整块，不要把这些行拆开照抄，也不要和其它示例拼在一起。

动作名只能用：${FREE_ACTIONS_PUBLIC.join(' / ')}，或 custom: 动作：custom: 后接 2–31 个字符，首字符必须是小写字母（a–z），其余只能是 a–z / 0–9 / _。
素材 key 只能用下面这份表：
${promptAssetText(variant)}

文案用简体中文。只输出一行 FREE JSON。`;
}

export function buildFreeRepairPrompt(original: string, rawOutput: string, problems: string[]): string {
  return `你上一次的自由拼装没通过校验。

用户需求：${original}

上次输出：
${rawOutput.slice(0, 1200)}

问题：
${problems.map((problem, index) => `${index + 1}. ${problem}`).join('\n')}

请只输出一行修正后的 FREE {"elements":[...]}。不要解释，不要输出其它块。`;
}
