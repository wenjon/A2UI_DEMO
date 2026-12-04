import {matchArchetype} from './hmi-archetypes.ts';

export type HmiChannel = 'template' | 'free';

/** 「显式要求新界面」的说法；命中这些词就不看原型匹配了。 */
const FREE_WORDS = /自定义|自己设计|设计一屏|全新界面|新界面|没有现成|随便画/i;

export function chooseChannel(
  request: string,
  explicit: 'auto' | HmiChannel = 'auto',
): {channel: HmiChannel; reason: string} {
  if (explicit === 'template' || explicit === 'free') {
    return {channel: explicit, reason: `显式指定 channel=${explicit}`};
  }
  if (FREE_WORDS.test(String(request ?? ''))) {
    return {channel: 'free', reason: '需求里有「自定义 / 新界面」这类说法'};
  }
  const match = matchArchetype(request);
  if (match.matched && match.evidence.length >= 1) {
    return {channel: 'template', reason: `命中原型 ${match.key}（${match.evidence[0]}）`};
  }
  return {channel: 'free', reason: '没有命中原型，走自由通道'};
}
