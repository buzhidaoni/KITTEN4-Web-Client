'use strict';
const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const webDir = path.join(root, 'web');

if (!fs.existsSync(distDir)) fs.mkdirSync(distDir, { recursive: true });

function build(target, outputName) {
  const base = path.join(distDir, '_base_' + outputName);
  const final = path.join(distDir, outputName);
  if (fs.existsSync(base)) fs.unlinkSync(base);

  console.log('==> pkg 打包基础程序: ' + target);
  execSync('npx pkg . --targets ' + target + ' --output "' + base + '"', {
    cwd: root,
    stdio: 'inherit',
    shell: true,
  });

  console.log('==> 追加内置资源: ' + outputName);
  execFileSync(process.execPath, [path.join(__dirname, 'build-single.js'), base, webDir], {
    cwd: root,
    stdio: 'inherit',
  });

  if (fs.existsSync(final)) fs.unlinkSync(final);
  fs.renameSync(base, final);
  console.log('==> 完成: ' + final + ' ' + (fs.statSync(final).size / 1048576).toFixed(1) + ' MB');
}

build('node18-win-x64', 'kitten4.exe');
build('node18-linux-x64', 'kitten4-linux');
console.log('==> 全部构建完成');
