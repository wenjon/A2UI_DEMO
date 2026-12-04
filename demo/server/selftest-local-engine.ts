/** 本地引擎自测：shim 取数 + 库命中 + 两轮上下文 + LLM 桩桥 + 桥失败兜底。 */
import {readFileSync} from 'node:fs';
import {installLocalEngine} from '../src/local/engine.ts';
import {setLocalData, readFileSync as shimReadFileSync} from '../src/local/shim/fs.ts';
import {dirname, resolve} from '../src/local/shim/path.ts';
import {fileURLToPath} from '../src/local/shim/url.ts';

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    console.log('ok  ', name);
  } else {
    failed += 1;
    console.log('FAIL', name, detail ?? '');
  }
}

const resolverData = JSON.parse(readFileSync('shared/hmi-resolver.json', 'utf8'));
const taskcardData = JSON.parse(readFileSync('../inventory/taskcard-v3.0.json', 'utf8'));

// 1) 浏览器 shim：注入数据后能按 basename 取到同一份 JSON。
setLocalData({resolver: resolverData, taskcard: taskcardData});
const shimResolver = JSON.parse(shimReadFileSync('hmi-resolver.json', 'utf8'));
check('shim 可取 hmi-resolver.json', shimResolver.screens.length === resolverData.screens.length);
check(
  'shim 可取 taskcard-v3.0.json',
  Object.keys(JSON.parse(shimReadFileSync('taskcard-v3.0.json', 'utf8')).sheets).length > 0,
);
check('path shim dirname', dirname('/a/b/c.json') === '/a/b');
check('path shim resolve', resolve('/a', 'b.json') === '/a/b.json');
check('url shim', fileURLToPath('file:///x') === 'file:///local');

// 2) 引擎：库命中 + 两轮上下文。
let bridgeCalls = 0;
const bridge = async () => {
  bridgeCalls += 1;
  return {
    content: JSON.stringify({
      genre: 'control',
      title: '座椅通风',
      subtitle: '三档可调',
      screen_guess: '座椅-调节',
      slots: {},
      confidence: 0.8,
      reason: '用户说闷，需要通风',
    }),
    usage: {total_tokens: 10},
    ms: 1,
  };
};

const engine = await installLocalEngine({data: {resolver: resolverData, taskcard: taskcardData}, bridge});
// show() 只展示、不记窗口：默认屏不应污染第一轮上下文。
const shown = await engine.show('导航');
check('show 能解析默认屏', shown.tier === 'library' && shown.screen === '导航-主界面', shown.screen);
const first = await engine.say('搜索附近的餐厅');
check('库命中 导航-语音搜索', first.tier === 'library' && first.screen === '导航-语音搜索', first.screen);
check('show 不记窗口', first.context === undefined, first.context);
check('库命中 ok=true', first.ok === true);

const second = await engine.say('我选第一个吧');
check('上一轮记进窗口', second.context?.windowSize === 1, second.context);
check('指代解析到人民广场', second.context?.followup?.picked === '人民广场', second.context?.followup);
check('指代后切到导航-主界面', second.screen === '导航-主界面', second.screen);

const inferred = await engine.say('车里有点闷，帮我弄舒服点');
check('未命中走推理层', inferred.tier === 'inference', inferred.tier);
check('推理锚定到座椅-调节', inferred.screen === '座椅-调节', inferred.screen);
check('推理层确实调了桥', bridgeCalls > 0, bridgeCalls);

// 3) 桥失败 → 兜底。
const failing = await installLocalEngine({
  data: {resolver: resolverData, taskcard: taskcardData},
  bridge: async () => {
    throw new Error('network down');
  },
});
const fallback = await failing.say('今天有点累，想放松一下');
check('桥失败落兜底', fallback.tier === 'fallback', fallback.tier);
check('兜底仍有 messages', Array.isArray(fallback.messages) && fallback.messages.length > 0);

// 4) 子界面解析。
const child = await engine.resolveChild('播放音乐');
check('子界面解析返回 messages', Array.isArray(child) && child.length > 0, child.length);

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exitCode = failed ? 1 : 0;
