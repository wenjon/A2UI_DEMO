const fs=require('fs');
const j=JSON.parse(fs.readFileSync('C:/Users/Administrator/AppData/Local/Temp/hmi-demo-c4d2d9c5321346db8bc489ac20b9ba79/pages/ug7GOK8to56aCa5Zb1djD.json','utf8'));
const out=[];
function walk(l,path){
  if(l._class==='text'){
    const a=l.style.textStyle.encodedAttributes;
    const f=a.MSAttributedStringFontAttribute.attributes;
    const c=a.MSAttributedStringColorAttribute;
    out.push({p:path+'/'+l.name,s:(l.attributedString.string||'').replace(/\n/g,'\\n'),f:f.name,sz:f.size,c:[c.red,c.green,c.blue,c.alpha].map(x=>+x.toFixed(2)),al:a.paragraphStyle&&a.paragraphStyle.alignment,lh:a.paragraphStyle&&a.paragraphStyle.maximumLineHeight,va:a.textStyleVerticalAlignmentKey,frame:l.frame,runs:l.attributedString.attributes.length});
  }
  for(const c of l.layers||[]) walk(c,path+'/'+l.name);
}
j.layers.forEach(l=>walk(l,''));
console.log(JSON.stringify(out,null,1));
