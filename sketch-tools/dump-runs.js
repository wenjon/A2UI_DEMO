const fs=require('fs');
const p='C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json';
const j=JSON.parse(fs.readFileSync(p,'utf8'));
let found=[];
function walk(n){ if(n._class==='text' && (n.name==='268 米后'||n.name==='20'||n.name==='公里'||n.name==='36'||n.name==='分钟')) found.push(n); for(const c of n.layers||[])walk(c);}
j.layers.forEach(walk);
for(const n of found){
  console.log('---',n.name, JSON.stringify(n.frame));
  const s=n.attributedString||{};
  console.log('string:',JSON.stringify(s.string));
  (s.attributes||[]).forEach((run,i)=>{
    const a=run.attributes||{};
    const f=(a.MSAttributedStringFontAttribute||{}).attributes||{};
    const c=a.MSAttributedStringColorAttribute||{};
    console.log(i, JSON.stringify(run.location), JSON.stringify(run.length), 'font',f.name,f.size,'color',c.red,c.green,c.blue,c.alpha);
  });
}
