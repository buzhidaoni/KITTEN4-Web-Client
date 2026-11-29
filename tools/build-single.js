'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const exePath = process.argv[2];
const webDir = process.argv[3];
if (!exePath || !webDir) {
  console.error('usage: node tools/build-single.js <exe> <webDir>');
  process.exit(1);
}

const MAGIC = 0x3157344b;

function walk(dir, base, out) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, base, out);
    else if (st.isFile()) out.push({ full, rel: path.relative(base, full).replace(/\\/g, '/') });
  }
}

const files = [];
walk(webDir, webDir, files);
console.log('files:', files.length);

const chunks = [];
const head = Buffer.alloc(4);
head.writeUInt32LE(files.length, 0);
chunks.push(head);

let total = 0;
for (const f of files) {
  const data = fs.readFileSync(f.full);
  const nameBuf = Buffer.from(f.rel, 'utf8');
  const meta = Buffer.alloc(2 + nameBuf.length + 4);
  meta.writeUInt16LE(nameBuf.length, 0);
  nameBuf.copy(meta, 2);
  meta.writeUInt32LE(data.length, 2 + nameBuf.length);
  chunks.push(meta, data);
  total += data.length;
}
console.log('raw bytes:', (total / 1048576).toFixed(1), 'MB');

const raw = Buffer.concat(chunks);
const gz = zlib.gzipSync(raw, { level: 9 });
console.log('gz bytes:', (gz.length / 1048576).toFixed(1), 'MB');

const tail = Buffer.alloc(12);
tail.writeBigUInt64LE(BigInt(gz.length), 0);
tail.writeUInt32LE(MAGIC, 8);

fs.appendFileSync(exePath, Buffer.concat([gz, tail]));
const size = fs.statSync(exePath).size;
console.log('exe total:', (size / 1048576).toFixed(1), 'MB');
