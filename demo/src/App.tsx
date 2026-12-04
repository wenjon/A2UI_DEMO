import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {A2uiSurface, type ReactCatalogComponent} from '@a2ui/react/v0_9';
import {
  MessageProcessor,
  type ActionPayload,
  type SurfaceModel,
} from '@a2ui/web_core/v0_9';
import {hmiCatalog, HMI_CATALOG_ID} from './hmi/hmi-catalog';
import {HMI_FIT} from './hmi/asset-registry';
import {assetSrc, localMode} from './local/asset-base';
import resolverData from '../shared/hmi-resolver.json';
import taskcardData from '../../inventory/taskcard-v3.0.json';

type ExampleMeta = {file: string; name: string; description: string};
type GenerateMode = 'hmi';
type Attempt = {attempt: number; ms: number; ok: boolean; errors: string[]};
type ResolverMeta = {
  tier: string;
  screen: string | null;
  genre: string;
  confidence: number;
  degraded: boolean;
  evidence: string[];
  reasons: string[];
  components: number;
  inferred_name?: string;
  context?: {
    windowSize: number;
    followup?: {kind: string; picked: string; fromScreen: string | null};
  };
};

type GenerateResult = {
  ok: boolean;
  mode: GenerateMode;
  /** 生成方式：resolver（参考库检索）或留空（模型写块）。 */
  provider?: string;
  /** 生成请求的会话号（多轮上下文按它维护最近 5 轮）。 */
  sessionId?: string;
  resolver?: ResolverMeta;
  surfaceId: string;
  model: string;
  request: string;
  messages: unknown[];
  components: Record<string, unknown>[];
  data?: Record<string, unknown>;
  script: string;
  raw: string;
  attempts: Attempt[];
  warnings: string[];
  errors: string[];
  totalMs: number;
  usage?: Record<string, number>;
};
type ApiPayload = Partial<GenerateResult> & {error?: string; hint?: string};
type Health = {ok: boolean; model: string; baseUrl?: string; models?: string[]};

/** 多轮会话号：同一标签页复用，隐私模式禁用 storage 时退回不传（服务端会新建）。 */
const SESSION_KEY = 'a2ui-session';
function sessionId(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}
function rememberSession(id: string) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, id);
  } catch {
    /* 隐私模式禁用 storage 就不记，服务端每次新建会话也能用 */
  }
}

const QUICK_PROMPTS_HMI = [
  {
    label: '正常巡航',
    text: '车机导航中，时速 63，268 米后进入世纪大道西辅路，剩余 20 公里 36 分钟',
  },
  {
    label: '显示兴趣点',
    text: '车机地图上加一个停车场标记和一个商场标记，时速 45，1.2 公里后右转中山北路',
  },
  {
    label: '车控可点击',
    text: '车机界面，把音量、座椅加热和除霜图标做成可点击的控件，时速 52',
  },
  {
    label: '2D 平面地图',
    text: '2D 平面地图的车机界面，时速 42，800 米后左转人民路',
  },
  {
    label: '自定义文字',
    text: '车机界面，在地图上方写一行“前方施工，请减速”，时速 30',
  },
];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Cheap check on the outgoing messages: does this surface use the HMI catalog? */
function usesHmiComponents(messages: unknown): boolean {
  try {
    return JSON.stringify(messages ?? '').includes('"Hmi');
  } catch {
    return false;
  }
}

function usesFlatMap(messages: unknown): boolean {
  try {
    return JSON.stringify(messages ?? '').includes('"variant":"2d"');
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ 子界面预取 */

/** 服务端 `root.childScenes` 的一条（见 demo/server/hmi-children.ts）。 */
type ChildSceneMeta = {
  key: string;
  label: string;
  actions: string[];
  hotspots: string[];
  prompt: string;
  script: string;
};

type ChildScene = ChildSceneMeta & {surfaceId: string};

/** 一张已经建好的屏：它是谁的子界面、深度多少（1 = 主界面的直接子界面，2 = 子界面里的卡片详情）。 */
type SceneNode = {surfaceId: string; key: string; label: string; parent: string | null; depth: number};

/** 预取进度：计划总数、已建好、失败（失败会显示在角标上并可点重试）。 */
type PrefetchStats = {total: number; done: number; failed: number};

/** 从 surface 的 root 上读子界面清单（只读 key/label/prompt… 这类元数据，id 由调用方派生）。 */
function childSceneMetas(
  surface: SurfaceModel<ReactCatalogComponent> | undefined,
): ChildSceneMeta[] {
  if (!surface) return [];
  const raw = surface.componentsModel.get('root')?.properties?.childScenes;
  if (!Array.isArray(raw)) return [];
  return (raw as ChildSceneMeta[]).filter(
    item => item && typeof item.key === 'string' && typeof item.prompt === 'string',
  );
}

/** 子界面清单里的一条 → 一个带 id 的子界面；id 一律是「父屏 id + # + key」。 */
function withSurfaceId(parentId: string, meta: ChildSceneMeta): ChildScene {
  return {...meta, surfaceId: `${parentId}#${meta.key}`};
}

/** 父 surfaceId 由子界面 id 掉最后一段得到（`a#b#c` 的父是 `a#b`，`a#b` 的父是 `a`）。 */
function parentOf(surfaceId: string): string | null {
  const cut = surfaceId.lastIndexOf('#');
  return cut > 0 ? surfaceId.slice(0, cut) : null;
}

/** 一个热区事件配不配得上某条子界面：先按触发热区 id，再按动作名。 */
function matchScene(
  list: ChildScene[],
  hotspotId: string | undefined,
  actionName: string,
): ChildScene | undefined {
  const byHotspot = hotspotId ? list.find(item => item.hotspots.includes(hotspotId)) : undefined;
  return byHotspot ?? list.find(item => item.actions.includes(actionName));
}

/**
 * 子界面消息里的 surfaceId 换成子界面自己的 id。
 * 控制台的 `GET /api/hmi/scene` 不会传 `--surface`（那是只读目录里的后台代码），
 * 返回的 3 条消息沿用默认 `hmi`，不改写就会把主界面顶掉。
 */
function renameSurfaceId(payload: unknown, surfaceId: string): unknown {
  const rename = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(rename);
    if (!value || typeof value !== 'object') return value;
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = key === 'surfaceId' ? surfaceId : rename(item);
    }
    return out;
  };
  return rename(payload);
}

/* ------------------------------------------------------------------ 动作状态机 */

/** next_instruction 轮换的三条内置指引。 */
const NAV_STEPS = [
  {distance: '268 米后', label: '进入', road: '世纪大道西辅路'},
  {distance: '1.2 公里后', label: '右转', road: '中山北路'},
  {distance: '450 米后', label: '左转', road: '人民路'},
];

/** 数据模型里“22°”“2 档”这类字符串也能读出数字。 */
function intOf(value: unknown, fallback: number): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const digits = String(value ?? '').replace(/[^\d.-]/g, '');
  const parsed = digits ? Number.parseFloat(digits) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 热区自己 bind 的是哪条路径，写回就用那条，端上的高亮才会跟着变。 */
function boundPathOf(
  surface: SurfaceModel<ReactCatalogComponent>,
  componentId: string | undefined,
): string | undefined {
  if (!componentId) return undefined;
  const bind = surface.componentsModel.get(componentId)?.properties?.bind as
    | {path?: unknown}
    | undefined;
  return typeof bind?.path === 'string' && bind.path ? bind.path : undefined;
}

/**
 * 服务端（demo/server/hmi-composer.ts 等）发出来的动作名都在这里落到数据模型上：
 * 写 DataModel 就够了，绑定了这条路径的组件（bind / text / distance）会自动重渲染。
 */
export function applyHmiAction(
  processor: MessageProcessor<ReactCatalogComponent> | null,
  action: ActionPayload,
): void {
  const surface = processor?.getSurface(action.surfaceId);
  if (!surface) {
    console.log('[a2ui action]', action.name, '没有对应 surface');
    return;
  }
  const model = surface.dataModel;
  const context = action.context ?? {};
  const write = (path: string, value: unknown) => {
    model.set(path, value);
    console.log('[a2ui action]', action.name, path, value);
  };
  const statePath = (fallback: string) =>
    boundPathOf(surface, action.sourceComponentId) ?? fallback;

  switch (action.name) {
    case 'toggle_defrost':
    case 'toggle_heater': {
      const path = statePath(`/state/${action.name.slice('toggle_'.length)}`);
      write(path, !model.get(path));
      break;
    }
    case 'toggle_seat_heat': {
      const path = statePath(`/state/${context.side === 'passenger' ? 'seatPassenger' : 'seatDriver'}`);
      write(path, !model.get(path));
      break;
    }
    case 'cycle_fan_level': {
      const max = Math.max(1, intOf(context.max, 4));
      const next = (intOf(model.get('/climate/fan'), 0) % max) + 1;
      write('/climate/fan', `${next} 档`);
      break;
    }
    case 'raise_temp': {
      const path = `/climate/${context.side === 'passenger' ? 'passenger' : 'driver'}`;
      const next = clamp(intOf(model.get(path), 22) + intOf(context.delta, 1), 16, 30);
      write(path, `${next}°`);
      break;
    }
    case 'cycle_volume': {
      const max = Math.max(10, intOf(context.max, 100));
      const current = intOf(model.get('/media/volume'), 0);
      const next = current + 10 > max ? 10 : current + 10;
      write('/media/volume', next);
      write('/state/volume', next);
      break;
    }
    case 'toggle_route_pause': {
      const field = typeof context.field === 'string' && context.field ? context.field : '/route/action';
      const on = typeof context.on === 'string' ? context.on : '继续';
      const off = typeof context.off === 'string' ? context.off : '暂停';
      const pausePath = statePath('/state/routePause');
      const paused = Boolean(model.get(pausePath));
      write(pausePath, !paused);
      write(field, paused ? off : on);
      break;
    }
    case 'recenter_map': {
      write(statePath('/state/recenter_map'), true);
      break;
    }
    case 'zoom_in':
    case 'zoom_out': {
      const delta = intOf(context.delta, action.name === 'zoom_in' ? 1 : -1);
      const next = clamp(intOf(model.get('/map/zoom'), 12) + delta, 1, 20);
      write('/map/zoom', next);
      break;
    }
    case 'select_card':
    case 'select_poi': {
      const picked = context.card ?? context.id ?? action.sourceComponentId;
      write('/state/lastSelected', picked);
      break;
    }
    case 'next_instruction': {
      const step = (intOf(model.get('/state/step'), -1) + 1) % NAV_STEPS.length;
      const instruction = NAV_STEPS[step];
      write('/state/step', step);
      write('/nav/distance', instruction.distance);
      write('/nav/label', instruction.label);
      write('/nav/road', instruction.road);
      break;
    }
    case 'open_media':
    case 'open_phone':
    case 'exit_navigation': {
      write(statePath(`/state/${action.name}`), true);
      break;
    }
    default: {
      // 其它 toggle_*（比如以后新加的开关）一律翻转 /state/<名字>
      if (action.name.startsWith('toggle_')) {
        const path = statePath(`/state/${action.name.slice('toggle_'.length)}`);
        write(path, !model.get(path));
      } else {
        console.log('[a2ui action]', action.name, '没有内置状态机，只记录 action 本体');
      }
    }
  }
}

export function App() {
  const [examples, setExamples] = useState<ExampleMeta[]>([]);
  const [selected, setSelected] = useState<string>('');
  const [actions, setActions] = useState<string[]>([]);
  const [raw, setRaw] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(QUICK_PROMPTS_HMI[0].text);
  // 通用界面（Basic Catalog）已下线：这个页面只做车机 HMI，mode 不再是一个可选状态。
  const mode: GenerateMode = 'hmi';
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState<GenerateResult | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [hmiScreen, setHmiScreen] = useState(false);
  const [flatMap, setFlatMap] = useState(false);
  const [wideOverride, setWideOverride] = useState<boolean | null>(null);
  const [showReference, setShowReference] = useState(false);

  const wide = HMI_FIT || (wideOverride ?? hmiScreen);

  /** 主界面 + 它的一级子界面；action 回调只建一次，读 ref 才拿到最新的那份。 */
  const navRef = useRef<{main: string | null; children: ChildScene[]}>({main: null, children: []});
  /** 每张已建好的屏自己的清单（按它自己的 surfaceId 存）；点按钮时先查当前这一层。 */
  const screensRef = useRef<Map<string, ChildScene[]>>(new Map());
  /** 已建好的屏：id → key / 父屏 / 深度，返回与角标文案要用。 */
  const nodesRef = useRef<Map<string, SceneNode>>(new Map());
  /** 已经建好 surface 的屏；没建好就点了，等它那一条预取完成再切。 */
  const readyRef = useRef<Set<string>>(new Set());
  const pendingRef = useRef<Map<string, Promise<unknown>>>(new Map());
  /** 上次没取回来的那几张（角标点「重试」时按这个表再取一遍）。 */
  const failuresRef = useRef<Map<string, ChildScene>>(new Map());
  /** 已经开过工的那场戏的签名 + 代号；新场戏才换号，旧的在飞请求按代号丢弃。 */
  const prefetchRef = useRef<{signature: string; token: number}>({signature: '', token: 0});
  /** 正在显示的那一屏与返回历史（`goBack` 逐级回、不是直接跳主界面）。 */
  const activeRef = useRef<string | null>(null);
  const historyRef = useRef<string[]>([]);
  /** 下面这几个定义在 processor 之后（要用 processor / 控制台地址），先留话机给 action 回调用。 */
  const startPrefetchRef = useRef<(surfaceId: string) => void>(() => {});
  const showRef = useRef<(surfaceId: string) => void>(() => {});
  const goBackRef = useRef<() => void>(() => {});
  const ensureSceneRef = useRef<(parentId: string, meta: ChildSceneMeta) => Promise<string | null>>(
    async () => null,
  );
  const [mainId, setMainId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeDepth, setActiveDepth] = useState(0);
  const [prefetchStats, setPrefetchStats] = useState<PrefetchStats>({total: 0, done: 0, failed: 0});

  const processor = useMemo(
    () => {
      const instance = new MessageProcessor<ReactCatalogComponent>(
        [hmiCatalog],
        action => {
          setActions(prev => [JSON.stringify(action, null, 2), ...prev].slice(0, 8));
          // 车机全屏模式没有诊断面板，打到控制台方便 DevTools / adb logcat 观察
          console.log('[a2ui action]', action.name, action.sourceComponentId ?? '');
          // 先看这个按钮是不是「会打开另一个界面」：是就直接把已经预生成的画面切过去，
          // 不再等生成（子界面是主界面出来后由 startPrefetch 在后台逐张取回来的）。
          // 先查**当前这一屏**自己的清单（子界面里的卡片详情就在这一层），再退回主界面的一级清单（同级切换）。
          const nav = navRef.current;
          const active = activeRef.current;
          const own = active ? screensRef.current.get(active) ?? [] : [];
          const child =
            matchScene(own, action.sourceComponentId, action.name) ??
            matchScene(nav.children, action.sourceComponentId, action.name);
          if (child) {
            const go = () => {
              // 等预取等到的是「失败」或「已经换场次、这张屏被删掉了」：不切，留在当前画面。
              if (!processor.model.surfacesMap.has(child.surfaceId)) {
                console.warn('[a2ui action]', action.name, '→ 子界面', child.key, '没建成，留在当前界面');
                return;
              }
              showRef.current(child.surfaceId);
              console.log('[a2ui action]', action.name, '→ 切到预生成的子界面', child.key, child.surfaceId);
            };
            if (readyRef.current.has(child.surfaceId)) {
              go();
              return;
            }
            // 还没预取完就点了：等这一条预取完成再切（而不是什么都不发生）。
            const pending = pendingRef.current.get(child.surfaceId);
            if (pending) {
              console.log('[a2ui action]', action.name, '→ 子界面还在后台生成，等它就绪再切', child.key);
              void pending.then(go);
              return;
            }
            // 上次失败了 / 这条没排进预取队列：现场补取一次，等它。
            console.warn('[a2ui action]', action.name, '→ 子界面', child.key, '没预取任务，现场补取');
            const parentId = parentOf(child.surfaceId) ?? nav.main;
            void ensureSceneRef.current(parentId ?? child.surfaceId, child).then(id => {
              if (id) {
                showRef.current(id);
                console.log('[a2ui action]', action.name, '→ 补取成功，切到子界面', child.key, id);
              }
            });
            return;
          }
          if (action.name === 'navigate_back') {
            goBackRef.current();
            return;
          }
          // 必须用派发这条 action 的 instance：StrictMode 下 useMemo 工厂会跑两遍、建出两个 processor，
          // 闭包里这个才是真正 ingest 推送的那个；换成可变 ref 会拿到另一个空实例，状态机就地失效。
          applyHmiAction(instance, action);
        },
      );
      return instance;
    },
    [],
  );

  /** ?local=1：App 内解析（不连控制台/SSE），LLM 走原生桥。 */
  const isLocal = useMemo(() => localMode(), []);
  const localEngineRef = useRef<{
    say(text: string): Promise<unknown>;
    show(text: string): Promise<unknown>;
    resolveChild(prompt: string): Promise<unknown[]>;
    reset(): void;
  } | null>(null);

  /** ?live=1 订阅控制台的 SSE；?console= 换地址（默认 127.0.0.1:8787）。 */
  const liveConfig = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const base = (params.get('console') ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
    return {enabled: params.get('live') === '1', base, url: `${base}/stream`};
  }, []);
  const [liveStatus, setLiveStatus] = useState<'connecting' | 'open' | 'closed'>('connecting');
  const [liveError, setLiveError] = useState<string | null>(null);
  /**
   * 车机端（`?fit=1` 的 kiosk）只渲染 HMI catalog。如果老调用方还推非 HMI catalog 的场景
   * （通用界面那套已经下线，但外部可能还在发），记下这个 surface 并整场忽略，
   * 免得别的组件顶掉车机画面。
   */
  const [ignoredScene, setIgnoredScene] = useState<{surfaceId: string; catalogId: string} | null>(null);
  const ignoredRef = useRef(new Set<string>());

  /**
   * 认一个新推来的 surface 当主界面：上一代子界面先清掉，清空预取计数与返回历史，
   * 让 startPrefetch 重新按这份主界面的子界面清单去后台预取。
   */
  const adoptMain = useCallback(
    (surfaceId: string | undefined) => {
      if (!surfaceId) return;
      for (const id of Array.from(processor.model.surfacesMap.keys())) {
        if (id.includes('#') && id !== surfaceId) processor.model.deleteSurface(id);
      }
      navRef.current = {main: surfaceId, children: []};
      screensRef.current = new Map();
      nodesRef.current = new Map();
      readyRef.current = new Set();
      pendingRef.current = new Map();
      failuresRef.current = new Map();
      historyRef.current = [];
      activeRef.current = surfaceId;
      // 换主界面 = 换场次：旧签名作废，在飞的预取按代号丢弃。
      prefetchRef.current = {signature: '', token: prefetchRef.current.token + 1};
      setMainId(surfaceId);
      setActiveId(surfaceId);
      setActiveDepth(0);
      setPrefetchStats({total: 0, done: 0, failed: 0});
    },
    [processor],
  );

  /** 把控制台推来的一条 v0.9 消息直接喂给现有 MessageProcessor。 */
  const ingest = useCallback(
    (payload: unknown) => {
      const list = Array.isArray(payload)
        ? payload
        : payload && typeof payload === 'object' && Array.isArray((payload as {messages?: unknown[]}).messages)
          ? (payload as {messages: unknown[]}).messages
          : [payload];
      const surfaceOf = (item: unknown) =>
        (item as {createSurface?: {surfaceId?: unknown}} | null)?.createSurface?.surfaceId ??
        (item as {updateComponents?: {surfaceId?: unknown}} | null)?.updateComponents?.surfaceId ??
        (item as {updateDataModel?: {surfaceId?: unknown}} | null)?.updateDataModel?.surfaceId;
      // 车机端只吃 HMI catalog：createSurface 的 catalogId 不是它，就把这整个 surface 的
      // 后续消息一起丢掉（三条消息分开推，所以按 surfaceId 记住）。桌面预览不受影响。
      if (HMI_FIT) {
        for (const item of list) {
          const created = (item as {createSurface?: {surfaceId?: unknown; catalogId?: unknown}} | null)?.createSurface;
          const sid = typeof created?.surfaceId === 'string' ? created.surfaceId : null;
          if (!sid) continue;
          const catalog = typeof created?.catalogId === 'string' ? created.catalogId : '';
          if (catalog && catalog !== HMI_CATALOG_ID) {
            ignoredRef.current.add(sid);
            setIgnoredScene({surfaceId: sid, catalogId: catalog});
            console.warn('[a2ui live] 非车机场景（' + catalog + '），整场忽略：', sid);
          } else if (catalog === HMI_CATALOG_ID) {
            ignoredRef.current.delete(sid);
            setIgnoredScene(null);
          }
        }
      }
      const usable = list.filter(item => {
        const sid = surfaceOf(item);
        return !(typeof sid === 'string' && ignoredRef.current.has(sid));
      });
      if (usable.length === 0) {
        setSurfaces(Array.from(processor.model.surfacesMap.values()));
        return;
      }
      for (const item of usable) {
        const created = (item as {createSurface?: {surfaceId?: unknown}} | null)?.createSurface;
        const sid = typeof created?.surfaceId === 'string' ? created.surfaceId : null;
        if (sid && processor.model.surfacesMap.has(sid)) {
          // 控制台重发同一个 surface：先删再建，免得 createSurface 报重复
          processor.model.deleteSurface(sid);
        }
      }
      try {
        processor.processMessages(usable as Parameters<typeof processor.processMessages>[0]);
        console.log('[a2ui live] 已应用', usable.length, '条消息');
        setHmiScreen(usesHmiComponents(usable));
        setFlatMap(usesFlatMap(usable));
        setLiveError(null);
        // 控制台把一场戏拆成 createSurface / updateComponents / updateDataModel 三条推，
        // 所以「哪条消息在动哪个 surface」都要看：新 surface 才换主界面，同 surface 的后续消息只推版本号，
        // 让预取 effect 等 root 上的 childScenes 到齐了再开工。
        const touched = usable
          .map(surfaceOf)
          .find(id => typeof id === 'string' && id);
        if (typeof touched === 'string') {
          if (touched !== navRef.current.main) adoptMain(touched);
          // 每条消息都试一次：createSurface 时 root 还没到（清单为空），等 updateComponents 那条到了才真的开工。
          startPrefetchRef.current(touched);
        }
      } catch (e) {
        console.error('[a2ui live] 消息处理失败', e);
        setLiveError(messageOf(e));
      }
      setSurfaces(Array.from(processor.model.surfacesMap.values()));
    },
    [adoptMain, processor],
  );

  // Android WebView 本地模式：把解析器装进本页，语音/文字结果直接 ingest，不再走 SSE。
  useEffect(() => {
    if (!isLocal) return;
    let cancelled = false;
    (async () => {
      const {installLocalEngine} = await import('./local/engine.ts');
      type BridgeResult = {content: string; usage?: Record<string, number>; ms: number};
      const pending = new Map<string, {resolve: (value: BridgeResult) => void; reject: (error: Error) => void}>();
      (window as any).__a2uiLlmDone = (id: string, payload: string) => {
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        let parsed: {ok?: boolean; content?: string; usage?: Record<string, number>; ms?: number; error?: string};
        try {
          parsed = JSON.parse(payload);
        } catch {
          entry.reject(new Error('桥返回不是 JSON'));
          return;
        }
        if (parsed?.ok) {
          entry.resolve({content: parsed.content ?? '', usage: parsed.usage, ms: parsed.ms ?? 0});
        } else {
          entry.reject(new Error(parsed?.error ?? '桥调用失败'));
        }
      };
      const bridge = (messages: unknown[], opts: unknown): Promise<BridgeResult> =>
        new Promise((resolve, reject) => {
          const native = (window as any).__A2UI_NATIVE;
          if (!native?.chat) {
            reject(new Error('本地桥不存在'));
            return;
          }
          const id = `llm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          pending.set(id, {resolve, reject});
          native.chat(id, JSON.stringify(messages), JSON.stringify(opts));
        });
      const engine = await installLocalEngine({data: {resolver: resolverData, taskcard: taskcardData}, bridge});
      if (cancelled) return;
      localEngineRef.current = engine;
      const say = async (text: string) => {
        const started = performance.now();
        const envelope = (await engine.say(text)) as {
          tier: string;
          screen: string | null;
          components: number;
          messages: unknown[];
          reasons?: string[];
        };
        const ms = Math.round(performance.now() - started);
        console.log('[a2ui local] 解析', envelope.tier, envelope.screen, ms + 'ms', envelope.reasons ?? '');
        ingest(envelope.messages);
        (window as any).__A2UI_NATIVE?.status?.(envelope.tier, envelope.screen, ms);
        return {tier: envelope.tier, screen: envelope.screen, components: envelope.components, ms};
      };
      (window as any).__a2uiLocal = {
        ready: Promise.resolve(),
        say,
        reset: () => engine.reset(),
        show: async (text: string) => {
          const envelope = (await engine.show(text)) as {tier: string; screen: string | null; components: number; messages: unknown[]};
          ingest(envelope.messages);
          return {tier: envelope.tier, screen: envelope.screen, components: envelope.components};
        },
      };
      const first = (await engine.show('导航')) as {screen: string | null; components: number; messages: unknown[]};
      if (cancelled) return;
      ingest(first.messages);
      console.log('[a2ui local] 解析引擎就绪，默认屏', first.screen, first.components);
    })().catch(error => {
      console.error('[a2ui local] 引擎安装失败', error);
      setLiveError(messageOf(error));
    });
    return () => {
      cancelled = true;
    };
  }, [ingest, isLocal]);

  // Android WebView 里 EventSource 可用，所以用 SSE，不用 WebSocket。断线 3 秒后重连。
  useEffect(() => {
    if (!liveConfig.enabled) return;
    if (typeof EventSource === 'undefined') {
      setLiveStatus('closed');
      setLiveError('这个端上没有 EventSource');
      return;
    }
    let disposed = false;
    let source: EventSource | null = null;
    let retry: number | undefined;

    const connect = () => {
      if (disposed) return;
      source = new EventSource(liveConfig.url);
      source.onopen = () => {
        setLiveStatus('open');
        setLiveError(null);
        console.log('[a2ui live] 已连接', liveConfig.url);
      };
      source.onmessage = event => {
        const data = typeof event.data === 'string' ? event.data : '';
        if (!data) return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(data);
        } catch {
          console.warn('[a2ui live] 收到非 JSON：', data.slice(0, 200));
          return;
        }
        ingest(parsed);
      };
      source.onerror = () => {
        source?.close();
        source = null;
        setLiveStatus('closed');
        if (disposed) return;
        console.warn('[a2ui live] 连接断开，3 秒后重连', liveConfig.url);
        retry = window.setTimeout(connect, 3000);
      };
    };

    connect();
    return () => {
      disposed = true;
      if (retry !== undefined) window.clearTimeout(retry);
      source?.close();
    };
  }, [ingest, liveConfig]);

  const [surfaces, setSurfaces] = useState<SurfaceModel<ReactCatalogComponent>[]>(() =>
    Array.from(processor.model.surfacesMap.values()),
  );

  useEffect(() => {
    const sync = () => setSurfaces(Array.from(processor.model.surfacesMap.values()));
    const created = processor.onSurfaceCreated(sync);
    const deleted = processor.onSurfaceDeleted(sync);
    return () => {
      created.unsubscribe();
      deleted.unsubscribe();
    };
  }, [processor]);

  const clearSurfaces = useCallback(() => {
    for (const id of Array.from(processor.model.surfacesMap.keys())) {
      processor.model.deleteSurface(id);
    }
    setSurfaces([]);
  }, [processor]);

  const refreshHealth = useCallback(async () => {
    // 本地模式没有 /api/health（页面在 file:// 里），别去探测。
    if (localMode()) return;
    try {
      const res = await fetch('/api/health');
      const data = (await res.json()) as Health & {error?: string};
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setHealth(data);
      setHealthError(null);
    } catch (e) {
      setHealth(null);
      setHealthError(messageOf(e));
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  useEffect(() => {
    if (!activeId) return;
    const surface = processor.getSurface(activeId);
    const root = surface?.componentsModel.get('root');
    console.log(
      '[a2ui view] 正在显示',
      activeId,
      '| 组件',
      surface?.componentsModel.size ?? 0,
      '| 子界面',
      Array.isArray(root?.properties?.childScenes) ? (root?.properties?.childScenes as unknown[]).length : 0,
    );
  }, [activeId, processor]);

  /** 切到某一屏：记进返回历史（同一屏不重复记）；深度决定返回角标的文案。 */
  const show = useCallback((surfaceId: string) => {
    const previous = activeRef.current;
    if (previous && previous !== surfaceId) historyRef.current = [...historyRef.current, previous];
    activeRef.current = surfaceId;
    setActiveId(surfaceId);
    setActiveDepth(nodesRef.current.get(surfaceId)?.depth ?? 0);
  }, []);

  /** 返回**上一级**：二级回它的一级父界面、一级回主界面；历史空了就回主界面。 */
  const goBack = useCallback(() => {
    const stack = historyRef.current;
    const fallback = navRef.current.main;
    const target = stack.length ? stack[stack.length - 1] : fallback;
    historyRef.current = stack.slice(0, -1);
    if (!target) return;
    activeRef.current = target;
    setActiveId(target);
    setActiveDepth(nodesRef.current.get(target)?.depth ?? 0);
    console.log('[a2ui action] navigate_back → 回上一级', target);
  }, []);
  showRef.current = show;
  goBackRef.current = goBack;

  /**
   * 取一张屏：从控制台拿整场、把 surfaceId 改写成它自己的、建成 surface（不显示），
   * 并记录它自己那一层的清单。返回「只在这一层才出现、还没排进队列」的下级（深度上限两层）。
   */
  const fetchScene = useCallback(
    async (child: ChildScene, token: number): Promise<ChildScene[]> => {
      const started = performance.now();
      let payload: {messages?: unknown[]; error?: string};
      if (isLocal && localEngineRef.current) {
        // 本地模式：子界面也在本页解析，不请求控制台。
        payload = {messages: await localEngineRef.current.resolveChild(child.prompt)};
      } else {
        const url =
          `${liveConfig.base}/api/hmi/scene?prompt=${encodeURIComponent(child.prompt)}` +
          `&script=${encodeURIComponent(child.script)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        payload = (await res.json()) as {messages?: unknown[]; error?: string};
      }
      if (!Array.isArray(payload.messages)) throw new Error(payload.error ?? '返回里没有 messages');
      // 取回来的途中又推了一场新戏：这一条已经不是当前主界面的子界面了，丢掉。
      if (prefetchRef.current.token !== token) return [];
      if (processor.model.surfacesMap.has(child.surfaceId)) {
        processor.model.deleteSurface(child.surfaceId);
      }
      processor.processMessages(
        renameSurfaceId(payload.messages, child.surfaceId) as Parameters<
          typeof processor.processMessages
        >[0],
      );
      readyRef.current.add(child.surfaceId);
      setPrefetchStats(prev => ({...prev, done: prev.done + 1}));
      console.log(
        '[a2ui prefetch]',
        child.key,
        '就绪',
        Math.round(performance.now() - started),
        'ms（已建 surface，不显示）',
        child.surfaceId,
      );

      // 这屏自己的清单：指向一级界面的 key 直接复用原来那张（同级切换，不新建），
      // 只在这一层才出现的 key（卡片详情）才另建一张 —— 这就是「第二层」。
      const depth = nodesRef.current.get(child.surfaceId)?.depth ?? 1;
      const level1 = new Map(navRef.current.children.map(item => [item.key, item]));
      const own = childSceneMetas(processor.getSurface(child.surfaceId)).map(meta => {
        const sibling = level1.get(meta.key);
        if (sibling) return sibling;
        // 自己指自己的按钮（如媒体屏上的 open_media）：切回本屏，不新建。
        if (meta.key === child.key) return {...meta, surfaceId: child.surfaceId};
        return withSurfaceId(child.surfaceId, meta);
      });
      screensRef.current.set(child.surfaceId, own);
      const discovered: ChildScene[] = [];
      for (const entry of own) {
        if (entry.surfaceId === child.surfaceId || entry.surfaceId === navRef.current.main) continue;
        if (nodesRef.current.has(entry.surfaceId)) continue;
        if (depth + 1 > 2) continue;
        nodesRef.current.set(entry.surfaceId, {
          surfaceId: entry.surfaceId,
          key: entry.key,
          label: entry.label,
          parent: child.surfaceId,
          depth: depth + 1,
        });
        discovered.push(entry);
      }
      return discovered;
    },
    [isLocal, liveConfig.base, processor],
  );

  /**
   * 按队列逐张取（并发 1）：一级界面取回来时如果发现「只在这一层才有」的卡片详情，
   * 就追加进同一个队列接着取——所以总进度会从 5 涨到 15（5 张一级 + 10 张卡片详情）。
   * 首推与「重试」共用这段，保证重试成功之后二级界面照样会被补上。
   */
  const runQueue = useCallback(
    async (queue: ChildScene[], token: number) => {
      for (let index = 0; index < queue.length; index++) {
        if (prefetchRef.current.token !== token) return;
        const child = queue[index];
        const task = fetchScene(child, token)
          .then(discovered => {
            if (!discovered.length) return;
            for (const entry of discovered) {
              queue.push(entry);
              console.log('[a2ui prefetch] 二级界面', entry.key, entry.surfaceId, '→ 排进预取队列');
            }
            setPrefetchStats(prev => ({...prev, total: prev.total + discovered.length}));
          })
          .catch(e => {
            console.warn('[a2ui prefetch]', child.key, '没能预生成：', messageOf(e));
            failuresRef.current.set(child.surfaceId, child);
            setPrefetchStats(prev => ({...prev, failed: prev.failed + 1}));
          });
        pendingRef.current.set(child.surfaceId, task);
        await task;
      }
    },
    [fetchScene],
  );

  /**
   * 子界面预取：主界面已经渲染出来了，这里才开始一个个去后台取——顺序执行、不并发，
   * 目的就是「别让子界面的生成把主界面卡住」。取回来的消息直接进 processor（surface 建出来但不显示），
   * 点按钮时只是切 activeId。
   *
   * 为什么是「每条消息调一次」而不是 useEffect：控制台把一场戏拆成 createSurface /
   * updateComponents / updateDataModel 三条推，useEffect 会因为状态变化反复重跑并把在飞的预取取消掉。
   * 这里用「场次签名」做幂等：同一场戏（同 surfaceId + 同清单）只开一次工。
   * 队列是活的：一级界面取回来后会把自己那一层特有的「卡片详情」追加进去（深度最多两层）。
   */
  const startPrefetch = useCallback(
    (surfaceId: string) => {
      const metas = childSceneMetas(processor.getSurface(surfaceId));
      if (!metas.length) return;
      const signature = `${surfaceId}|${metas.map(item => `${item.key}:${item.prompt}`).join('|')}`;
      if (prefetchRef.current.signature === signature) return;
      prefetchRef.current = {signature, token: prefetchRef.current.token + 1};
      const token = prefetchRef.current.token;

      const level1 = metas.map(meta => withSurfaceId(surfaceId, meta));
      navRef.current = {main: surfaceId, children: level1};
      screensRef.current = new Map();
      nodesRef.current = new Map();
      readyRef.current = new Set();
      pendingRef.current = new Map();
      failuresRef.current = new Map();
      historyRef.current = [];
      activeRef.current = surfaceId;
      for (const child of level1) {
        nodesRef.current.set(child.surfaceId, {
          surfaceId: child.surfaceId,
          key: child.key,
          label: child.label,
          parent: surfaceId,
          depth: 1,
        });
      }
      const queue: ChildScene[] = [...level1];
      setPrefetchStats({total: queue.length, done: 0, failed: 0});
      console.log(
        '[a2ui prefetch] 主界面已出，开始预取',
        level1.length,
        '个子界面：',
        level1.map(item => item.key).join('、'),
      );

      void runQueue(queue, token);
    },
    [fetchScene, runQueue],
  );
  startPrefetchRef.current = startPrefetch;

  /**
   * 点到的屏还没就绪（上次失败 / 没排进队列）：现场补取一次并等它。
   * 补取失败返回 null，调用方落回就地读数 —— 不会出现空白屏。
   */
  const ensureScene = useCallback(
    async (parentId: string, meta: ChildSceneMeta): Promise<string | null> => {
      const sibling = navRef.current.children.find(item => item.key === meta.key);
      const target = sibling ?? withSurfaceId(parentId, meta);
      if (readyRef.current.has(target.surfaceId)) return target.surfaceId;
      const inflight = pendingRef.current.get(target.surfaceId);
      if (inflight) {
        await inflight.catch(() => undefined);
        return readyRef.current.has(target.surfaceId) ? target.surfaceId : null;
      }
      if (!nodesRef.current.has(target.surfaceId)) {
        nodesRef.current.set(target.surfaceId, {
          surfaceId: target.surfaceId,
          key: target.key,
          label: target.label,
          parent: parentId,
          depth: (nodesRef.current.get(parentId)?.depth ?? 1) + 1,
        });
        setPrefetchStats(prev => ({...prev, total: prev.total + 1}));
      }
      const token = prefetchRef.current.token;
      console.log('[a2ui prefetch] 现场补取', target.key, target.surfaceId);
      const task = fetchScene(target, token).catch(e => {
        console.warn('[a2ui prefetch]', target.key, '现场补取失败：', messageOf(e));
        failuresRef.current.set(target.surfaceId, target);
        setPrefetchStats(prev => ({...prev, failed: prev.failed + 1}));
      });
      pendingRef.current.set(target.surfaceId, task);
      await task;
      return readyRef.current.has(target.surfaceId) ? target.surfaceId : null;
    },
    [fetchScene],
  );
  ensureSceneRef.current = ensureScene;

  /** 角标上的「重试」：只重取上次失败的那几张，仍然顺序执行。 */
  const retryFailed = useCallback(() => {
    const failed = Array.from(failuresRef.current.entries());
    if (!failed.length) return;
    failuresRef.current = new Map();
    setPrefetchStats(prev => ({...prev, failed: prev.failed - failed.length}));
    console.log('[a2ui prefetch] 重试', failed.length, '张没取回来的子界面');
    // 重试也走同一条队列：取回来之后它们自己的卡片详情照样会被接着预取。
    void runQueue(
      failed.map(([, child]) => child),
      prefetchRef.current.token,
    );
  }, [runQueue]);

  const load = useCallback(
    async (file: string) => {
      setError(null);
      setGenerateError(null);
      try {
        const res = await fetch(`examples/${file}`);
        if (!res.ok) throw new Error(`加载失败: ${res.status} ${res.statusText}`);
        const data = await res.json();
        clearSurfaces();
        setActions([]);
        setSelected(file);
        setGenerated(null);
        setRaw(JSON.stringify(data.messages, null, 2));
        processor.processMessages(data.messages);
        setSurfaces(Array.from(processor.model.surfacesMap.values()));
        setHmiScreen(usesHmiComponents(data.messages));
        setFlatMap(usesFlatMap(data.messages));
        // 示例里也带子界面清单（gen-example-hmi.ts 生成的那份），一样按它预取。
        const created = (data.messages as {createSurface?: {surfaceId?: unknown}}[])
          .map(item => item?.createSurface?.surfaceId)
          .find(id => typeof id === 'string' && id);
        adoptMain(typeof created === 'string' ? created : undefined);
        if (typeof created === 'string') startPrefetchRef.current(created);
      } catch (e) {
        setError(messageOf(e));
      }
    },
    [adoptMain, clearSurfaces, processor],
  );

  const generate = useCallback(async () => {
    const text = prompt.trim();
    if (!text || generating) return;
    setGenerating(true);
    setGenerateError(null);
    setError(null);
    try {
      const known = sessionId();
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: {'Content-Type': 'application/json; charset=utf-8'},
        body: JSON.stringify({prompt: text, mode, ...(known ? {sessionId: known} : {})}),
      });
      const payload = (await res.json().catch(() => null)) as ApiPayload | null;
      if (typeof payload?.sessionId === 'string') rememberSession(payload.sessionId);
      if (!res.ok || !payload || !Array.isArray(payload.messages)) {
        const reason = payload?.error ?? `生成接口返回 HTTP ${res.status}`;
        throw new Error(payload?.hint ? `${reason}\n${payload.hint}` : reason);
      }
      const result = payload as GenerateResult;
      clearSurfaces();
      setActions([]);
      setSelected('');
      setGenerated(result);
      setRaw(JSON.stringify(result.messages, null, 2));
      processor.processMessages(
        result.messages as Parameters<typeof processor.processMessages>[0],
      );
      setSurfaces(Array.from(processor.model.surfacesMap.values()));
      setHmiScreen(usesHmiComponents(result.messages));
      setFlatMap(usesFlatMap(result.messages));
      const created = (result.messages as {createSurface?: {surfaceId?: unknown}}[])
        .map(item => item?.createSurface?.surfaceId)
        .find(id => typeof id === 'string' && id);
      adoptMain(typeof created === 'string' ? created : undefined);
      if (typeof created === 'string') startPrefetchRef.current(created);
      if (!result.ok) {
        setGenerateError(result.errors.join('\n') || '生成结果没有通过校验，已显示回退界面。');
      }
    } catch (e) {
      setGenerateError(messageOf(e));
      void refreshHealth();
    } finally {
      setGenerating(false);
    }
  }, [adoptMain, clearSurfaces, generating, processor, prompt, refreshHealth]);

  useEffect(() => {
    let cancelled = false;
    fetch('examples/manifest.json')
      .then(r => r.json())
      .then((list: ExampleMeta[]) => {
        if (cancelled) return;
        // 只留车机示例（40_hmi-* / 42_hmi-* …）；通用界面的示例已经下线，不再列出来。
        const hmiOnly = list.filter(item => /_hmi-/.test(item.file));
        const usable = hmiOnly.length ? hmiOnly : list;
        setExamples(usable);
        if (liveConfig.enabled) {
          // 实时模式：画面等控制台推，不先加载示例，免得两个 surface 叠在一起
          console.log('[a2ui live] 实时模式，等待', liveConfig.url, '推送');
          return;
        }
        const fromUrl = new URLSearchParams(window.location.search).get('example');
        const initial =
          usable.find(item => item.file === fromUrl) ??
          usable.find(item => item.file === '42_hmi-cockpit-assets.json') ??
          usable[0];
        if (initial) void load(initial.file);
      })
      .catch(e => setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [load, liveConfig]);

  const activeExample = examples.find(item => item.file === selected);
  const title = generated
    ? generated.ok
      ? '生成结果'
      : '生成结果（已回退）'
    : activeExample?.name ?? '加载中…';
  const subtitle = generated ? generated.request : activeExample?.description;
  const modeLabel = '车机 HMI';
  const quickPrompts = QUICK_PROMPTS_HMI;
  const referenceSrc = flatMap
    ? assetSrc('/hmi/screens/hmi-2d-screen.svg')
    : assetSrc('/hmi/screens/hmi-3d-screen.svg');

  return (
      <div className={HMI_FIT ? 'app kiosk' : 'app'}>
        {liveConfig.enabled && (
          <div
            className={`live-chip ${liveStatus === 'open' ? 'open' : 'closed'}`}
            title={liveError ? `${liveConfig.url}\n${liveError}` : liveConfig.url}
          >
            <span className="live-dot" />
            实时流 {liveStatus === 'open' ? '已连接' : liveStatus === 'connecting' ? '连接中…' : '未连接'}
          </div>
        )}
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-title">A2UI</div>
            <div className="brand-sub">车机 HMI Gallery · v0.9</div>
          </div>
          <div className="list">
            {examples.map(ex => (
              <button
                key={ex.file}
                className={ex.file === selected ? 'item active' : 'item'}
                onClick={() => void load(ex.file)}
                title={ex.description}
              >
                <span className="item-name">{ex.name}</span>
                <span className="item-file">{ex.file}</span>
              </button>
            ))}
          </div>
          <div className="sidebar-foot">
            <a href="https://a2ui.org" target="_blank" rel="noreferrer">
              a2ui.org
            </a>
            <span> · </span>
            <a href="https://github.com/google/a2ui" target="_blank" rel="noreferrer">
              GitHub
            </a>
          </div>
        </aside>

        <main className={wide ? 'main wide' : 'main'}>
          <header className="topbar">
            <div className="heading">
              <div className="title">{title}</div>
              <div className="subtitle">{subtitle}</div>
            </div>
            <div className="topbar-right">
              <span className="badge">
                catalogId: 'hmi（1920×1200）'
              </span>
              <button
                className={wide ? 'ghost active' : 'ghost'}
                onClick={() => setWideOverride(!wide)}
                aria-pressed={wide}
                title="宽屏预览：按 16:10 车机画面显示"
              >
                宽屏预览
              </button>
              {hmiScreen && (
                <button
                  className={showReference ? 'ghost active' : 'ghost'}
                  onClick={() => setShowReference(!showReference)}
                  aria-pressed={showReference}
                  title="叠上 Sketch 原稿导出，方便比对素材还原度"
                >
                  叠原稿
                </button>
              )}
              <button
                className={`health ${health?.ok ? 'ok' : health ? 'bad' : ''}`}
                onClick={() => void refreshHealth()}
                title={healthError ?? health?.baseUrl ?? '检查本地模型连接'}
              >
                <span className="health-dot" />
                {health?.ok ? health.model : healthError ? '模型未连接' : '检测中…'}
              </button>
            </div>
          </header>

          <section className="composer">
            <div className="composer-head">
              <div>
                <div className="composer-title">自然语言生成车机界面</div>
                <div className="composer-hint">
                  小模型只写场景、槽位和数字，服务端用素材库拼出 1920×1200 车机画面
                </div>
              </div>
              <div className="modes" role="group" aria-label="生成模式">
                <span className="mode-btn active">车机 HMI <small>素材</small></span>
              </div>
            </div>

            <textarea
              value={prompt}
              onChange={event => setPrompt(event.target.value)}
              onKeyDown={event => {
                if (
                  event.key === 'Enter' &&
                  (event.ctrlKey || event.metaKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  void generate();
                }
              }}
              rows={3}
              maxLength={2000}
              placeholder="描述车机画面，例如：时速 45，1.2 公里后右转中山北路，加一个停车场标记"
              disabled={generating}
            />

            <div className="composer-foot">
              <div className="quick">
                {quickPrompts.map(item => (
                  <button
                    key={item.text}
                    className="quick-chip"
                    onClick={() => setPrompt(item.text)}
                    disabled={generating}
                    title={item.text}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <button
                className="generate"
                onClick={() => void generate()}
                disabled={generating || !prompt.trim()}
                title="Ctrl + Enter"
              >
                {generating ? '本地模型推理中…' : `生成界面 · ${modeLabel}`}
              </button>
            </div>
          </section>

          {generating && (
            <div className="progress" aria-live="polite">
              <span className="spinner" />
              正在调用 qwen3.5:4b，首次生成通常需要几秒…
            </div>
          )}

          {generateError && <div className="error">{generateError}</div>}
          {error && <div className="error">{error}</div>}

          {generated && (
            <div className="run-summary" aria-live="polite">
              <span className={generated.ok ? 'pill pass' : 'pill fail'}>
                {generated.ok ? '校验通过' : '已回退'}
              </span>
              <span className="pill">
                {(generated.totalMs / 1000).toFixed(1)}s
              </span>
              <span className="pill">{generated.components.length} 个组件</span>
              {generated.provider === 'resolver' && generated.resolver ? (
                <>
                  <span className="pill">
                    {generated.resolver.tier === 'inference'
                      ? '第二层 · 推理锚定'
                      : generated.resolver.tier === 'library'
                        ? '第一层 · 参考库命中'
                        : generated.resolver.tier}
                  </span>
                  <span className="pill">{generated.resolver.screen ?? '临时版面'}</span>
                  <span className="pill">
                    置信度 {Number(generated.resolver.confidence ?? 0).toFixed(2)}
                  </span>
                  {generated.resolver.context ? (
                    <span
                      className={generated.resolver.context.followup ? 'pill pass' : 'pill'}
                      title={
                        generated.resolver.context.followup
                          ? `已解析「${generated.resolver.context.followup.picked}」← 上一屏「${generated.resolver.context.followup.fromScreen ?? '—'}」`
                          : '本句结合了最近对话'
                      }
                    >
                      上下文 {generated.resolver.context.windowSize} 轮
                      {generated.resolver.context.followup
                        ? ` · 已解析「${generated.resolver.context.followup.picked}」`
                        : ''}
                    </span>
                  ) : null}
                </>
              ) : (
                <span className="pill">{generated.attempts.length} 次尝试</span>
              )}
              <span className="pill">{modeLabel}</span>
              {typeof generated.usage?.total_tokens === 'number' && (
                <span className="pill">{generated.usage.total_tokens} tokens</span>
              )}
              {generated.warnings.length > 0 && (
                <span className="pill warn">
                  {generated.provider === 'resolver'
                    ? `参考库说明 ${generated.warnings.length} 条`
                    : `${generated.warnings.length} warnings`}
                </span>
              )}
            </div>
          )}

          <section className={wide ? 'preview wide' : 'preview'}>
            {surfaces.length === 0 && !error ? (
              <div className="empty">
                {generating
                  ? '正在等待模型生成…'
                  : liveConfig.enabled
                    ? `等待 ${liveConfig.url} 推送 A2UI 消息…`
                    : '等待 A2UI surface…'}
              </div>
            ) : (
              // 只显示当前这一屏：预取回来的子界面已经建好 surface，但在这儿被挡掉——
              // 主界面先出，子界面等在后台备着，点按钮时才把 activeId 切过去。
              (activeId ? surfaces.filter(surface => surface.id === activeId) : surfaces).map(
                surface => <A2uiSurface key={surface.id} surface={surface} />,
              )
            )}
            {liveConfig.enabled && ignoredScene && (
              <div
                className="prefetch-chip fail ignored-chip"
                title={`这份场景用的是通用 catalog（${ignoredScene.catalogId}），车机端只渲染 HMI catalog，已整场忽略。`}
              >
                通用场景已忽略 · 非车机界面
              </div>
            )}
            {liveConfig.enabled && mainId !== null && (
              <button
                type="button"
                className={`prefetch-chip ${prefetchStats.failed ? 'fail' : prefetchStats.done < prefetchStats.total ? 'busy' : 'done'}`}
                title={Array.from(nodesRef.current.values())
                  .map(node => `${node.label} → ${node.surfaceId}`)
                  .join('\n')}
                disabled={!prefetchStats.failed}
                onClick={retryFailed}
              >
                {prefetchStats.total === 0
                  ? '无子界面'
                  : `子界面 ${prefetchStats.done}/${prefetchStats.total} 就绪${prefetchStats.failed ? ` · 失败 ${prefetchStats.failed} · 点此重试` : ''}`}
              </button>
            )}
            {activeId !== null && mainId !== null && activeId !== mainId && (
              <button className="back-chip" onClick={goBack}>
                {activeDepth >= 2 ? '← 返回上一级' : '← 返回主界面'}
              </button>
            )}
            {wide && hmiScreen && showReference && (
              <img className="ref-overlay" src={referenceSrc} alt="Sketch 原稿叠图" />
            )}
          </section>

          <section className="panels">
            {generated && (
              <details open>
                <summary>
                  {generated.provider === 'resolver'
                    ? '参考库检索（Excel 真值屏 · 版面不在请求里生成）'
                    : '模型输出（车机界面块）'}
                </summary>
                <pre>
                  {generated.provider === 'resolver' && generated.resolver
                    ? JSON.stringify(
                        {
                          层: generated.resolver.tier,
                          屏: generated.resolver.screen,
                          族: generated.resolver.genre,
                          置信度: generated.resolver.confidence,
                          降级: generated.resolver.degraded,
                          证据: generated.resolver.evidence,
                          说明: generated.resolver.reasons,
                        },
                        null,
                        2,
                      )
                    : generated.script || '（空）'}
                </pre>
              </details>
            )}
            <details open>
              <summary>A2UI 消息 JSON</summary>
              <pre>{raw}</pre>
            </details>
            {generated && (
              <details>
                <summary>运行诊断（尝试、修复、token）</summary>
                <pre>
                  {JSON.stringify(
                    {
                      provider: generated.provider ?? 'model',
                      resolver: generated.resolver,
                      attempts: generated.attempts,
                      warnings: generated.warnings,
                      errors: generated.errors,
                      usage: generated.usage,
                    },
                    null,
                    2,
                  )}
                </pre>
              </details>
            )}
            <details>
              <summary>Action 回调（点击按钮后查看）</summary>
              <pre>{actions.length ? actions.join('\n---\n') : '暂无 action'}</pre>
            </details>
          </section>
        </main>
      </div>
  );
}
