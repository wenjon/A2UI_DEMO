const fs=require('fs');
const p='D:/Ai/A2UI/demo/src/App.tsx';
let s=fs.readFileSync(p,'utf8');
if(!s.includes('hmiCatalog')){
  s=s.replace("import {renderMarkdown} from '@a2ui/markdown-it';","import {renderMarkdown} from '@a2ui/markdown-it';\nimport {hmiCatalog} from './hmi/hmi-catalog';");
  s=s.replace('new MessageProcessor<ReactCatalogComponent>([basicCatalog], action => {','new MessageProcessor<ReactCatalogComponent>([basicCatalog, hmiCatalog], action => {');
  fs.writeFileSync(p,s,'utf8');
  console.log('patched App.tsx');
} else console.log('already patched');
