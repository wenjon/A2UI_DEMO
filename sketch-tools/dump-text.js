const fs=require('fs');
const p='C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json';
const j=JSON.parse(fs.readFileSync(p,'utf8'));
const byId=new Map();
function walk(n){byId.set(n.do_objectID,n);for(const c of n.layers||[])walk(c);}
j.layers.forEach(walk);
const roots=['N0sOgILIhqnJr-Yi-XUBD','ZglkkMjh_D6KNoOGp8o-J','dI-6cEFI2iNEatfpStvtd','jzzFZKstn_5S-e5r5oYQw','O55CBQEyJRIux8iZotDpg','vmutIeeERU_emMvPSx_Ip'];
function walkRel(n,ox,oy,out,depth){
  const x=ox+n.frame.x, y=oy+n.frame.y;
  if(n._class==='text'){
    const s=n.attributedString||{};
    const a=(s.attributes&&s.attributes[0]&&s.attributes[0].attributes)||{};
    const f=a.MSAttributedStringFontAttribute&&a.MSAttributedStringFontAttribute.attributes||{};
    const c=a.MSAttributedStringColorAttribute||{};
    out.push({name:n.name,text:s.string,x:+x.toFixed(2),y:+y.toFixed(2),w:+n.frame.width.toFixed(2),h:+n.frame.height.toFixed(2),
      font:f.name,size:f.size,align:a.paragraphStyle&&a.paragraphStyle.alignment,
      color:`rgba(${Math.round((c.red||0)*255)},${Math.round((c.green||0)*255)},${Math.round((c.blue||0)*255)},${c.alpha===undefined?1:+c.alpha.toFixed(3)})`});
  }
  for(const ch of n.layers||[]) walkRel(ch,x,y,out,depth+1);
}
for(const id of roots){
  const r=byId.get(id); if(!r){console.log('missing',id);continue}
  const out=[]; walkRel(r,0,0,out,0);
  console.log('=== '+r.name+' '+id+' '+r.frame.width+'x'+r.frame.height);
  for(const t of out) console.log(JSON.stringify(t));
}
