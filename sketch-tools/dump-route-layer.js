const fs=require('fs');
const p='C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json';
const j=JSON.parse(fs.readFileSync(p,'utf8'));
let hit=null;
function walk(n){ if(!hit && n.name==='Subtract' && n.style && n.style.fills && n.style.fills.some(f=>f.gradient)) hit=n; for(const c of n.layers||[])walk(c);}
j.layers.forEach(walk);
console.log(JSON.stringify({name:hit.name,frame:hit.frame,isVisible:hit.isVisible,opacity:hit.style.contextSettings,blendMode:hit.style.contextSettings&&hit.style.contextSettings.blendMode,gradient:hit.style.fills.find(f=>f.gradient).gradient},null,2));
