/** 本地模式资产自测：dist 必须能用 file:// 加载（相对路径），且本地入口带引擎。 */
import {existsSync, readFileSync, readdirSync} from 'node:fs';

let failed = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) console.log('ok  ', name);
  else {
    failed += 1;
    console.log('FAIL', name, detail ?? '');
  }
};

const html = 'dist/index.html';
check('dist 存在（先跑 build:local）', existsSync(html));
if (existsSync(html)) {
  const text = readFileSync(html, 'utf8');
  check('HTML 用相对资源', /src="\.\/assets\//.test(text) || /src="assets\//.test(text), (text.match(/src="[^"]*"/) ?? [])[0]);
  const jsFiles = existsSync('dist/assets')
    ? readdirSync('dist/assets').filter(name => name.endsWith('.js'))
    : [];
  check('有 JS 产物', jsFiles.length > 0);
  const joined = jsFiles.map(name => readFileSync(`dist/assets/${name}`, 'utf8')).join('\n');
  check('本地引擎被打进产物', joined.includes('__A2UI_LOCAL_DATA__') || joined.includes('installLocalEngine'));
  check('本地入口已挂 window.__a2uiLocal', joined.includes('__a2uiLocal'));
}
console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exitCode = failed ? 1 : 0;
