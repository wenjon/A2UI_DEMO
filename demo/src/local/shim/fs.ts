/** 浏览器里的 node:fs 替身：readFileSync 从内存取本地数据（同一份 hmi-resolver.json / taskcard）。 */
export type LocalData = {resolver: unknown; taskcard: unknown};

export function setLocalData(data: LocalData): void {
  (globalThis as Record<string, unknown>).__A2UI_LOCAL_DATA__ = data;
}

export function readFileSync(filePath: string, _encoding?: string): string {
  const data = (globalThis as Record<string, unknown>).__A2UI_LOCAL_DATA__ as LocalData | undefined;
  if (!data) throw new Error('本地数据未注入：先调用 setLocalData()');
  const base = String(filePath).replace(/\\/g, '/').split('/').pop() ?? '';
  if (base === 'hmi-resolver.json') return JSON.stringify(data.resolver);
  if (base === 'taskcard-v3.0.json') return JSON.stringify(data.taskcard);
  throw new Error(`浏览器 shim 没准备文件：${base}`);
}
