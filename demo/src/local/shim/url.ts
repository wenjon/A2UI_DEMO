/** node:url 替身：解析器只用它拿「当前目录」，浏览器里给个固定前缀即可。 */
export function fileURLToPath(_url: unknown): string {
  return 'file:///local';
}
