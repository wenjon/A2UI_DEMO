const fs=require('fs');
const j=JSON.parse(fs.readFileSync('C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json','utf8'));
function walk(l,p){ if(l._class==='polygon'){console.log(p+'/'+l.name, JSON.stringify(l).slice(0,900));} for(const c of l.layers||[]) walk(c,p+'/'+l.name); }
j.layers.forEach(l=>walk(l,''));
