const fs=require('fs');
const p='C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json';
const j=JSON.parse(fs.readFileSync(p,'utf8'));
const hex=c=>'#'+[c.red,c.green,c.blue].map(v=>Math.round((v||0)*255).toString(16).padStart(2,'0')).join('');
function walk(n,path){
  for(const f of (n.style&&n.style.fills)||[]){
    if(f.fillType===1&&f.gradient){
      const g=f.gradient;
      console.log('LAYER',JSON.stringify(n.name),'frame',JSON.stringify(n.frame),'opacity',f.contextSettings&&f.contextSettings.opacity);
      console.log('  stops',(g.stops||[]).map(s=>`${s.position}:${hex(s.color)}@${s.color.alpha}`).join(' '));
    }
  }
  for(const c of n.layers||[]) walk(c,path+'/'+n.name);
}
j.layers.forEach(l=>walk(l,l.name));
