/**
 * 控制台预览（`?preview=1`）：给后台控制台那块「屏幕」当渲染器用的极小入口。
 *
 * 控制台以前只画一排「槽位」虚线框（`player | status | dash`），看着像没做出来的示意稿；
 * 现在它把 iframe 指向 `http://127.0.0.1:5173/?preview=1`，消息经 postMessage 送进来，
 * 这里用 demo 工程自己的 `hmiCatalog` + `A2uiSurface` 画出真正的 1920×1200 画面 ——
 * 和车机端（`?fit=1&live=1`）是同一套组件、同一份素材注册表、同一个等比缩放。
 *
 * 三种来源按优先级接：URL `?messages=<json>`（调试用）→ localStorage `a2ui.preview` → postMessage。
 * 热区点下去不在这里改数据模型：把动作 `{kind:'hmi-preview-action'}` 回给控制台，控制台再去问模拟器，
 * 拿到「改了之后的快照」重新生成消息送回来 —— 这样按一下真的会变，而且变的是同一份模拟状态。
 */
import {useEffect, useMemo, useState} from 'react';
import {A2uiSurface, type ReactCatalogComponent} from '@a2ui/react/v0_9';
import {MessageProcessor, type SurfaceModel} from '@a2ui/web_core/v0_9';
import {hmiCatalog} from './hmi-catalog';

type Messages = readonly unknown[];

const STORAGE_KEY = 'a2ui.preview';
const CONSOLE_ORIGIN = 'http://127.0.0.1:8787';
const LOOPBACK_CONSOLE = /^http:\/\/(127\.0\.0\.1|localhost):8787$/;

/** 父窗口只认本机控制台（8787，localhost / 127.0.0.1 两种写法）或本机预览页自己（5173）。 */
function isAllowedParent(origin: string): boolean {
  return LOOPBACK_CONSOLE.test(origin) || origin === window.location.origin;
}

/** srcdoc iframe 的 origin 等于父页面，所以回消息时按实际父源发，不能写死 5173。 */
function parentTargetOrigin(): string {
  try {
    const origin = window.parent.location.origin;
    if (origin && origin !== 'null') return origin;
  } catch {
    // 跨源读不到：退回控制台端口。
  }
  return CONSOLE_ORIGIN;
}

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function parseMessages(raw: unknown): Messages | null {
  const list = typeof raw === 'string' ? safeParse(raw) : raw;
  return Array.isArray(list) && list.length > 0 ? (list as Messages) : null;
}

function initialMessages(): Messages | null {
  const fromUrl = parseMessages(new URLSearchParams(window.location.search).get('messages'));
  if (fromUrl) return fromUrl;
  try {
    return parseMessages(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

/** 预览 iframe 里只画 HMI 场景；消息由控制台推过来，不加载示例、不连 SSE。 */
export function HmiPreview() {
  const [messages, setMessages] = useState<Messages | null>(initialMessages);
  const [surfaces, setSurfaces] = useState<SurfaceModel<ReactCatalogComponent>[]>([]);
  const [error, setError] = useState<string | null>(null);

  const processor = useMemo(
    () =>
      new MessageProcessor<ReactCatalogComponent>([hmiCatalog], action => {
        // 只回原生控制台：srcdoc iframe 的父窗口就是控制台本身（同一个 8787 源）。
        if (!window.parent || window.parent === window) return;
        window.parent.postMessage(
          {
            kind: 'hmi-preview-action',
            action: {
              name: action.name,
              context: action.context ?? {},
              sourceComponentId: action.sourceComponentId ?? null,
              surfaceId: action.surfaceId ?? null,
            },
          },
          parentTargetOrigin(),
        );
      }),
    [],
  );

  // 和 App.tsx 一样：控制台重发同一个 surface 时先删再建，免得 createSurface 报重复。
  useEffect(() => {
    if (!messages) {
      setSurfaces([]);
      return;
    }
    try {
      // 控制台每次换场景可能换 surfaceId（库场景是 fam-lib-充电地图、生成的是 hmi）。
      // 只删「新消息里出现的 sid」会把上一次的 surface 留在 model 里，预览就叠着两张画面；
      // 预览框只画一份，所以整批清空再收新消息。
      for (const sid of Array.from(processor.model.surfacesMap.keys())) processor.model.deleteSurface(sid);
      processor.processMessages(messages as never);
      setSurfaces(Array.from(processor.model.surfacesMap.values()));
      setError(null);
    } catch (err) {
      setError(String(err));
    }
  }, [messages, processor]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(messages ?? []));
    } catch {
      // localStorage 不可用（隐私模式）也不影响渲染：消息还在 state 里。
    }
  }, [messages]);

  useEffect(() => {
    const onMessageEvent = (event: MessageEvent) => {
      const data = (event.data ?? {}) as {kind?: string; messages?: unknown};
      if (data.kind !== 'hmi-preview') return;
      if (!isAllowedParent(event.origin)) return;
      const next = parseMessages(data.messages);
      if (!next) return;
      setMessages(next);
      setError(null);
    };
    window.addEventListener('message', onMessageEvent);
    // 告诉控制台「可以送消息了」：它收到之后才 postMessage，避免我们还没挂监听就丢消息。
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({kind: 'hmi-preview-ready'}, parentTargetOrigin());
    }
    return () => {
      window.removeEventListener('message', onMessageEvent);
    };
  }, []);

  // 第一条消息到了就把预览页里那层「正在渲染…」撤掉（它只是 srcdoc 的占位层）。
  // 注意：这个 effect 必须排在所有 return 之前，否则 surfaces 变化时 hooks 顺序会变。
  useEffect(() => {
    const wait = document.getElementById('hmi-preview-wait');
    if (wait) wait.style.display = 'none';
  }, [surfaces.length]);

  if (error) {
    return <div className="hmi-preview-note">预览失败：{error}</div>;
  }

  if (!surfaces.length) {
    return <div className="hmi-preview-note">等待控制台送消息…</div>;
  }
  return (
    <div className="hmi-preview-stage">
      {surfaces.map(surface => (
        <A2uiSurface key={surface.id} surface={surface} />
      ))}
    </div>
  );
}
