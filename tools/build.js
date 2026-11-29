'use strict';
const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const baseExe = path.join(distDir, '_base.exe');
const finalExe = path.join(distDir, 'kitten4.exe');

if (!fs.existsSync(distDir)) fs.mkdirSync(distDir, { recursive: true });
if (fs.existsSync(baseExe)) fs.unlinkSync(baseExe);

console.log('==> pkg 打包基础程序');
execSync(`npx pkg . --targets node18-win-x64 --output "${baseExe}"`, {
  cwd: root,
  stdio: 'inherit',
  shell: true,
});

console.log('==> 追加内置资源');
execFileSync(process.execPath, [path.join(__dirname, 'build-single.js'), baseExe, path.join(root, 'web')], {
  cwd: root,
  stdio: 'inherit',
});

if (fs.existsSync(finalExe)) fs.unlinkSync(finalExe);
fs.renameSync(baseExe, finalExe);
console.log('==> 完成:', finalExe, (fs.statSync(finalExe).size / 1048576).toFixed(1) + ' MB');
