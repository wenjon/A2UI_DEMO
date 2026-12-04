const fs=require('fs');
const p='C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json';
const j=JSON.parse(fs.readFileSync(p,'utf8'));
function walk(n){ if(n.name==='Subtract' && n.frame.width>500){ console.log(JSON.stringify({id:n.do_objectID,frame:n.frame,isVisible:n.isVisible,style:n.style.contextSettings,gradient:n.style.fills.find(f=>f.gradient).gradient},null,2)); } for(const c of n.layers||[])walk(c);}
j.layers.forEach(walk);
