/** 把 demo/dist 同步进 App 的 assets/renderer（整包复制，保持相对路径）。 */
import {cpSync, existsSync, rmSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const src = join(root, '..', 'demo', 'dist');
const dst = join(root, 'app', 'src', 'main', 'assets', 'renderer');
if (!existsSync(join(src, 'index.html'))) {
  console.error('先跑 demo 的 build:local：找不到', join(src, 'index.html'));
  process.exit(1);
}
rmSync(dst, {recursive: true, force: true});
cpSync(src, dst, {recursive: true});
console.log('已同步渲染器资产 →', dst);
