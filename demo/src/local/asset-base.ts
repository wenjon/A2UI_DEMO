/** ?local=1 时渲染页从 file:///android_asset/renderer/ 加载：/hmi/... 之类根绝对路径要改成相对路径。 */
export function localMode(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('local') === '1';
}

/** 本地模式：'/hmi/x.svg' → './hmi/x.svg'；线上模式原样返回。 */
export function assetSrc(src: string): string {
  if (!localMode()) return src;
  return src.startsWith('/') ? `.${src}` : src;
}

/** 目录前缀：线上 '/hmi'，本地 './hmi'。 */
export function assetBase(): string {
  return localMode() ? './hmi' : '/hmi';
}
