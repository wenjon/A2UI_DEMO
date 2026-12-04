/**
 * 车辆状态模拟器：docs/hmi-features-and-sim.md 第 3 节的实现。
 *
 * 纯计算模块（不联网、不依赖第三方库）：给定 (preset, simSec, seed) 永远算出同一份快照，
 * 所以「同一句场景文字 + 同一模拟时刻」画面数字可复现，回归测试能锁住。
 * 快照随 simSec 推进，因此同一句话在不同时刻读数不同（车速、剩余距离、曲目进度、充电 SOC）。
 *
 * 用法：
 *   node demo/server/hmi-sim.ts --list
 *   node demo/server/hmi-sim.ts --list --json
 *   node demo/server/hmi-sim.ts --preset jam --at 2520 --json
 *   node demo/server/hmi-sim.ts --preset city-cruise --at 300 --text
 *   node demo/server/hmi-sim.ts --preset city-cruise --at 300 \
 *     --control '[{"domain":"climate","key":"driverSetC","value":26}]'
 *
 * 也可以当模块用：demo/server/hmi-cli.ts 的 --sim 就是调 simSnapshot() + simMergeHmiData()。
 * 模拟器只负责「状态与读数」，界面怎么拼仍由 compileHmiBlocks 决定，不新增客户端组件类型。
 */

export type SimPresetName =
  | 'city-cruise'
  | 'jam'
  | 'highway-acc'
  | 'parking-search'
  | 'charging'
  | 'arrival'
  | 'rain-night'
  | 'fuel-city';

export type SimIncident = {
  type: string;
  speedLimit: number;
  distanceM: number;
  recommendedSpeed: number;
};

export type SimCharging = {
  station: string;
  connector: string;
  powerKw: number;
  voltageV: number;
  currentA: number;
  minutesToFull: number;
  pricePerKwh: number;
  billKwh: number;
  billYuan: number;
  socTarget: number;
};

export type SimSnapshot = {
  preset: string;
  label: string;
  clock: string;
  simSec: number;
  seed: number;
  geo: {city: string; road: string; speedLimit: number; segment: string};
  vehicle: {
    speed: number;
    gear: string;
    odometerKm: number;
    tripKm: number;
    driverPresent: boolean;
    doors: {driver: string; passenger: string; rearLeft: string; rearRight: string};
    lights: string;
    wiper: string;
    ambientC: number;
    tireBar: number[];
    tireWarn: string | null;
  };
  energy: {
    kind: 'electric' | 'combustion';
    soc: number | null;
    rangeKm: number;
    consumptionKwh100: number | null;
    batteryC: number | null;
    regen: string;
    fuelLevelPct: number | null;
    coolantC: number | null;
    rpm: number | null;
    fuelL100: number | null;
  };
  climate: {
    powerOn: boolean;
    acOn: boolean;
    autoOn: boolean;
    dualOn: boolean;
    driverSetC: number;
    passengerSetC: number;
    cabinC: number;
    fanLevel: number;
    fanDirection: string;
    recirc: string;
    defrost: boolean;
    seatHeat: {driver: number; passenger: number};
    steeringWheelHeat: boolean;
  };
  media: {
    source: string;
    title: string;
    artist: string;
    album: string | null;
    durationSec: number;
    positionSec: number;
    playback: string;
    volume: number;
    muted: boolean;
    nextTitle: string;
  };
  nav: {
    active: boolean;
    maneuver: string;
    maneuverDistanceM: number;
    road: string;
    nextRoad: string;
    remainingKm: number;
    remainingMin: number;
    eta: string;
    lanes: string[];
    traffic: string;
    incidents: SimIncident[];
  };
  charging: SimCharging | null;
  adas: {
    acc: boolean;
    accGapSteps: number | null;
    laneKeep: string;
    frontVehicleKmh: number | null;
    blindSpot: boolean;
    camera: string;
  };
  alerts: string[];
  controls: Record<string, unknown>;
};

export type SimCard = {title: string; body: string; group: string};

export type SimExplicit = {
  /** 块已经写过的数据域：模拟数据不再覆盖（speed / nav / route / status / climate / media / search / cards）。 */
  kinds?: Iterable<string>;
  /** CLIMATE 块具体写过的座舱键（driver / passenger / fan / mode）。 */
  climateKeys?: Iterable<string>;
  /** MEDIA 块具体写过的媒体键（title / artist / volume / position）。 */
  mediaKeys?: Iterable<string>;
  /** 已经存在的卡片标题（显式 CARD 或原型自带），同名卡不再加。 */
  cardTitles?: Iterable<string>;
};

export type SimMerge = {
  patch: Record<string, unknown>;
  cards: SimCard[];
  summary: {
    preset: string;
    simSec: number;
    clock: string;
    speed: number;
    soc: number | null;
    cardsAdded: number;
    alerts: number;
  };
};

export type SimAction = {domain: string; key: string; value?: unknown};

export type SimControlResult = {snapshot: SimSnapshot; applied: string[]; errors: string[]};

/** 快照里能接受车控指令的域。 */
export const SIM_CONTROL_DOMAINS = ['climate', 'media', 'adas', 'vehicle', 'energy'] as const;

const DEFAULT_SEED = 7;
const MAX_SIM_SEC = 86_400;
const FULL_RANGE_KM = 440;
const FUEL_TANK_L = 55;

// ---------------------------------------------------------------- 预设表

type SpeedShape = {
  center: number;
  lo: number;
  hi: number;
  amp1: number;
  period1: number;
  amp2: number;
  period2: number;
  jitter: number;
  /** arrival 这类场景：车速随时间线性下降。 */
  decayPerSec?: number;
};

type PresetSpec = {
  name: SimPresetName;
  label: string;
  note: string;
  kind: 'electric' | 'combustion';
  city: string;
  roads: string[];
  roadsAlt?: string[];
  segment: string;
  segmentAlt?: string;
  speedLimit: number;
  limitAlt?: {afterSec: number; limit: number};
  speed: SpeedShape;
  defaultSimSec: number;
  startClock: string;
  odometerKm: number;
  tripKm: number;
  nav: {
    active: boolean;
    maneuver: string;
    segmentM: number;
    startKm: number;
    minKm: number;
    lanes: string[];
    timeFactor: number;
  };
  incidents: {type: string; speedLimit: number; startM: number; loopM: number; recommendedSpeed: number}[];
  lights: string;
  wiper: string;
  ambientC: number;
  driverPresent: boolean;
  doors: {driver: string; passenger: string; rearLeft: string; rearRight: string};
  tires: number[];
  climate: {
    powerOn: boolean;
    acOn: boolean;
    autoOn: boolean;
    dualOn: boolean;
    driverSetC: number;
    passengerSetC: number;
    fanLevel: number;
    fanDirection: string;
    recirc: string;
    defrost: boolean;
    seatHeat: {driver: number; passenger: number};
    steeringWheelHeat: boolean;
  };
  media: {
    source: string;
    volume: number;
    muted: boolean;
    playback: string;
    startOffsetSec: number;
    tracks: {title: string; artist: string; album: string | null; durationSec: number}[];
  };
  energy: {
    socStart: number;
    socFloor: number;
    drainPerSec: number;
    consumptionBase: number;
    consumptionPerKmh: number;
    regen: string;
    fuelStart?: number;
    fuelFloor?: number;
    fuelBurnPerSec?: number;
  };
  charging?: {station: string; connector: string; pricePerKwh: number; capacityKwh: number; socTarget: number; powerKwStart: number};
  adas: {acc: boolean; accGapSteps: number | null; laneKeep: string; followFront: boolean; blindSpot: boolean; camera: string};
  search?: {title: string; lots: {name: string; distanceM: number; pricePerHour: number; emptyLots: number}[]};
};

const ALL_DOORS_CLOSED = {driver: '关', passenger: '关', rearLeft: '关', rearRight: '关'};

const RADIO_TRACKS = [
  {title: '夜航', artist: '港口电台 · FM 92.1', album: null, durationSec: 278},
  {title: '外滩夜色', artist: '港口电台 · FM 92.1', album: '夜色集', durationSec: 241},
  {title: '江城子', artist: '城市古典台 · FM 103.7', album: null, durationSec: 326},
];

const BLUETOOTH_TRACKS = [
  {title: '远行者', artist: '车载蓝牙 · 手机', album: '长途', durationSec: 296},
  {title: '高架上', artist: '车载蓝牙 · 手机', album: '长途', durationSec: 214},
  {title: '服务区见', artist: '车载蓝牙 · 手机', album: null, durationSec: 188},
];

const LOCAL_TRACKS = [
  {title: '雨夜电台', artist: '本地曲库 · 无损', album: '雨夜', durationSec: 254},
  {title: '末班地铁', artist: '本地曲库 · 无损', album: '雨夜', durationSec: 226},
];

const TRAFFIC_TRACKS = [
  {title: '路况快报', artist: '上海交通广播 · FM 105.7', album: null, durationSec: 96},
  {title: '早高峰慢摇', artist: '港口电台 · FM 92.1', album: null, durationSec: 214},
  {title: '中山北路', artist: '港口电台 · FM 92.1', album: '城市侧', durationSec: 232},
];

export const SIM_PRESETS: Record<SimPresetName, PresetSpec> = {
  'city-cruise': {
    name: 'city-cruise',
    label: '市区巡航',
    note: '45–65 km/h · 限速 60 · SOC 62–71%',
    kind: 'electric',
    city: '上海',
    roads: ['世纪大道西辅路', '河南中路', '中山北路'],
    segment: '畅通',
    speedLimit: 60,
    speed: {center: 55, lo: 45, hi: 65, amp1: 6, period1: 200, amp2: 2, period2: 47, jitter: 1.5},
    defaultSimSec: 1500,
    startClock: '10:21',
    odometerKm: 21437,
    tripKm: 18.4,
    nav: {active: true, maneuver: '直行', segmentM: 900, startKm: 12.4, minKm: 1.6, lanes: ['直行', '直行+右转'], timeFactor: 1.05},
    incidents: [{type: '测速相机', speedLimit: 60, startM: 1500, loopM: 2400, recommendedSpeed: 60}],
    lights: '近光',
    wiper: '关',
    ambientC: 18,
    driverPresent: true,
    doors: ALL_DOORS_CLOSED,
    tires: [2.42, 2.46, 2.38, 2.41],
    climate: {
      powerOn: true, acOn: true, autoOn: false, dualOn: true, driverSetC: 24, passengerSetC: 22,
      fanLevel: 2, fanDirection: '吹面', recirc: '内循环', defrost: false,
      seatHeat: {driver: 0, passenger: 0}, steeringWheelHeat: false,
    },
    media: {source: '网络电台', volume: 32, muted: false, playback: '播放中', startOffsetSec: 134, tracks: RADIO_TRACKS},
    energy: {socStart: 66, socFloor: 12, drainPerSec: 0.0025, consumptionBase: 11, consumptionPerKmh: 0.07, regen: '中'},
    adas: {acc: false, accGapSteps: null, laneKeep: '未激活', followFront: false, blindSpot: false, camera: '关闭'},
  },

  jam: {
    name: 'jam',
    label: '市区拥堵',
    note: '6–22 km/h · 限速 60 · 剩余时间膨胀 1.6–2.4 倍 · 空调负荷升高',
    kind: 'electric',
    city: '上海',
    roads: ['中山北路', '河南中路', '人民路'],
    segment: '缓行',
    speedLimit: 60,
    speed: {center: 14, lo: 6, hi: 22, amp1: 6, period1: 90, amp2: 2.5, period2: 23, jitter: 1.5},
    defaultSimSec: 2520,
    startClock: '08:41',
    odometerKm: 21437,
    tripKm: 12.6,
    nav: {active: true, maneuver: '右转', segmentM: 600, startKm: 16.6, minKm: 0.8, lanes: ['直行+右转', '右转'], timeFactor: 1.05},
    incidents: [
      {type: '测速相机', speedLimit: 60, startM: 1200, loopM: 2200, recommendedSpeed: 60},
      {type: '事故', speedLimit: 60, startM: 2600, loopM: 3600, recommendedSpeed: 45},
    ],
    lights: '近光',
    wiper: '关',
    ambientC: 12,
    driverPresent: true,
    doors: ALL_DOORS_CLOSED,
    tires: [2.4, 2.44, 2.36, 2.4],
    climate: {
      powerOn: true, acOn: true, autoOn: false, dualOn: true, driverSetC: 24, passengerSetC: 23,
      fanLevel: 4, fanDirection: '吹面', recirc: '外循环', defrost: false,
      seatHeat: {driver: 0, passenger: 0}, steeringWheelHeat: false,
    },
    media: {source: '网络电台', volume: 28, muted: false, playback: '播放中', startOffsetSec: 62, tracks: TRAFFIC_TRACKS},
    energy: {socStart: 58, socFloor: 12, drainPerSec: 0.0018, consumptionBase: 12, consumptionPerKmh: 0.09, regen: '强'},
    adas: {acc: false, accGapSteps: null, laneKeep: '未激活', followFront: true, blindSpot: false, camera: '关闭'},
  },

  'highway-acc': {
    name: 'highway-acc',
    label: '高速 ACC 跟车',
    note: '92–104 km/h · 限速 100（高架）/ 120（主线）· 跟车 2 档 · 车道保持激活',
    kind: 'electric',
    city: '上海',
    roads: ['延安高架', '内环高架'],
    roadsAlt: ['G50主线', '延安高架'],
    segment: '畅通',
    speedLimit: 100,
    limitAlt: {afterSec: 720, limit: 120},
    speed: {center: 98, lo: 92, hi: 104, amp1: 4, period1: 160, amp2: 1.5, period2: 41, jitter: 1.2},
    defaultSimSec: 1800,
    startClock: '09:05',
    odometerKm: 21437,
    tripKm: 41.2,
    nav: {active: true, maneuver: '直行', segmentM: 1200, startKm: 21.5, minKm: 2.4, lanes: ['直行', '直行+右转'], timeFactor: 1.05},
    incidents: [{type: '区间测速', speedLimit: 120, startM: 3200, loopM: 5200, recommendedSpeed: 120}],
    lights: '近光',
    wiper: '关',
    ambientC: 21,
    driverPresent: true,
    doors: ALL_DOORS_CLOSED,
    tires: [2.46, 2.5, 2.42, 2.45],
    climate: {
      powerOn: true, acOn: true, autoOn: true, dualOn: true, driverSetC: 23, passengerSetC: 22,
      fanLevel: 2, fanDirection: '吹面', recirc: '内循环', defrost: false,
      seatHeat: {driver: 0, passenger: 0}, steeringWheelHeat: false,
    },
    media: {source: '蓝牙', volume: 38, muted: false, playback: '播放中', startOffsetSec: 96, tracks: BLUETOOTH_TRACKS},
    energy: {socStart: 71, socFloor: 15, drainPerSec: 0.0035, consumptionBase: 8, consumptionPerKmh: 0.07, regen: '弱'},
    adas: {acc: true, accGapSteps: 2, laneKeep: '车道居中', followFront: true, blindSpot: false, camera: '关闭'},
  },

  'parking-search': {
    name: 'parking-search',
    label: '找车位',
    note: '8–25 km/h · 停车场 3 处（距离 / 价格 / 剩余车位）· 360° 影像',
    kind: 'electric',
    city: '上海',
    roads: ['中山北路', '人民路', '停车场入口'],
    segment: '缓行',
    speedLimit: 40,
    speed: {center: 16, lo: 8, hi: 25, amp1: 5, period1: 70, amp2: 2, period2: 25, jitter: 2},
    defaultSimSec: 900,
    startClock: '19:40',
    odometerKm: 21437,
    tripKm: 6.4,
    nav: {active: true, maneuver: '右转', segmentM: 400, startKm: 1.2, minKm: 0.15, lanes: ['右转'], timeFactor: 1.15},
    incidents: [{type: '学校区', speedLimit: 30, startM: 700, loopM: 1500, recommendedSpeed: 30}],
    lights: '近光',
    wiper: '关',
    ambientC: 14,
    driverPresent: true,
    doors: ALL_DOORS_CLOSED,
    tires: [2.38, 2.42, 2.36, 2.4],
    climate: {
      powerOn: true, acOn: true, autoOn: false, dualOn: false, driverSetC: 23, passengerSetC: 23,
      fanLevel: 2, fanDirection: '吹面', recirc: '内循环', defrost: false,
      seatHeat: {driver: 0, passenger: 0}, steeringWheelHeat: false,
    },
    media: {source: '网络电台', volume: 24, muted: false, playback: '播放中', startOffsetSec: 41, tracks: RADIO_TRACKS},
    energy: {socStart: 47, socFloor: 12, drainPerSec: 0.0016, consumptionBase: 12, consumptionPerKmh: 0.1, regen: '强'},
    adas: {acc: false, accGapSteps: null, laneKeep: '未激活', followFront: false, blindSpot: true, camera: '360°'},
    search: {
      title: '附近停车场',
      lots: [
        {name: '中央商场', distanceM: 180, pricePerHour: 8, emptyLots: 12},
        {name: '老码头地下库', distanceM: 420, pricePerHour: 10, emptyLots: 36},
        {name: '外滩观景停车库', distanceM: 760, pricePerHour: 6, emptyLots: 5},
      ],
    },
  },

  charging: {
    name: 'charging',
    label: '充电中',
    note: '直流 60–140 kW · SOC 单调上升 · 预计充满时间单调下降',
    kind: 'electric',
    city: '上海',
    roads: ['外滩 P5 充电区'],
    segment: '停车',
    speedLimit: 5,
    speed: {center: 0, lo: 0, hi: 0, amp1: 0, period1: 60, amp2: 0, period2: 30, jitter: 0},
    defaultSimSec: 1200,
    startClock: '21:15',
    odometerKm: 21437,
    tripKm: 22.8,
    nav: {active: true, maneuver: '到达', segmentM: 200, startKm: 0.4, minKm: 0.05, lanes: [], timeFactor: 1},
    incidents: [],
    lights: '示廓',
    wiper: '关',
    ambientC: 11,
    driverPresent: false,
    doors: ALL_DOORS_CLOSED,
    tires: [2.36, 2.4, 2.34, 2.38],
    climate: {
      powerOn: true, acOn: false, autoOn: true, dualOn: false, driverSetC: 22, passengerSetC: 22,
      fanLevel: 1, fanDirection: '吹面', recirc: '外循环', defrost: false,
      seatHeat: {driver: 0, passenger: 0}, steeringWheelHeat: false,
    },
    media: {source: '本地', volume: 16, muted: false, playback: '播放中', startOffsetSec: 88, tracks: LOCAL_TRACKS},
    energy: {socStart: 34, socFloor: 12, drainPerSec: 0, consumptionBase: 0, consumptionPerKmh: 0, regen: '关'},
    charging: {
      station: '特来电 · 外滩 P5', connector: '直流', pricePerKwh: 1.42, capacityKwh: 78, socTarget: 90, powerKwStart: 112,
    },
    adas: {acc: false, accGapSteps: null, laneKeep: '未激活', followFront: false, blindSpot: false, camera: '关闭'},
  },

  arrival: {
    name: 'arrival',
    label: '即将到达',
    note: '剩余 < 800 米 · < 3 分钟 · 车速递减 · 目的地提示',
    kind: 'electric',
    city: '上海',
    roads: ['世纪大道西辅路', '河南中路'],
    segment: '缓行',
    speedLimit: 40,
    speed: {center: 30, lo: 8, hi: 34, amp1: 3, period1: 60, amp2: 1, period2: 17, jitter: 1, decayPerSec: 0.02},
    defaultSimSec: 600,
    startClock: '22:05',
    odometerKm: 21437,
    tripKm: 24.6,
    nav: {active: true, maneuver: '到达', segmentM: 300, startKm: 1.4, minKm: 0.2, lanes: ['直行'], timeFactor: 1.1},
    incidents: [{type: '学校区', speedLimit: 30, startM: 600, loopM: 1400, recommendedSpeed: 30}],
    lights: '近光',
    wiper: '关',
    ambientC: 16,
    driverPresent: true,
    doors: ALL_DOORS_CLOSED,
    tires: [2.4, 2.44, 2.38, 2.42],
    climate: {
      powerOn: true, acOn: true, autoOn: false, dualOn: false, driverSetC: 23, passengerSetC: 22,
      fanLevel: 2, fanDirection: '吹面', recirc: '内循环', defrost: false,
      seatHeat: {driver: 0, passenger: 0}, steeringWheelHeat: false,
    },
    media: {source: '网络电台', volume: 26, muted: false, playback: '播放中', startOffsetSec: 152, tracks: RADIO_TRACKS},
    energy: {socStart: 41, socFloor: 12, drainPerSec: 0.002, consumptionBase: 12, consumptionPerKmh: 0.09, regen: '中'},
    adas: {acc: false, accGapSteps: null, laneKeep: '未激活', followFront: false, blindSpot: false, camera: '泊车'},
  },

  'rain-night': {
    name: 'rain-night',
    label: '雨夜',
    note: '外温 3–8 °C · 近光+雾灯 · 雨刮间歇 · 除霜开 · 后视镜 / 方向盘加热开',
    kind: 'electric',
    city: '上海',
    roads: ['中山北路', '延安高架'],
    segment: '畅通',
    speedLimit: 60,
    speed: {center: 48, lo: 38, hi: 58, amp1: 5, period1: 170, amp2: 2, period2: 43, jitter: 1.5},
    defaultSimSec: 1800,
    startClock: '23:10',
    odometerKm: 21437,
    tripKm: 31.9,
    nav: {active: true, maneuver: '左转', segmentM: 800, startKm: 9.5, minKm: 1.2, lanes: ['左转', '直行+左转'], timeFactor: 1.1},
    incidents: [
      {type: '积水', speedLimit: 50, startM: 1400, loopM: 2600, recommendedSpeed: 40},
      {type: '事故', speedLimit: 60, startM: 2800, loopM: 4200, recommendedSpeed: 45},
    ],
    lights: '近光+雾灯',
    wiper: '间歇',
    ambientC: 5,
    driverPresent: true,
    doors: ALL_DOORS_CLOSED,
    tires: [2.44, 2.48, 2.4, 2.44],
    climate: {
      powerOn: true, acOn: true, autoOn: true, dualOn: true, driverSetC: 25, passengerSetC: 23,
      fanLevel: 4, fanDirection: '吹窗', recirc: '外循环', defrost: true,
      seatHeat: {driver: 2, passenger: 1}, steeringWheelHeat: true,
    },
    media: {source: '网络电台', volume: 22, muted: false, playback: '播放中', startOffsetSec: 74, tracks: LOCAL_TRACKS},
    energy: {socStart: 52, socFloor: 12, drainPerSec: 0.003, consumptionBase: 12, consumptionPerKmh: 0.08, regen: '中'},
    adas: {acc: false, accGapSteps: null, laneKeep: '辅助', followFront: false, blindSpot: true, camera: '360°'},
  },

  'fuel-city': {
    name: 'fuel-city',
    label: '燃油车对照',
    note: '油量 % · 冷却液 88–96 °C · 转速 1200–2400 · 瞬时油耗 6–10 L/100km',
    kind: 'combustion',
    city: '上海',
    roads: ['河南中路', '中山北路'],
    segment: '缓行',
    speedLimit: 60,
    speed: {center: 42, lo: 28, hi: 52, amp1: 6, period1: 150, amp2: 2, period2: 37, jitter: 1.5},
    defaultSimSec: 1500,
    startClock: '17:35',
    odometerKm: 88412,
    tripKm: 12.4,
    nav: {active: true, maneuver: '直行', segmentM: 700, startKm: 8.5, minKm: 1, lanes: ['直行'], timeFactor: 1.1},
    incidents: [{type: '测速相机', speedLimit: 60, startM: 1100, loopM: 2000, recommendedSpeed: 60}],
    lights: '近光',
    wiper: '关',
    ambientC: 13,
    driverPresent: true,
    doors: ALL_DOORS_CLOSED,
    tires: [2.34, 2.38, 2.32, 2.36],
    climate: {
      powerOn: true, acOn: false, autoOn: false, dualOn: false, driverSetC: 22, passengerSetC: 21,
      fanLevel: 3, fanDirection: '吹面+吹脚', recirc: '内循环', defrost: false,
      seatHeat: {driver: 1, passenger: 0}, steeringWheelHeat: false,
    },
    media: {source: '蓝牙', volume: 34, muted: false, playback: '播放中', startOffsetSec: 118, tracks: BLUETOOTH_TRACKS},
    energy: {
      socStart: 0, socFloor: 0, drainPerSec: 0, consumptionBase: 4.5, consumptionPerKmh: 0.07, regen: '关',
      fuelStart: 21, fuelFloor: 6, fuelBurnPerSec: 0.0012,
    },
    adas: {acc: false, accGapSteps: null, laneKeep: '未激活', followFront: false, blindSpot: false, camera: '关闭'},
  },
};

const PRESET_ALIASES: Record<string, SimPresetName> = {
  市区巡航: 'city-cruise',
  巡航: 'city-cruise',
  市区: 'city-cruise',
  city: 'city-cruise',
  cruise: 'city-cruise',
  拥堵: 'jam',
  堵车: 'jam',
  早高峰: 'jam',
  jam: 'jam',
  高速: 'highway-acc',
  高架: 'highway-acc',
  acc: 'highway-acc',
  highway: 'highway-acc',
  找车位: 'parking-search',
  停车: 'parking-search',
  停车场: 'parking-search',
  parking: 'parking-search',
  充电: 'charging',
  充电中: 'charging',
  charge: 'charging',
  到达: 'arrival',
  即将到达: 'arrival',
  arrival: 'arrival',
  雨夜: 'rain-night',
  下雨: 'rain-night',
  夜间: 'rain-night',
  rain: 'rain-night',
  油车: 'fuel-city',
  燃油: 'fuel-city',
  燃油车: 'fuel-city',
  fuel: 'fuel-city',
};

export const SIM_PRESET_NAMES = Object.keys(SIM_PRESETS) as SimPresetName[];

/** 控制台 / Agent 可能写中文名，这里统一成契约里的 preset 名。 */
export function resolveSimPreset(raw: string | undefined): SimPresetName | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const lowered = text.toLowerCase();
  if (SIM_PRESETS[lowered as SimPresetName]) return lowered as SimPresetName;
  return PRESET_ALIASES[text] ?? PRESET_ALIASES[lowered] ?? null;
}

export function simPresetList(): {
  name: string;
  label: string;
  note: string;
  kind: string;
  city: string;
  defaultSimSec: number;
  speedLimit: number;
  segment: string;
}[] {
  return SIM_PRESET_NAMES.map(name => {
    const preset = SIM_PRESETS[name];
    return {
      name: preset.name,
      label: preset.label,
      note: preset.note,
      kind: preset.kind,
      city: preset.city,
      defaultSimSec: preset.defaultSimSec,
      speedLimit: preset.speedLimit,
      segment: preset.segment,
    };
  });
}

// ---------------------------------------------------------------- 小工具

/** 可复现噪声：同一 (seed, salt) 永远同一个 [0,1) 值。 */
function noise(seed: number, salt: number): number {
  let x = (Math.imul(seed + 1, 0x9e3779b9) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x735a2d97) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0xe6c9e185) >>> 0;
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function round(value: number, digits = 0): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function minutesOf(clock: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock);
  if (!match) return 0;
  return (Number(match[1]) * 60 + Number(match[2])) % 1440;
}

function clockFromMinutes(min: number): string {
  const wrapped = ((Math.round(min) % 1440) + 1440) % 1440;
  const hh = Math.floor(wrapped / 60);
  const mm = wrapped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function clockAt(preset: PresetSpec, simSec: number): string {
  return clockFromMinutes(minutesOf(preset.startClock) + simSec / 60);
}

function secondsToClock(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return `${mm}:${String(ss).padStart(2, '0')}`;
}

/** 420 → 「420 米」；1200 → 「1.2 公里」。 */
function distanceText(meters: number): string {
  if (meters >= 1000) return `${round(meters / 1000, 1)} 公里`;
  const stepped = Math.max(10, Math.round(meters / 10) * 10);
  return `${stepped} 米`;
}

function specFor(presetName: string): PresetSpec {
  const resolved = resolveSimPreset(presetName);
  if (!resolved) {
    throw new Error(`没有模拟预设 “${presetName}”：可用 ${SIM_PRESET_NAMES.join(' / ')}`);
  }
  return SIM_PRESETS[resolved];
}

/** 当前机动段属于哪条路（随行驶距离推进，可复现）。 */
function segmentIndex(preset: PresetSpec, traveledMeters: number): number {
  const roads = preset.roads.length ? preset.roads : ['当前道路'];
  const segmentM = Math.max(120, preset.nav.segmentM);
  return Math.floor(traveledMeters / segmentM) % roads.length;
}

function speedAt(preset: PresetSpec, simSec: number, seed: number, limit?: number): number {
  const shape = preset.speed;
  if (shape.hi === 0) return 0;
  const salt = saltOf(preset.name);
  const phase = noise(seed, salt + 3) * Math.PI * 2;
  const center = shape.decayPerSec
    ? Math.max(shape.lo, shape.center - shape.decayPerSec * simSec)
    : shape.center;
  const value =
    center +
    shape.amp1 * Math.sin((2 * Math.PI * simSec) / Math.max(1, shape.period1) + phase) +
    shape.amp2 * Math.sin((2 * Math.PI * simSec) / Math.max(1, shape.period2)) +
    (noise(seed, salt + 7 + (simSec % 97)) - 0.5) * 2 * shape.jitter;
  // ACC / 司机会照着限速开：车速不会明显超过当时路段的限速。
  const hi = limit == null ? shape.hi : Math.min(shape.hi, limit);
  return clamp(Math.round(value), Math.min(shape.lo, hi), hi);
}

function saltOf(name: string): number {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash % 977;
}

/** 限速可以随路段变（高架 100 → 主线 120）。 */
function limitAt(preset: PresetSpec, simSec: number): number {
  return preset.limitAlt && simSec >= preset.limitAlt.afterSec ? preset.limitAlt.limit : preset.speedLimit;
}

/** 1 秒一步的解析积分：跑得越久里程越多，剩余距离只会变小。 */
function traveledMeters(preset: PresetSpec, simSec: number, seed: number): number {
  if (simSec <= 0) return 0;
  let meters = 0;
  for (let sec = 0; sec < simSec; sec += 1) {
    meters += speedAt(preset, sec, seed, limitAt(preset, sec)) / 3.6;
  }
  return Math.round(meters);
}

/** 路况 / 温度对续航的折损系数（CLTC → 实际续航）。 */
function rangeFactor(segment: string, ambientC: number, kind: 'electric' | 'combustion'): number {
  let factor = segment === '畅通' ? 0.97 : segment === '停车' ? 0.88 : segment === '拥堵' ? 0.78 : 0.9;
  if (kind === 'electric') {
    if (ambientC <= 5) factor -= 0.14;
    else if (ambientC <= 10) factor -= 0.09;
    else if (ambientC <= 16) factor -= 0.04;
  }
  return factor;
}

function cabinTemperature(preset: PresetSpec, climate: PresetSpec['climate'], simSec: number): number {
  const target = (climate.driverSetC + climate.passengerSetC) / 2 + (climate.fanLevel >= 4 ? 0.4 : 0);
  if (!climate.powerOn) {
    // 熄了空调，车内温度回落到环境温度的路上。
    return round(preset.ambientC + (target - preset.ambientC) * Math.exp(-simSec / 900), 1);
  }
  return round(preset.ambientC + (target - preset.ambientC) * (1 - Math.exp(-simSec / 420)), 1);
}

function mediaAt(preset: PresetSpec, simSec: number): {
  index: number;
  title: string;
  artist: string;
  album: string | null;
  durationSec: number;
  positionSec: number;
  nextTitle: string;
} {
  const tracks = preset.media.tracks;
  const total = tracks.reduce((sum, track) => sum + track.durationSec, 0) || 1;
  let pos = (preset.media.startOffsetSec + simSec) % total;
  let index = 0;
  for (let i = 0; i < tracks.length; i += 1) {
    if (pos < tracks[i].durationSec) {
      index = i;
      break;
    }
    pos -= tracks[i].durationSec;
    index = i;
  }
  const track = tracks[index] ?? tracks[0];
  const next = tracks[(index + 1) % tracks.length] ?? track;
  return {
    index,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationSec: track.durationSec,
    positionSec: Math.min(track.durationSec, Math.max(0, Math.round(pos))),
    nextTitle: next.title,
  };
}

/** 充电电流换算：功率 kW → SOC 每秒涨几个百分点（78 kWh 包、恒流段）。 */
function chargeRatePerSec(preset: PresetSpec): number {
  const spec = preset.charging;
  if (!spec) return 0;
  return (100 * spec.powerKwStart) / (spec.capacityKwh * 3600);
}

function chargePowerKw(preset: PresetSpec, soc: number, simSec: number, seed: number): number {
  const spec = preset.charging;
  if (!spec) return 0;
  // 恒流段先到 68%，之后功率往下收（BMS 限流），叠一点电网波动。
  const taper = soc < 68 ? 1 : Math.max(0.5, 1 - (soc - 68) * 0.018);
  const wave = (noise(seed, saltOf(preset.name) + 13 + Math.floor(simSec / 120)) - 0.5) * 6;
  return clamp(round(spec.powerKwStart * taper + wave, 1), 45, 140);
}

function chargingAt(preset: PresetSpec, soc: number, simSec: number, seed: number): SimCharging | null {
  const spec = preset.charging;
  if (!spec || preset.kind !== 'electric') return null;
  const powerKw = chargePowerKw(preset, soc, simSec, seed);
  const voltageV = round(402 + (soc - 50) * 0.16, 1);
  const currentA = round((powerKw * 1000) / voltageV, 1);
  const remainingKwh = Math.max(0, ((spec.socTarget - soc) / 100) * spec.capacityKwh);
  const minutesToFull = Math.max(0, Math.ceil((remainingKwh / Math.max(6, powerKw)) * 60));
  const billKwh = round((Math.max(0, soc - preset.energy.socStart) / 100) * spec.capacityKwh, 1);
  return {
    station: spec.station,
    connector: spec.connector,
    powerKw,
    voltageV,
    currentA,
    minutesToFull,
    pricePerKwh: spec.pricePerKwh,
    billKwh,
    billYuan: round(billKwh * spec.pricePerKwh, 2),
    socTarget: spec.socTarget,
  };
}

// ---------------------------------------------------------------- 快照

/** 取某个预设在某模拟时刻的整车快照（同一 preset + simSec + seed 永远同一份）。 */
export function simSnapshot(presetName: string, simSec?: number | null, seed?: number | null): SimSnapshot {
  const preset = specFor(presetName);
  const seconds = clamp(Math.round(simSec == null ? preset.defaultSimSec : simSec), 0, MAX_SIM_SEC);
  const seedRawValue = seed == null ? null : Number(seed);
  const seedValue = seedRawValue == null || !Number.isFinite(seedRawValue) ? DEFAULT_SEED : Math.trunc(seedRawValue);
  const salt = saltOf(preset.name);

  const altActive = Boolean(preset.limitAlt && seconds >= preset.limitAlt.afterSec);
  const speedLimit = limitAt(preset, seconds);
  const speed = speedAt(preset, seconds, seedValue, speedLimit);
  const meters = traveledMeters(preset, seconds, seedValue);
  const traveledKm = meters / 1000;

  const segment = altActive && preset.segmentAlt ? preset.segmentAlt : preset.segment;
  const roads = altActive && preset.roadsAlt?.length ? preset.roadsAlt : preset.roads;
  const roadIndex = segmentIndex(preset, meters);
  const road = roads[roadIndex % roads.length] ?? preset.roads[0];
  const nextRoad = roads[(roadIndex + 1) % roads.length] ?? road;

  const remainingKm = round(Math.max(preset.nav.minKm, preset.nav.startKm - traveledKm), 1);
  const segmentM = Math.max(120, preset.nav.segmentM);
  const withinSegment = meters % segmentM;
  // 最后一个机动段不会超过剩余路程：到地方了就不该还「400 米后右转」。
  const maneuverDistanceM = Math.min(Math.max(20, segmentM - withinSegment), Math.max(20, remainingKm * 1000));
  const effectiveSpeed = Math.max(8, speed);
  const remainingMin = Math.max(1, Math.round(((remainingKm / effectiveSpeed) * 60) * preset.nav.timeFactor));
  const clock = clockAt(preset, seconds);
  const eta = clockFromMinutes(minutesOf(clock) + remainingMin);

  const socActive = preset.kind === 'electric';
  const soc = socActive
    ? round(
        preset.charging
          ? Math.min(preset.charging.socTarget, preset.energy.socStart + chargeRatePerSec(preset) * seconds)
          : Math.max(preset.energy.socFloor, preset.energy.socStart - preset.energy.drainPerSec * seconds),
        1,
      )
    : null;

  const fuelLevelPct = preset.kind === 'combustion'
    ? round(Math.max(preset.energy.fuelFloor ?? 6, (preset.energy.fuelStart ?? 24) - (preset.energy.fuelBurnPerSec ?? 0.001) * seconds), 1)
    : null;

  const consumptionKwh100 = socActive
    ? preset.charging && speed === 0
      ? null
      : round(preset.energy.consumptionBase + preset.energy.consumptionPerKmh * speed, 1)
    : null;
  const fuelL100 = preset.kind === 'combustion'
    ? round(preset.energy.consumptionBase + preset.energy.consumptionPerKmh * speed, 1)
    : null;

  const factor = rangeFactor(segment, preset.ambientC, preset.kind);
  const rangeKm = preset.kind === 'electric'
    ? Math.round(((soc ?? 0) / 100) * FULL_RANGE_KM * factor)
    : Math.round(((fuelLevelPct ?? 0) / 100) * FUEL_TANK_L * (100 / Math.max(3, fuelL100 ?? 8)));

  const batteryC = socActive
    ? round(clamp(22 + speed * 0.04 + (preset.charging ? (soc ?? 0) * 0.14 : 0) + (noise(seedValue, salt + 29) - 0.5) * 2, 18, 42), 1)
    : null;

  const coolantC = preset.kind === 'combustion'
    ? round(88 + 6 * (1 - Math.exp(-seconds / 420)) + speed * 0.02, 1)
    : null;
  const rpm = preset.kind === 'combustion'
    ? Math.round((800 + speed * 22 + (noise(seedValue, salt + 41 + seconds % 53) - 0.5) * 160) / 50) * 50
    : null;

  const tireBase = preset.tires;
  const tireBar = tireBase.map((bar, index) =>
    round(clamp(bar + speed * 0.0012 + seconds * 0.000004 + (noise(seedValue, salt + 53 + index) - 0.5) * 0.03, 1.9, 2.8), 2),
  );
  const tireNames = ['左前', '右前', '左后', '右后'];
  const lowIndex = tireBar.findIndex(bar => bar <= 2.05);
  const tireWarn = lowIndex >= 0 ? `${tireNames[lowIndex]} ${tireBar[lowIndex].toFixed(2)} bar 偏低` : null;

  const climateSpec = preset.climate;
  const climate = {
    ...climateSpec,
    seatHeat: {...climateSpec.seatHeat},
    cabinC: cabinTemperature(preset, climateSpec, seconds),
  };

  const track = mediaAt(preset, seconds);
  const media = {
    source: preset.media.source,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationSec: track.durationSec,
    positionSec: preset.media.playback === '播放中' ? track.positionSec : mediaStartOffset(preset),
    playback: preset.media.playback,
    volume: preset.media.volume,
    muted: preset.media.muted,
    nextTitle: track.nextTitle,
  };

  const incidents: SimIncident[] = preset.incidents.map(incident => {
    const loop = Math.max(400, incident.loopM);
    const raw = ((incident.startM - (meters % loop)) % loop + loop) % loop;
    const distanceM = raw < 80 ? loop : raw;
    return {
      type: incident.type,
      speedLimit: incident.speedLimit,
      distanceM: Math.round(distanceM),
      recommendedSpeed: incident.recommendedSpeed,
    };
  });

  const charging = chargingAt(preset, soc ?? 0, seconds, seedValue);

  const adas = {
    acc: preset.adas.acc,
    accGapSteps: preset.adas.accGapSteps,
    laneKeep: preset.adas.laneKeep,
    frontVehicleKmh: preset.adas.followFront ? clamp(Math.round(speed + (preset.adas.acc ? 1 : 3)), 0, 130) : null,
    blindSpot: preset.adas.blindSpot,
    camera: preset.adas.camera,
  };

  const snapshot: SimSnapshot = {
    preset: preset.name,
    label: preset.label,
    clock,
    simSec: seconds,
    seed: seedValue,
    geo: {city: preset.city, road, speedLimit, segment},
    vehicle: {
      speed,
      gear: speed === 0 ? 'P' : 'D',
      odometerKm: Math.round(preset.odometerKm + traveledKm),
      tripKm: round(preset.tripKm + traveledKm, 1),
      driverPresent: preset.driverPresent,
      doors: {...preset.doors},
      lights: preset.lights,
      wiper: preset.wiper,
      ambientC: preset.ambientC,
      tireBar,
      tireWarn,
    },
    energy: {
      kind: preset.kind,
      soc,
      rangeKm,
      consumptionKwh100,
      batteryC,
      regen: preset.energy.regen,
      fuelLevelPct,
      coolantC,
      rpm,
      fuelL100,
    },
    climate,
    media,
    nav: {
      active: preset.nav.active,
      maneuver: preset.nav.maneuver,
      maneuverDistanceM,
      road,
      nextRoad,
      remainingKm,
      remainingMin,
      eta,
      lanes: [...preset.nav.lanes],
      traffic: segment,
      incidents,
    },
    charging,
    adas,
    alerts: [],
    controls: {},
  };

  snapshot.alerts = alertsFor(snapshot);
  return snapshot;
}

function mediaStartOffset(preset: PresetSpec): number {
  return Math.min(preset.media.tracks[0]?.durationSec ?? 0, preset.media.startOffsetSec);
}

function alertsFor(snapshot: SimSnapshot): string[] {
  const alerts: string[] = [];
  for (const incident of snapshot.nav.incidents) {
    alerts.push(`前方 ${distanceText(incident.distanceM)} ${incident.type} ${incident.recommendedSpeed}`);
  }
  if (snapshot.geo.speedLimit && snapshot.vehicle.speed > snapshot.geo.speedLimit) {
    alerts.push(`超过限速 ${snapshot.geo.speedLimit}（当前 ${snapshot.vehicle.speed}）`);
  }
  if (snapshot.energy.kind === 'electric' && (snapshot.energy.soc ?? 0) <= 20) {
    alerts.push(`电量 ${Math.round(snapshot.energy.soc ?? 0)}% · 就近补电`);
  }
  if (snapshot.energy.kind === 'combustion' && (snapshot.energy.fuelLevelPct ?? 0) <= 20) {
    alerts.push(`油量偏低 ${Math.round(snapshot.energy.fuelLevelPct ?? 0)}% · 就近加油`);
  }
  if (snapshot.vehicle.tireWarn) alerts.push(snapshot.vehicle.tireWarn);
  if (snapshot.charging) {
    alerts.push(`充电中 ${snapshot.charging.powerKw} kW · ${snapshot.charging.minutesToFull} 分钟充满`);
  }
  return alerts;
}

// ---------------------------------------------------------------- 并进场景 JSON

/** 块里写过的数据域 / 具体键：模拟数据只填没被写过的，显式指令永远优先。 */
export function explicitFromBlocks(blocks: {kind: string; args?: string[]}[]): SimExplicit {
  const kinds = new Set<string>();
  const climateKeys = new Set<string>();
  const mediaKeys = new Set<string>();
  const cardTitles = new Set<string>();

  for (const block of blocks) {
    const kind = String(block.kind ?? '').toUpperCase();
    const args = block.args ?? [];
    const text = args.join(' ');
    if (kind === 'SPEED') kinds.add('speed');
    if (kind === 'NAV') kinds.add('nav');
    if (kind === 'ROUTE') kinds.add('route');
    if (kind === 'STATUS') kinds.add('status');
    if (kind === 'CARD') {
      kinds.add('cards');
      if (args[0]) cardTitles.add(args[0]);
    }
    if (kind === 'CLIMATE') {
      kinds.add('climate');
      // 跟 compileHmiBlocks 的读法对齐：第一个温度算主驾，两个温度第二个算副驾。
      const temps = [...text.matchAll(/(\d{1,2})\s*(?:度|°|℃)?/g)]
        .map(match => Number(match[1]))
        .filter(value => value >= 14 && value <= 32);
      if (/主驾|驾驶员|左边|\d\s*(?:度|°|℃)/.test(text) || temps.length) climateKeys.add('driver');
      if (/副驾|乘客|右边/.test(text) || temps.length > 1) climateKeys.add('passenger');
      if (/风量|风速/.test(text) || /\d\s*档/.test(text)) climateKeys.add('fan');
      if (/内循环|外循环|自动|制冷|制热/.test(text)) climateKeys.add('mode');
    }
    if (kind === 'MEDIA') {
      kinds.add('media');
      if (/音量|volume/i.test(text)) mediaKeys.add('volume');
      const leftover = args
        .join(' ')
        .replace(/音量\s*\d*/g, '')
        .replace(/播放|听|放|音乐|媒体|电台|收音机|下一首|上一首|暂停|停止|静音|蓝牙|USB|本地/g, '')
        .trim();
      if (leftover) {
        mediaKeys.add('title');
        mediaKeys.add('artist');
      }
    }
    // CONTROL 也会被 compileHmiBlocks 顺手并进 /climate、/media（temp-driver / fan-level / volume）。
    if (kind === 'CONTROL') {
      const head = String(args[0] ?? '').toLowerCase();
      if (/temp.*driver|driver.*temp/.test(head)) {
        kinds.add('climate');
        climateKeys.add('driver');
      } else if (/temp.*passenger|passenger.*temp/.test(head)) {
        kinds.add('climate');
        climateKeys.add('passenger');
      } else if (/fan/.test(head)) {
        kinds.add('climate');
        climateKeys.add('fan');
      } else if (/volume/.test(head)) {
        kinds.add('media');
        mediaKeys.add('volume');
      }
    }
  }

  return {kinds, climateKeys, mediaKeys, cardTitles};
}

/** 卡片标题按域固定（不带空格，可直接当 CARD 行的标题）。 */
const CARD_TITLES = {
  vehicle: '车辆状态',
  electric: '电量·续航',
  fuel: '油量·续航',
  charging: '充电',
  tire: '胎压',
  road: '路况·限速',
  incidents: '前方事件',
  media: '媒体',
  parking: '附近停车场',
  climate: '座舱空调',
  arrival: '即将到达',
};

const CARD_ORDER: Record<string, (keyof typeof CARD_TITLES)[]> = {
  'city-cruise': ['road', 'electric', 'vehicle', 'media', 'tire', 'incidents'],
  jam: ['road', 'incidents', 'electric', 'media', 'vehicle', 'tire'],
  'highway-acc': ['road', 'vehicle', 'electric', 'media', 'incidents', 'tire'],
  'parking-search': ['parking', 'road', 'vehicle', 'media', 'electric', 'tire'],
  charging: ['charging', 'electric', 'vehicle', 'media', 'tire', 'road'],
  arrival: ['road', 'incidents', 'electric', 'vehicle', 'media', 'tire'],
  'rain-night': ['vehicle', 'road', 'incidents', 'electric', 'media', 'tire'],
  'fuel-city': ['vehicle', 'fuel', 'road', 'incidents', 'media', 'tire'],
};

/** 原型自带的 HUD 卡（和 hmi-archetypes.archetypeCards 对齐），模拟卡不能把它挤掉。 */
const ARCHETYPE_CARD: Record<string, keyof typeof CARD_TITLES | null> = {
  parking: 'parking',
  media: 'media',
  climate: 'climate',
  arrival: 'arrival',
  navigation: null,
};

function shortArtist(artist: string): string {
  const parts = artist.split(' · ');
  return parts[1] ?? parts[0];
}

export function simMergeHmiData(
  data: Record<string, unknown>,
  snapshot: SimSnapshot,
  explicit: SimExplicit = {},
  options: {archetype?: string; maxCards?: number} = {},
): SimMerge {
  const kinds = new Set(explicit.kinds ?? []);
  const climateKeys = new Set(explicit.climateKeys ?? []);
  const mediaKeys = new Set(explicit.mediaKeys ?? []);
  const maxCards = options.maxCards == null ? 2 : Math.max(0, options.maxCards);

  const existingClimate = (data.climate ?? {}) as Record<string, unknown>;
  const existingMedia = (data.media ?? {}) as Record<string, unknown>;

  const simClimate = simClimateStrings(snapshot);
  const simMedia = simMediaStrings(snapshot);

  const patch: Record<string, unknown> = {};

  if (!kinds.has('speed')) patch.speed = snapshot.vehicle.speed;
  if (!kinds.has('nav')) {
    patch.nav = {
      distance: `${distanceText(snapshot.nav.maneuverDistanceM)}后`,
      label: snapshot.nav.maneuver,
      road: snapshot.nav.nextRoad,
    };
  }
  if (!kinds.has('route')) {
    patch.route = {distance: String(snapshot.nav.remainingKm), time: String(snapshot.nav.remainingMin)};
  }
  if (!kinds.has('status')) patch.status = {text: snapshot.clock};

  const climatePatch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(simClimate)) {
    if (climateKeys.has(key)) continue;
    climatePatch[key] = value;
  }
  if (Object.keys(climatePatch).length) patch.climate = climatePatch;

  const mediaPatch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(simMedia)) {
    // 用户点名了歌，进度条就不该还停在模拟曲库的那首上。
    if (mediaKeys.has(key) || (key === 'position' && mediaKeys.has('title'))) continue;
    mediaPatch[key] = value;
  }
  if (Object.keys(mediaPatch).length) patch.media = mediaPatch;

  const preset = SIM_PRESETS[snapshot.preset as SimPresetName];
  if (preset?.search) {
    const lots = preset.search.lots;
    patch.search = {
      title: preset.search.title,
      count: `${lots.length} 处`,
      nearest: distanceText(lots[0].distanceM),
      lots: lots.map(lot => `${lot.name} · ${distanceText(lot.distanceM)} · ${lot.pricePerHour} 元/时`).join('|'),
    };
  }

  const cards = simCardsFor(data, snapshot, {
    archetype: options.archetype,
    maxCards,
    explicit,
  });

  return {
    patch,
    cards,
    summary: {
      preset: snapshot.preset,
      simSec: snapshot.simSec,
      clock: snapshot.clock,
      speed: snapshot.vehicle.speed,
      soc: snapshot.energy.soc,
      cardsAdded: cards.length,
      alerts: snapshot.alerts.length,
    },
  };
}

function simClimateStrings(snapshot: SimSnapshot): Record<string, string> {
  return {
    driver: `${snapshot.climate.driverSetC}°`,
    passenger: `${snapshot.climate.passengerSetC}°`,
    fan: `${snapshot.climate.fanLevel} 档`,
    mode: snapshot.climate.recirc,
  };
}

function simMediaStrings(snapshot: SimSnapshot): Record<string, unknown> {
  return {
    title: snapshot.media.title,
    artist: snapshot.media.artist,
    volume: snapshot.media.volume,
    position: `${secondsToClock(snapshot.media.positionSec)} / ${secondsToClock(snapshot.media.durationSec)}`,
  };
}

/**
 * 模拟卡片：标题按域固定（能直接当 CARD 行的标题），正文取「块优先之后的实际读数」。
 * 原型自带的 HUD 卡（停车场 / 媒体 / 空调 / 到达）排在最前，模拟卡不会把它挤掉。
 */
export function simCardsFor(
  data: Record<string, unknown>,
  snapshot: SimSnapshot,
  options: {archetype?: string; maxCards?: number; explicit?: SimExplicit} = {},
): SimCard[] {
  const explicit = options.explicit ?? {};
  const kinds = new Set(explicit.kinds ?? []);
  const skipTitles = new Set(explicit.cardTitles ?? []);
  const climateKeys = new Set(explicit.climateKeys ?? []);
  const mediaKeys = new Set(explicit.mediaKeys ?? []);
  const maxCards = options.maxCards == null ? 2 : Math.max(0, options.maxCards);
  const preset = SIM_PRESETS[snapshot.preset as SimPresetName];
  const simClimate = simClimateStrings(snapshot);
  const simMedia = simMediaStrings(snapshot);

  const viewClimate = {...simClimate, ...pick((data.climate ?? {}) as Record<string, unknown>, ['driver', 'passenger', 'fan', 'mode'])};
  const ownMedia = pick((data.media ?? {}) as Record<string, unknown>, ['title', 'artist', 'volume', 'position']);
  const viewMedia = {...simMedia, ...ownMedia};
  // 用户点名了歌，就不能拿模拟曲库里那首歌的时长冒充这一首的进度。
  if (mediaKeys.has('title') && ownMedia.position === undefined) viewMedia.position = '';
  const viewSpeed = kinds.has('speed') ? numOr(existingSpeedOf(data), snapshot.vehicle.speed) : snapshot.vehicle.speed;

  const bodies: Record<string, string | null> = {
    vehicle: `小计 ${snapshot.vehicle.tripKm} km · ${snapshot.vehicle.lights} · 外温 ${snapshot.vehicle.ambientC}°`,
    electric: snapshot.energy.soc == null
      ? null
      : `${Math.round(snapshot.energy.soc)}% · 续航 ${snapshot.energy.rangeKm} km · ${snapshot.energy.consumptionKwh100 ?? '充电中'}`,
    fuel: snapshot.energy.fuelLevelPct == null
      ? null
      : `${Math.round(snapshot.energy.fuelLevelPct)}% · 续航 ${snapshot.energy.rangeKm} km · ${snapshot.energy.fuelL100} L/100km`,
    charging: snapshot.charging
      ? `${snapshot.charging.powerKw} kW · ${snapshot.charging.minutesToFull} 分钟充满 · ${snapshot.charging.pricePerKwh} 元/度`
      : null,
    tire: `${snapshot.vehicle.tireBar.map(bar => bar.toFixed(2)).join(' ')} bar${snapshot.vehicle.tireWarn ? ' · 偏低' : ''}`,
    road: `${snapshot.geo.segment} · 限速 ${snapshot.geo.speedLimit} · 当前 ${viewSpeed}`,
    incidents: snapshot.nav.incidents.length
      ? `前方 ${distanceText(snapshot.nav.incidents[0].distanceM)} ${snapshot.nav.incidents[0].type} ${snapshot.nav.incidents[0].recommendedSpeed}`
      : null,
    media: `${viewMedia.title} · ${shortArtist(String(viewMedia.artist))} · ${viewMedia.position || `音量 ${viewMedia.volume}`}`,
    parking: preset?.search
      ? `${preset.search.lots[0].name} ${distanceText(preset.search.lots[0].distanceM)} · 余 ${preset.search.lots[0].emptyLots} 位 · ${preset.search.lots[0].pricePerHour} 元/时`
      : null,
    climate: `主驾 ${viewClimate.driver} · 副驾 ${viewClimate.passenger} · 风量 ${viewClimate.fan}`,
    arrival: snapshot.nav.remainingKm <= 0.8
      ? `剩余 ${distanceText(snapshot.nav.remainingKm * 1000)} · ${snapshot.nav.eta} 到达`
      : null,
  };

  const archetypeCard = ARCHETYPE_CARD[options.archetype ?? ''] ?? null;
  // 块里明确写过的内容优先占卡：用户特意改了空调 / 媒体，画面就该看得见它。
  const preferred: (keyof typeof CARD_TITLES)[] = [];
  if (climateKeys.size) preferred.push('climate');
  if (mediaKeys.size) preferred.push('media');
  const rest: (keyof typeof CARD_TITLES)[] = (CARD_ORDER[snapshot.preset] ?? []).filter(
    key => key !== archetypeCard && !preferred.includes(key),
  );
  const order: (keyof typeof CARD_TITLES)[] = [...(archetypeCard ? [archetypeCard] : []), ...preferred, ...rest];

  const cards: SimCard[] = [];
  const usedTitles = new Set<string>();
  for (const key of order) {
    if (cards.length >= maxCards) break;
    const title = CARD_TITLES[key];
    const body = bodies[key];
    if (!body || usedTitles.has(title) || skipTitles.has(title)) continue;
    usedTitles.add(title);
    cards.push({title, body, group: 'hud'});
  }
  return cards;
}

function pick(source: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null && value !== '') out[key] = value;
  }
  return out;
}

function existingSpeedOf(data: Record<string, unknown>): number | null {
  const value = Number(data.speed);
  return Number.isFinite(value) ? value : null;
}

function numOr(value: number | null, fallback: number): number {
  return value == null ? fallback : value;
}

/** 把 patch 合进场景数据模型（对象键做一层浅合并，块写过的键已经在 patch 里被排除了）。 */
export function applySimPatch(data: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {...data};
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && out[key] && typeof out[key] === 'object') {
      out[key] = {...(out[key] as Record<string, unknown>), ...(value as Record<string, unknown>)};
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** 就地版本：控制台模型路径的 data 对象已经在消息里，改原对象比换对象稳。 */
export function applySimPatchInPlace(target: Record<string, unknown>, patch: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object') {
      Object.assign(target[key] as Record<string, unknown>, value);
    } else {
      target[key] = value;
    }
  }
}

// ---------------------------------------------------------------- 模拟车控

const CLIMATE_BOOLS = new Set(['powerOn', 'acOn', 'autoOn', 'dualOn', 'defrost', 'steeringWheelHeat']);
const CLIMATE_ENUMS: Record<string, string[]> = {
  fanDirection: ['吹面', '吹脚', '吹窗', '吹面+吹脚'],
  recirc: ['内循环', '外循环'],
};
const CLIMATE_RANGES: Record<string, [number, number, number?]> = {
  driverSetC: [14, 32],
  passengerSetC: [14, 32],
  fanLevel: [0, 7],
  seatHeatDriver: [0, 3],
  seatHeatPassenger: [0, 3],
};
const MEDIA_ENUMS: Record<string, string[]> = {
  playback: ['播放中', '暂停', '停止'],
  source: ['蓝牙', 'USB', '网络电台', '本地', 'DAB'],
};
const MEDIA_BOOLS = new Set(['muted']);
const ADAS_BOOLS = new Set(['acc', 'blindSpot']);
const ADAS_ENUMS: Record<string, string[]> = {
  laneKeep: ['未激活', '车道居中', '辅助'],
  camera: ['关闭', '360°', '前视', '泊车'],
};
const VEHICLE_ENUMS: Record<string, string[]> = {
  lights: ['关', '示廓', '近光', '近光+雾灯', '远光'],
  wiper: ['关', '间歇', '常开'],
  gear: ['P', 'R', 'N', 'D'],
  doorDriver: ['开', '关'],
  doorPassenger: ['开', '关'],
  doorRearLeft: ['开', '关'],
  doorRearRight: ['开', '关'],
};
const VEHICLE_BOOLS = new Set(['driverPresent']);
const ENERGY_ENUMS: Record<string, string[]> = {regen: ['强', '中', '弱', '关']};
const ENERGY_RANGES: Record<string, [number, number]> = {soc: [0, 100], fuelLevelPct: [0, 100]};

function toBool(key: string, value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 0 || value === 1) return Boolean(value);
    throw new Error(`${key} 需要布尔值，收到数字 ${value}`);
  }
  const text = String(value ?? '').trim().toLowerCase();
  if (['true', '1', 'on', '开', '打开', '开开', 'yes', 'y'].includes(text)) return true;
  if (['false', '0', 'off', '关', '关闭', 'no', 'n'].includes(text)) return false;
  throw new Error(`${key} 需要布尔值（开 / 关），收到 “${String(value)}”`);
}

function toNumber(key: string, value: unknown, range?: [number, number]): number {
  // 缺 value / null / 空串 MUST 报错：Number('') 是 0，静默转 0 会写出“音量 0”这种假读数。
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
    throw new Error(`${key} 缺数值，收到 “${String(value ?? '')}”`);
  }
  const parsed = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(parsed)) throw new Error(`${key} 需要数字，收到 “${String(value)}”`);
  if (range && (parsed < range[0] || parsed > range[1])) {
    throw new Error(`${key} 要在 ${range[0]}–${range[1]} 之间，收到 ${parsed}`);
  }
  return parsed;
}

function toEnum(key: string, value: unknown, allowed: string[]): string {
  const text = String(value ?? '').trim();
  if (!allowed.includes(text)) {
    throw new Error(`${key} 只能是 ${allowed.join(' / ')}，收到 “${text}”`);
  }
  return text;
}

/** 控制变了，续航 / 车内温度 / 告警这些派生数跟着重算，别留下互相打架的读数。 */
function recomputeDerived(preset: PresetSpec, snapshot: SimSnapshot): void {
  const factor = rangeFactor(snapshot.geo.segment, snapshot.vehicle.ambientC, snapshot.energy.kind);
  if (snapshot.energy.kind === 'electric') {
    snapshot.energy.rangeKm = Math.round(((snapshot.energy.soc ?? 0) / 100) * FULL_RANGE_KM * factor);
    snapshot.energy.batteryC = round(clamp(snapshot.energy.batteryC ?? 24, 18, 42), 1);
    if (preset.charging) {
      // SOC 被指令改过：功率 / 预计充满时间 / 已充电度数都按新 SOC 重算。
      snapshot.charging = chargingAt(preset, snapshot.energy.soc ?? 0, snapshot.simSec, snapshot.seed);
    }
  } else {
    snapshot.energy.rangeKm = Math.round(
      ((snapshot.energy.fuelLevelPct ?? 0) / 100) * FUEL_TANK_L * (100 / Math.max(3, snapshot.energy.fuelL100 ?? 8)),
    );
  }

  snapshot.climate.cabinC = cabinTemperature(
    preset,
    {
      ...preset.climate,
      ...snapshot.climate,
      driverSetC: snapshot.climate.driverSetC,
      passengerSetC: snapshot.climate.passengerSetC,
      powerOn: snapshot.climate.powerOn,
      fanLevel: snapshot.climate.fanLevel,
    },
    snapshot.simSec,
  );

  if (snapshot.media.muted) snapshot.media.volume = 0;
  snapshot.media.positionSec = Math.min(snapshot.media.positionSec, snapshot.media.durationSec);
  // ACC 关了就不该留跟车档位：不变式在整批指令跑完后统一收，不依赖指令顺序。
  if (!snapshot.adas.acc) snapshot.adas.accGapSteps = null;

  snapshot.alerts = alertsFor(snapshot);
}

/** 模拟「发出一次车控指令」之后的整车状态：返回新快照 + 生效的指令 + 明确的错误。 */
export function simControl(
  presetName: string,
  simSec: number | null | undefined,
  actions: SimAction[],
  seed?: number | null,
): SimControlResult {
  const preset = specFor(presetName);
  const snapshot = simSnapshot(preset.name, simSec ?? null, seed ?? null);
  const applied: string[] = [];
  const errors: string[] = [];

  if (!Array.isArray(actions)) {
    return {snapshot, applied, errors: ['actions 必须是数组，例如 [{"domain":"climate","key":"driverSetC","value":26}]']};
  }

  actions.forEach((action, index) => {
    if (!action || typeof action !== 'object') {
      errors.push(`actions 第 ${index + 1} 条不是对象`);
      return;
    }
    const domain = String(action.domain ?? '').trim().toLowerCase();
    const key = String(action.key ?? '').trim();
    if (!domain || !key) {
      errors.push(`actions 第 ${index + 1} 条缺 domain 或 key`);
      return;
    }
    if (!(SIM_CONTROL_DOMAINS as readonly string[]).includes(domain)) {
      errors.push(`未知模拟控制域 “${domain}”（可用：${SIM_CONTROL_DOMAINS.join(' / ')}）`);
      return;
    }
    try {
      if (domain === 'climate') {
        if (CLIMATE_BOOLS.has(key)) {
          (snapshot.climate as unknown as Record<string, unknown>)[key] = toBool(`climate.${key}`, action.value);
        } else if (CLIMATE_ENUMS[key]) {
          (snapshot.climate as unknown as Record<string, unknown>)[key] = toEnum(`climate.${key}`, action.value, CLIMATE_ENUMS[key]);
        } else if (CLIMATE_RANGES[key]) {
          const range = CLIMATE_RANGES[key];
          const value = toNumber(`climate.${key}`, action.value, [range[0], range[1]]);
          if (key === 'seatHeatDriver') snapshot.climate.seatHeat.driver = Math.round(value);
          else if (key === 'seatHeatPassenger') snapshot.climate.seatHeat.passenger = Math.round(value);
          else if (key === 'fanLevel') snapshot.climate.fanLevel = Math.round(value);
          else (snapshot.climate as unknown as Record<string, unknown>)[key] = value;
        } else {
          throw new Error(
            `climate 没有属性 “${key}”（可用：powerOn / acOn / autoOn / dualOn / defrost / steeringWheelHeat / ` +
              `driverSetC / passengerSetC / fanLevel / fanDirection / recirc / seatHeatDriver / seatHeatPassenger）`,
          );
        }
        applied.push(`climate.${key} = ${String(action.value)}`);
        return;
      }

      if (domain === 'media') {
        if (MEDIA_BOOLS.has(key)) {
          snapshot.media.muted = toBool(`media.${key}`, action.value);
        } else if (MEDIA_ENUMS[key]) {
          if (key === 'playback') snapshot.media.playback = toEnum(`media.${key}`, action.value, MEDIA_ENUMS[key]);
          else snapshot.media.source = toEnum(`media.${key}`, action.value, MEDIA_ENUMS[key]);
        } else if (key === 'volume') {
          snapshot.media.volume = Math.round(toNumber(`media.volume`, action.value, [0, 100]));
        } else if (key === 'positionSec') {
          snapshot.media.positionSec = Math.round(toNumber(`media.positionSec`, action.value, [0, snapshot.media.durationSec]));
        } else if (key === 'title' || key === 'artist' || key === 'album') {
          const text = String(action.value ?? '').trim();
          if (!text) throw new Error(`media.${key} 需要一段文字（曲名 / 艺人）`);
          if ([...text].length > 40) throw new Error(`media.${key} 太长了（最多 40 字）`);
          snapshot.media[key] = text;
        } else {
          throw new Error(`media 没有属性 “${key}”（可用：playback / source / volume / muted / positionSec / title / artist / album）`);
        }
        applied.push(`media.${key} = ${String(action.value)}`);
        return;
      }

      if (domain === 'adas') {
        if (ADAS_BOOLS.has(key)) {
          (snapshot.adas as unknown as Record<string, unknown>)[key] = toBool(`adas.${key}`, action.value);
          if (key === 'acc') snapshot.adas.accGapSteps = snapshot.adas.acc ? (snapshot.adas.accGapSteps ?? 2) : null;
        } else if (ADAS_ENUMS[key]) {
          (snapshot.adas as unknown as Record<string, unknown>)[key] = toEnum(`adas.${key}`, action.value, ADAS_ENUMS[key]);
        } else if (key === 'accGapSteps') {
          snapshot.adas.accGapSteps = Math.round(toNumber('adas.accGapSteps', action.value, [1, 4]));
        } else {
          throw new Error(`adas 没有属性 “${key}”（可用：acc / accGapSteps / laneKeep / blindSpot / camera）`);
        }
        applied.push(`adas.${key} = ${String(action.value)}`);
        return;
      }

      if (domain === 'vehicle') {
        if (VEHICLE_BOOLS.has(key)) {
          (snapshot.vehicle as unknown as Record<string, unknown>)[key] = toBool(`vehicle.${key}`, action.value);
        } else if (key.startsWith('door')) {
          const door = {doorDriver: 'driver', doorPassenger: 'passenger', doorRearLeft: 'rearLeft', doorRearRight: 'rearRight'}[key];
          if (!door) throw new Error(`vehicle 没有属性 “${key}”`);
          snapshot.vehicle.doors[door as keyof SimSnapshot['vehicle']['doors']] = toEnum(`vehicle.${key}`, action.value, VEHICLE_ENUMS[key]);
        } else if (VEHICLE_ENUMS[key]) {
          (snapshot.vehicle as unknown as Record<string, unknown>)[key] = toEnum(`vehicle.${key}`, action.value, VEHICLE_ENUMS[key]);
        } else {
          throw new Error(`vehicle 没有属性 “${key}”（可用：lights / wiper / gear / driverPresent / doorDriver / doorPassenger / doorRearLeft / doorRearRight）`);
        }
        applied.push(`vehicle.${key} = ${String(action.value)}`);
        return;
      }

      if (domain === 'energy') {
        if (ENERGY_ENUMS[key]) {
          snapshot.energy.regen = toEnum(`energy.${key}`, action.value, ENERGY_ENUMS[key]);
        } else if (ENERGY_RANGES[key]) {
          const range = ENERGY_RANGES[key];
          const value = toNumber(`energy.${key}`, action.value, [range[0], range[1]]);
          if (key === 'soc') {
            if (snapshot.energy.kind !== 'electric') throw new Error(`energy.soc 只适用纯电预设，${preset.name} 是 ${snapshot.energy.kind}`);
            snapshot.energy.soc = round(value, 1);
          } else {
            if (snapshot.energy.kind !== 'combustion') throw new Error(`energy.fuelLevelPct 只适用燃油预设，${preset.name} 是 ${snapshot.energy.kind}`);
            snapshot.energy.fuelLevelPct = round(value, 1);
          }
        } else {
          throw new Error(`energy 没有属性 “${key}”（可用：soc / fuelLevelPct / regen）`);
        }
        applied.push(`energy.${key} = ${String(action.value)}`);
        return;
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  });

  recomputeDerived(preset, snapshot);
  for (const item of applied) {
    // 值里可能自带 “ = ”，只按第一处分隔，剩下的原样留给值。
    const cut = item.indexOf(' = ');
    snapshot.controls[item.slice(0, cut)] = cut < 0 ? '' : item.slice(cut + 3);
  }
  return {snapshot, applied, errors};
}

// ---------------------------------------------------------------- 端上热区动作 → 模拟控制

/** 端上热区动作：`hmi-composer.ts` 发出来的 `action.name` 加 `context`。 */
export type HmiHotspotAction = {name: string; context?: Record<string, unknown>};

export type SimActionPlan = {
  /** 由动作推出来的控制指令；值都是绝对值，当前值从快照里取。 */
  controls: SimAction[];
  /** 翻成控制指令时给人看的一句话（成功提示用）。 */
  note: string;
  /** 没有对应控制域时，为什么这次不动。 */
  skipped?: string;
};

const HMI_ACTION_NO_DOMAIN = '这个动作只改端上数据模型，模拟器没有对应控制域';

/**
 * 端上热区动作 → 模拟车控指令（`vehicle-control-simulation` 的白名单）。
 *
 * 动作词表（`toggle_defrost` / `raise_temp` …）与控制域词表（`climate.driverSetC` …）是两套：
 * 这里只做一层翻译，把「翻一下开关」「加一档」换算成绝对值，**不改任何一个词表**。
 * 换算口径与端上 `demo/src/App.tsx` 的 `applyHmiAction` 一致（温度 16–30、风量按 4 档循环、音量每步 10）。
 */
export function simActionToControls(action: HmiHotspotAction, snapshot: SimSnapshot): SimActionPlan {
  const name = String(action?.name ?? '').trim();
  const context =
    action?.context && typeof action.context === 'object' && !Array.isArray(action.context)
      ? (action.context as Record<string, unknown>)
      : {};
  const int = (value: unknown, fallback: number): number => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.trunc(number) : fallback;
  };
  const climate = snapshot.climate;
  const media = snapshot.media;
  switch (name) {
    case 'toggle_defrost':
      return {controls: [{domain: 'climate', key: 'defrost', value: !climate.defrost}], note: '除霜 ' + (climate.defrost ? '关' : '开')};
    case 'toggle_heater':
      return {
        controls: [{domain: 'climate', key: 'steeringWheelHeat', value: !climate.steeringWheelHeat}],
        note: '方向盘加热 ' + (climate.steeringWheelHeat ? '关' : '开'),
      };
    case 'toggle_seat_heat': {
      const passenger = context.side === 'passenger';
      const current = passenger ? climate.seatHeat.passenger : climate.seatHeat.driver;
      const next = current > 0 ? 0 : 1;
      return {
        controls: [{domain: 'climate', key: passenger ? 'seatHeatPassenger' : 'seatHeatDriver', value: next}],
        note: (passenger ? '副驾' : '主驾') + '座椅加热 ' + next + ' 档',
      };
    }
    case 'cycle_fan_level': {
      const max = Math.max(1, int(context.max, 4));
      const next = (Math.max(0, Math.round(climate.fanLevel)) % max) + 1;
      return {controls: [{domain: 'climate', key: 'fanLevel', value: Math.min(7, next)}], note: '风量 ' + next + ' 档'};
    }
    case 'raise_temp': {
      const passenger = context.side === 'passenger';
      const current = passenger ? climate.passengerSetC : climate.driverSetC;
      const next = Math.min(30, Math.max(16, Math.round(current) + int(context.delta, 1)));
      return {
        controls: [{domain: 'climate', key: passenger ? 'passengerSetC' : 'driverSetC', value: next}],
        note: (passenger ? '副驾' : '主驾') + '温度 ' + next + '°',
      };
    }
    case 'cycle_volume': {
      const max = Math.max(10, int(context.max, 100));
      const next = media.volume + 10 > max ? 10 : media.volume + 10;
      return {controls: [{domain: 'media', key: 'volume', value: Math.min(100, next)}], note: '音量 ' + next};
    }
    case 'toggle_play': {
      const playing = media.playback === '播放中';
      return {
        controls: [{domain: 'media', key: 'playback', value: playing ? '暂停' : '播放中'}],
        note: playing ? '暂停' : '继续播放',
      };
    }
    case 'next_track':
    case 'prev_track':
      return {controls: [], note: '', skipped: '播放器只有一首（' + media.title + '），换曲没有对应控制域'};
    case 'toggle_route_pause':
    case 'recenter_map':
    case 'zoom_in':
    case 'zoom_out':
    case 'select_card':
    case 'select_poi':
    case 'next_instruction':
    case 'open_media':
    case 'open_phone':
    case 'exit_navigation':
    case 'select_game':
    case 'toggle_game_pause':
    case 'exit_game':
    case 'extend_rest':
    case 'exit_rest':
    case 'focus_route':
      return {controls: [], note: '', skipped: HMI_ACTION_NO_DOMAIN};
    default:
      return {controls: [], note: '', skipped: HMI_ACTION_NO_DOMAIN + '（' + (name || '未命名动作') + '）'};
  }
}

// ---------------------------------------------------------------- 文本摘要

export function simSnapshotText(snapshot: SimSnapshot): string {
  const lines: string[] = [];
  lines.push(`${snapshot.preset} · ${snapshot.label} · ${snapshot.clock} · 已跑 ${snapshot.simSec} 秒 · seed ${snapshot.seed}`);
  lines.push(
    `车速 ${snapshot.vehicle.speed} km/h · ${snapshot.vehicle.gear} 档 · ${snapshot.geo.segment} · 限速 ${snapshot.geo.speedLimit} · ${snapshot.geo.city} ${snapshot.geo.road}`,
  );
  if (snapshot.energy.kind === 'electric') {
    lines.push(
      `电量 ${snapshot.energy.soc}% · 续航 ${snapshot.energy.rangeKm} km · ${snapshot.energy.consumptionKwh100 ?? '—'} kWh/100km · 回收 ${snapshot.energy.regen}`,
    );
  } else {
    lines.push(`油量 ${snapshot.energy.fuelLevelPct}% · 续航 ${snapshot.energy.rangeKm} km · ${snapshot.energy.fuelL100} L/100km · 水温 ${snapshot.energy.coolantC}°C · ${snapshot.energy.rpm} rpm`);
  }
  lines.push(
    `座舱 ${snapshot.climate.driverSetC}°/${snapshot.climate.passengerSetC}° · 车内 ${snapshot.climate.cabinC}°C · 风量 ${snapshot.climate.fanLevel} 档 · ${snapshot.climate.recirc}${snapshot.climate.defrost ? ' · 除霜开' : ''}${snapshot.climate.steeringWheelHeat ? ' · 方向盘加热' : ''}`,
  );
  lines.push(
    `媒体 ${snapshot.media.title} · ${snapshot.media.artist} · ${secondsToClock(snapshot.media.positionSec)}/${secondsToClock(snapshot.media.durationSec)} · 音量 ${snapshot.media.volume}`,
  );
  lines.push(
    `导航 ${snapshot.nav.maneuver} ${distanceText(snapshot.nav.maneuverDistanceM)}后 → ${snapshot.nav.nextRoad} · 剩余 ${snapshot.nav.remainingKm} 公里 ${snapshot.nav.remainingMin} 分 · ${snapshot.nav.eta} 到`,
  );
  lines.push(
    `胎压 ${snapshot.vehicle.tireBar.map(bar => bar.toFixed(2)).join('/')} bar · 灯光 ${snapshot.vehicle.lights} · 雨刮 ${snapshot.vehicle.wiper} · 外温 ${snapshot.vehicle.ambientC}°C`,
  );
  if (snapshot.charging) {
    lines.push(
      `充电 ${snapshot.charging.station} · ${snapshot.charging.powerKw} kW · ${snapshot.charging.voltageV} V ${snapshot.charging.currentA} A · ${snapshot.charging.minutesToFull} 分钟充满 · ${snapshot.charging.billKwh} 度 ${snapshot.charging.billYuan} 元`,
    );
  }
  if (snapshot.nav.incidents.length) {
    lines.push(`事件 ${snapshot.nav.incidents.map(item => `${distanceText(item.distanceM)} ${item.type}`).join(' · ')}`);
  }
  for (const alert of snapshot.alerts) lines.push(`提醒 ${alert}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------- CLI

function usage(): string {
  return [
    '车辆状态模拟器（docs/hmi-features-and-sim.md 第 3 节）',
    '',
    '  node demo/server/hmi-sim.ts --list [--json]',
    '  node demo/server/hmi-sim.ts --preset jam [--at 2520] [--seed 7] [--json|--pretty|--text]',
    `  node demo/server/hmi-sim.ts --preset city-cruise --at 300 --control '[{"domain":"climate","key":"driverSetC","value":26}]'`,
    `  node demo/server/hmi-sim.ts --preset city-cruise --at 300 --action '{"name":"toggle_defrost"}'`,
    '',
    '  --action 收端上热区动作（toggle_defrost / raise_temp / cycle_volume …），按当前快照换算成控制指令；',
    '  换算不到控制域的动作不算失败，返回里 action.skipped 说明原因。',
    '',
    `预设：${SIM_PRESET_NAMES.join(' / ')}`,
    `控制域：${SIM_CONTROL_DOMAINS.join(' / ')}`,
  ].join('\n');
}

function main(): void {
  const argv = process.argv.slice(2);
  const readFlag = (name: string): string | undefined => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const fail = (message: string): never => {
    process.stderr.write(`hmi-sim: ${message}\n`);
    process.exit(1);
  };

  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(usage() + '\n');
    return;
  }

  if (argv.includes('--list')) {
    const presets = simPresetList();
    if (argv.includes('--json')) {
      process.stdout.write(JSON.stringify({ok: true, presets, controlDomains: SIM_CONTROL_DOMAINS}) + '\n');
      return;
    }
    process.stdout.write(
      presets
        .map(item => `${item.name.padEnd(15)} ${item.label.padEnd(14)} ${item.kind.padEnd(10)} ${item.note}`)
        .join('\n') + '\n',
    );
    return;
  }

  const presetRaw = readFlag('preset');
  if (!presetRaw) fail(`缺 --preset。\n${usage()}`);
  const presetName = resolveSimPreset(presetRaw);
  if (!presetName) fail(`没有模拟预设 “${presetRaw}”：可用 ${SIM_PRESET_NAMES.join(' / ')}（也接受中文名，见 --list）`);

  const atRaw = readFlag('at');
  if (atRaw !== undefined && !/^-?\d+$/.test(String(atRaw).trim())) {
    fail(`--at 要的是秒数（整数），收到 “${atRaw}”`);
  }
  const seedRaw = readFlag('seed');
  if (seedRaw !== undefined && !/^-?\d+$/.test(String(seedRaw).trim())) {
    fail(`--seed 要的是整数，收到 “${seedRaw}”`);
  }
  const simSec = atRaw === undefined ? null : Math.round(Number(atRaw));
  const seed = seedRaw === undefined ? null : Math.trunc(Number(seedRaw));

  const controlRaw = readFlag('control');
  const actionRaw = readFlag('action');
  let result: SimSnapshot;
  let controlApplied: string[] | null = null;
  let actionPlan: SimActionPlan | null = null;
  const controlErrors: string[] = [];

  /** --control 的 JSON 数组：解析失败直接给出例子（和以前一样 exit 1）。 */
  const parseControls = (): SimAction[] => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(controlRaw as string);
    } catch (error) {
      fail(`--control 的 JSON 读不了：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!Array.isArray(parsed)) fail('--control 要的是数组，例如 [{"domain":"climate","key":"driverSetC","value":26}]');
    return parsed as SimAction[];
  };

  /** 同一个 domain.key 只留最后一次的值：控制台累加车控时不会把老值又下发一遍（applied 也就干净）。 */
  const dedupe = (list: SimAction[]): SimAction[] => {
    const map = new Map<string, SimAction>();
    for (const item of list) map.set(`${String(item.domain).toLowerCase()}.${String(item.key)}`, item);
    return Array.from(map.values());
  };

  // --control 与 --action 可以同时给：控制台会把「已经下发的车控」带回来，再叠这一个热区动作。
  const existing: SimAction[] = controlRaw !== undefined ? parseControls() : [];
  if (actionRaw !== undefined) {
    let hotspot: unknown;
    try {
      hotspot = JSON.parse(actionRaw);
    } catch (error) {
      fail(`--action 的 JSON 读不了：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!hotspot || typeof hotspot !== 'object' || Array.isArray(hotspot)) {
      fail('--action 要的是对象，例如 {"name":"toggle_defrost"}');
    }
    // 动作要按「画面当前的样子」换算：先套已有车控，再翻这个动作。
    const base = existing.length ? simControl(presetName, simSec, existing, seed) : null;
    const baseSnapshot = base ? base.snapshot : simSnapshot(presetName, simSec, seed);
    actionPlan = simActionToControls(hotspot as HmiHotspotAction, baseSnapshot);
    const all = dedupe([...existing, ...actionPlan.controls]);
    if (!all.length) {
      // 换算不到控制域不是失败：照常给快照，把原因带回去（端上很多热区本来就只改本地数据模型）。
      result = baseSnapshot;
    } else {
      const controlled = simControl(presetName, simSec, all, seed);
      controlApplied = controlled.applied;
      controlErrors.push(...controlled.errors);
      result = controlled.snapshot;
      if (controlErrors.length) {
        process.stderr.write('hmi-sim: 动作换算出的控制指令没有全部生效\n' + controlErrors.map(item => `  - ${item}`).join('\n') + '\n');
        process.exit(1);
      }
    }
  } else if (existing.length) {
    const controlled = simControl(presetName, simSec, existing, seed);
    controlApplied = controlled.applied;
    controlErrors.push(...controlled.errors);
    result = controlled.snapshot;
    if (controlErrors.length) {
      process.stderr.write('hmi-sim: 控制指令没有全部生效\n' + controlErrors.map(item => `  - ${item}`).join('\n') + '\n');
      process.exit(1);
    }
  } else {
    result = simSnapshot(presetName, simSec, seed);
  }

  if (argv.includes('--text')) {
    process.stdout.write(simSnapshotText(result) + '\n');
    return;
  }
  const indent = argv.includes('--pretty') ? 2 : 0;
  process.stdout.write(JSON.stringify({
    ok: true,
    snapshot: result,
    ...(controlApplied ? {applied: controlApplied, errors: controlErrors} : {}),
    ...(actionPlan ? {action: actionPlan} : {}),
  }, null, indent) + '\n');
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').includes('hmi-sim')) {
  main();
}
