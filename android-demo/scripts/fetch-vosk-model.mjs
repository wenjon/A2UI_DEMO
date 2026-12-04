/** 下载/解压 vosk-model-small-cn-0.22 到 App assets；已存在则跳过。 */
import {existsSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const assets = join(root, 'app', 'src', 'main', 'assets');
const target = join(assets, 'vosk-model-small-cn-0.22');
if (existsSync(join(target, 'am', 'final.mdl'))) {
  console.log('模型已存在，跳过');
  process.exit(0);
}
const zip = join(assets, '_vosk-model.zip');
const url = 'https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip';
console.log('下载', url);
const res = await fetch(url);
if (!res.ok) throw new Error('下载失败 HTTP ' + res.status);
writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
console.log('解压…');
execFileSync('tar', ['-xf', zip, '-C', assets]);
if (!existsSync(join(target, 'am', 'final.mdl'))) throw new Error('解压后找不到 am/final.mdl');
// StorageService.sync 需要 assets/vosk-model-small-cn-0.22/uuid 做版本标记。
writeFileSync(join(target, 'uuid'), 'small-cn-0.22');
execFileSync('cmd', ['/c', 'del', zip]);
console.log('模型就绪', target);
