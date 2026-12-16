const fs = require('fs');
const path = require('path');
const content = JSON.parse(fs.readFileSync(path.join('data', 'content.json'), 'utf8'));

console.log('=== CONTENT STRUCTURE ===');
console.log('Keys:', Object.keys(content));

const regions = ['id', 'us', 'cn'];
for (const region of regions) {
  console.log('\n--- Region: ' + region + ' ---');
  for (const key of ['berita', 'komunitas', 'artikel', 'cars', 'motors', 'spklu', 'bengkel']) {
    if (content[key]) {
      const regionItems = content[key].filter(function(item) { return item.wilayah === region; });
      console.log('  ' + key + ': ' + regionItems.length + ' items');
      if (regionItems.length > 0) {
        console.log('    First: ' + JSON.stringify(regionItems[0]).substring(0, 200));
      }
    }
  }
}