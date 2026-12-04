const fs=require('fs');
const p='D:/Ai/A2UI/demo/public/examples/manifest.json';
const list=JSON.parse(fs.readFileSync(p,'utf8'));
const add=[
 {file:'40_hmi-navigation.json',name:'HMI 导航中（部件组装·3D）',description:'导航中 3D：导航卡 / 路线条 / 时速表 / 状态栏 / 按钮组 / 缩放 / 进度条 / 车控栏全部由拆解部件 + 活文字 + 热区拼出；不点名覆盖物，地图层由渲染层按变体自铺。'},
 {file:'41_hmi-navigation-2d.json',name:'HMI 导航中（部件组装·2D）',description:'同一份需求的 2D 变体：部件、活文字与热区的签名和 3D 版一致（热区 20 个），不点名覆盖物，地图层由渲染层自铺 7 个 2D 覆盖物（含停车场 / 万达广场 / 山河花园三张徽章）。'},
];
for(const item of add){ if(!list.some(x=>x.file===item.file)) list.push(item); }
fs.writeFileSync(p, JSON.stringify(list,null,2)+'\n','utf8');
console.log('manifest entries:',list.length);
