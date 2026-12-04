const fs=require('fs');
const sharp=require('sharp');
(async()=>{
  const p='D:\\Ai\\A2UI\\inventory\\hmi-demo\\svg\\map\\route-path-3d.svg';
  const svg=fs.readFileSync(p,'utf8');
  await sharp(Buffer.from(svg),{density:96}).resize(1112,1272,{fit:'fill'}).png({compressionLevel:9}).toFile('D:\\Ai\\A2UI\\inventory\\hmi-demo\\png\\map\\route-path-3d.png');
  console.log('ok');
})();
