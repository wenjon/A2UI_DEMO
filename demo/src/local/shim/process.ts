/** 浏览器没有 process：给 hmi-context / llm.ts 读 env 的最小替身（默认值即线上默认）。 */
export const processShim = {
  env: {} as Record<string, string | undefined>,
};
