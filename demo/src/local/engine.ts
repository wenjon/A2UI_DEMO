/**
 * 本地引擎：把服务端解析器搬进 WebView（同一份 TS、同一份 JSON），
 * 只有「读文件」和「调模型」两处换成 shim / 原生桥。
 * 必须在动态 import 解析器之前挂好 process 与数据，否则 llm.ts 顶层读 env 会炸。
 */
import {setLocalData, type LocalData} from './shim/fs.ts';
import {processShim} from './shim/process.ts';

export type LlmBridgeResult = {content: string; usage?: Record<string, number>; ms: number};
export type LlmBridge = (
  messages: Array<{role: string; content: string}>,
  opts: {temperature?: number; maxTokens?: number; jsonMode?: boolean},
) => Promise<LlmBridgeResult>;

export type LocalEngine = {
  say(text: string): Promise<any>; // Envelope（hmi-resolver.ts）；会记进窗口
  show(text: string): Promise<any>; // Envelope；不记窗口（默认屏/调试展示用）
  resolveChild(prompt: string): Promise<any[]>; // A2uiMessage[]
  reset(): void;
};

export async function installLocalEngine(opts: {
  data: LocalData;
  bridge: LlmBridge;
}): Promise<LocalEngine> {
  const globals = globalThis as Record<string, unknown>;
  if (!globals.process) globals.process = processShim;
  setLocalData(opts.data);
  globals.__A2UI_LLM_BRIDGE__ = opts.bridge;

  const [{resolveIntent}, context] = await Promise.all([
    import('../../server/hmi-resolver.ts'),
    import('../../server/hmi-context.ts'),
  ]);
  const sessions = context.createSessionStore();
  const sessionId = 'local';

  // 一次解析：推理用的是「此刻」的窗口，记录也要用同一份历史。
  const resolve = async (text: string) => {
    const history = sessions.get(sessionId);
    const envelope = await resolveIntent(text, {driving: false, gear: 'P', speed: 0, llm: true, history});
    return {envelope, history};
  };

  return {
    async say(text: string) {
      const {envelope, history} = await resolve(text);
      sessions.set(
        sessionId,
        context.recordTurn(
          history,
          context.turnFromEnvelope(text, {
            tier: envelope.tier,
            screen: envelope.screen,
            genre: envelope.genre,
            messages: envelope.messages,
            context: envelope.context,
          }),
        ),
      );
      return envelope;
    },
    async show(text: string) {
      return (await resolve(text)).envelope;
    },
    async resolveChild(prompt: string) {
      return (await resolve(prompt)).envelope.messages;
    },
    reset() {
      sessions.reset(sessionId);
    },
  };
}
