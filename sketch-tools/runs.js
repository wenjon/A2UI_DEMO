const fs=require('fs');
const j=JSON.parse(fs.readFileSync('C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json','utf8'));
function walk(l){ if(l._class==='text' && (l.name==='268 米后'||l.name==='38º')){console.log(JSON.stringify(l.attributedString,null,1));} for(const c of l.layers||[]) walk(c); }
j.layers.forEach(walk);
