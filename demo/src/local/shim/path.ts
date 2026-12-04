/** node:path 的最小替身；解析器只用 dirname/resolve 拼路径，不会真的碰磁盘。 */
export function dirname(input: string): string {
  const normalized = String(input).replace(/\\/g, '/');
  const index = normalized.lastIndexOf('/');
  return index >= 0 ? normalized.slice(0, index) : '.';
}

export function resolve(...parts: string[]): string {
  return parts.filter(Boolean).join('/').replace(/\/+/g, '/');
}

export function join(...parts: string[]): string {
  return resolve(...parts);
}

export default {dirname, resolve, join};
