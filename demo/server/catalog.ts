import {hmiComponentSpecs} from './hmi-registry.ts';

export type PropSpec = {
  name: string;
  type: string;
  required: boolean;
  enumValues?: string[];
  defaultValue?: unknown;
};

export type ComponentSpec = {
  name: string;
  purpose: string;
  props: PropSpec[];
  required: string[];
  allowedProps: Set<string>;
};

let cached: {specs: Map<string, ComponentSpec>} | null = null;

/**
 * 服务端校验用的组件规格。
 *
 * 只有车机 HMI catalog 一种：basic catalog 的通用组件已经从这套工程下线，
 * 规格直接取 hmi-registry 的镜像（与 demo/src/hmi/hmi-catalog.tsx 对齐），
 * 不再需要读仓库外的 basic catalog.json。
 */
export function getCatalog(): {specs: Map<string, ComponentSpec>} {
  if (!cached) cached = {specs: hmiComponentSpecs()};
  return cached;
}
