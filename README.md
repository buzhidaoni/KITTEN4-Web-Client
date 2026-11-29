# KITTEN4 Web Client（KITTEN4 Web网页客户端）

一个可完全离线运行的 Kitten4 图形化编程编辑器本地客户端。编辑器页面、素材、音效、排行榜头像与本地服务均内置在单个可执行文件中，运行时不访问任何外部网络。

项目地址：https://github.com/buzhidaoni/KITTEN4-Web-Client

## 功能

- 单文件运行：`kitten4.exe` 内置编辑器页面、素材库、音效和本地服务器，双击即可使用。
- 完全离线：运行时外部网络请求为 0；外链资源会映射到内置资源，外链跳转与请求会被拦截。
- 保留作品导入/导出、积木编辑、角色/背景、素材库、声音、搜索框、作品名框、MIDI 音乐入口与原版搜索布局。
- 积木实验室保留：物理、MIDI 音乐、云变量、云列表、视频、高级工具、AR。云变量/云列表需从“扩展积木”添加。
- 云变量/云列表为本地内存语义：开始 → 改值 → 停止 → 再开始仍保留；刷新页面或切换作品后恢复初始值。
- 原版加载动画与跟随主题的进度条；排行榜固定显示 `Test Account`，头像使用内置资源；外链音效映射到内置素材。
- 顶栏作品名右侧提供 GitHub 图标，点击在新页面打开项目仓库。

## 运行

方式一：直接双击 `dist/kitten4.exe`，然后在浏览器打开：

```
http://127.0.0.1:19234/
```

程序不会自动打开系统浏览器。关闭命令行窗口即停止服务。

命令行参数：

```
kitten4.exe --log-api    仅打印接口请求
kitten4.exe --quiet      关闭请求日志
```

方式二：使用 Node.js 运行源码（需要 Node 18+）：

```
npm install
npm start
```

默认端口为 `19234`，可通过环境变量 `KITTEN_PORT` 修改：

```
KITTEN_PORT=19234 npm start
```

## 构建单文件 EXE

```
npm run build
```

构建脚本会先使用 `pkg` 生成基础程序，再把 `web/` 目录内的全部资源追加到 EXE 末尾。最终产物为 `dist/kitten4.exe`。

## 目录结构

```
server.js                本地 HTTP 服务与离线资源映射
web/index.html           编辑器入口页面
web/k4-local-patch.js    前端离线补丁（外链拦截、UI 调整、本地云数据语义等）
web/k4-local-patch.css   前端补丁样式
web/offline/             内置头像与占位图
web/asset/               加载动画等资源
web/build/               备用打包资源
tools/build.js           单文件构建入口
tools/build-single.js    把 web/ 资源追加到 EXE
dist/kitten4.exe         最终单文件程序
dist/使用说明.txt        使用说明
```

## 说明

本项目基于 Kitten4 编辑器页面制作，仅用于本地离线使用与学习研究。保留的原始前端资源版权归其原作者所有。
