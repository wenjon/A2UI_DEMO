const fs=require('fs');
const p='D:/Ai/A2UI/sketch-tools/export-assets.js';
let s=fs.readFileSync(p,'utf8');
const anchor="  { id: 'vmutIeeERU_emMvPSx_Ip', out: 'speedometer-2d', group: 'components', kind: 'gauge' },";
if(!s.includes('text-free plates')){
  if(!s.includes(anchor)) throw new Error('anchor missing');
  s=s.replace(anchor, anchor+`
  { id: '__PLACEHOLDER__', out: '__placeholder__' },`.replace(/\n  \{ id: '__PLACEHOLDER__'.*$/,'')+`
  { id: 'N0sOgILIhqnJr-Yi-XUBD', out: 'nav-instruction-card-3d-plate', group: 'plates', kind: 'panel', hideText: true },
  { id: 'ZglkkMjh_D6KNoOGp8o-J', out: 'nav-instruction-card-2d-plate', group: 'plates', kind: 'panel', hideText: true },
  { id: 'dI-6cEFI2iNEatfpStvtd', out: 'route-info-bar-3d-plate', group: 'plates', kind: 'panel', hideText: true },
  { id: 'jzzFZKstn_5S-e5r5oYQw', out: 'route-info-bar-2d-plate', group: 'plates', kind: 'panel', hideText: true },
  { id: 'O55CBQEyJRIux8iZotDpg', out: 'speedometer-3d-plate', group: 'plates', kind: 'gauge', hideText: true },
  { id: 'vmutIeeERU_emMvPSx_Ip', out: 'speedometer-2d-plate', group: 'plates', kind: 'gauge', hideText: true },`);
}
const anchor2='    const { layer, artboard, abs } = entry;';
if(!s.includes('hideText(layer)')){
  if(!s.includes(anchor2)) throw new Error('anchor2 missing');
  s=s.replace(anchor2, anchor2+`
    if (item.hideText) {
      const hideText = node => {
        if (node._class === 'text') node.isVisible = false;
        for (const child of node.layers || []) hideText(child);
      };
      hideText(layer);
    }`);
}
fs.writeFileSync(p,s,'utf8');
console.log('ok');
