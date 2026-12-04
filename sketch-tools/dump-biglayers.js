const fs=require('fs');
const p='C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json';
const j=JSON.parse(fs.readFileSync(p,'utf8'));
const hex=c=>'#'+[c.red,c.green,c.blue].map(v=>Math.round((v||0)*255).toString(16).padStart(2,'0')).join('');
function walk(n,parent,idx){
  const f=n.frame||{};
  if(f.width>500 && f.height>600){
    const fills=((n.style&&n.style.fills)||[]).map(x=>({t:x.fillType,c:x.color&&hex(x.color),a:x.color&&x.color.alpha,g:x.gradient&&x.gradient.stops.map(s=>s.position+':'+hex(s.color)).join(',')}));
    console.log((parent?parent.name:'ROOT'),'#',idx, JSON.stringify(n.name), `${f.x},${f.y},${f.width.toFixed(0)}x${f.height.toFixed(0)}`, JSON.stringify(fills), 'visible', n.isVisible);
  }
  (n.layers||[]).forEach((c,i)=>walk(c,n,i));
}
j.layers.forEach((l,i)=>walk(l,null,i));
