const fs=require('fs');
const j=JSON.parse(fs.readFileSync('C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json','utf8'));
function sum(l){return {name:l.name,cls:l._class,frame:l.frame,opacity:l.style&&l.style.contextSettings&&l.style.contextSettings.opacity,blur:l.style&&l.style.blur,borders:l.style&&l.style.borders,fills:l.style&&l.style.fills&&l.style.fills.map(f=>({t:f.fillType,c:f.color&&[f.color.red,f.color.green,f.color.blue,f.color.alpha],g:f.gradient&&f.gradient.gradientType,img:f.image&&f.image._ref})),shadows:l.style&&l.style.shadows,inner:l.style&&l.style.innerShadows};}
function walk(l,p){ if(/Group 35217|Group 35355|Group 35211/.test(p) && l._class!=='text'){ const s=sum(l); if((s.fills&&s.fills.length)||s.blur||s.shadows) console.log(p+'/'+l.name, JSON.stringify(s).slice(0,700));} for(const c of l.layers||[]) walk(c,p+'/'+l.name); }
j.layers.slice(0,1).forEach(l=>walk(l,''));
