const fs=require('fs');
const p='C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json';
const j=JSON.parse(fs.readFileSync(p,'utf8'));
const target='AZX_gkKcdX2CtZUXG5Pgi';
function walk(n,chain){
  chain=chain.concat([n]);
  if(n.do_objectID===target){
    for(const c of chain){
      const s=c.style||{};
      console.log(c._class, JSON.stringify(c.name), 'frame', c.frame&&`${c.frame.x},${c.frame.y},${c.frame.width},${c.frame.height}`, 'visible', c.isVisible, 'blend', s.contextSettings&&s.contextSettings.blendMode, 'opacity', s.contextSettings&&s.contextSettings.opacity, 'border', JSON.stringify((s.borders||[]).map(b=>({fill:b.fillType,thick:b.thickness,pos:b.position}))));
    }
    return true;
  }
  for(const c of n.layers||[]) if(walk(c,chain)) return true;
  return false;
}
j.layers.forEach(l=>walk(l,[]));
