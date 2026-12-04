const fs = require('fs');
const dir = 'D:/Ai/A2UI/inventory/hmi-demo';
for (const f of fs.readdirSync(dir)) {
  if (f.startsWith('_')) { fs.unlinkSync(dir + '/' + f); console.log('removed', f); }
}
