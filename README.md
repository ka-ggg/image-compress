# 图片压缩 / 格式转换

免费在线图片压缩与格式转换小工具：批量把 JPG / PNG / WebP 互转，可调质量、限制最大边长，或压到指定 KB 以内（适合报名照、附件限大小等场景）。

**在线使用：https://ka-ggg.github.io/image-compress/**

## 特点

- 纯浏览器本地处理，图片不上传服务器，免注册打开即用；支持拖拽、点击选择、粘贴图片
- 批量处理，逐张对比压缩前后体积与尺寸，可单张下载或打包 ZIP
- 目标大小模式：自动二分调整质量逼近上限，仍超限时自动缩小尺寸
- 零依赖原生 JS（Canvas 编码），单页即可运行

## 隐私

纯前端本地处理，图片不上传服务器，页面不加载第三方统计脚本；关掉页面图片即消失。
（同系列的表格清洗在线版不同：文件会上传到服务器内存中处理。）

## 说明

转 JPG 时透明背景填白色；PNG 为无损格式，照片转 PNG 体积通常变大。
报名照限大小时可把目标大小设为上限以内（如教资照片官方要求 JPG、不大于 200KB），但本工具只调整格式与体积，不保证报名审核通过，规格以报考省份公告为准。

## 本地运行

直接用浏览器打开 `index.html` 即可。核心逻辑在 `core.js`，自测：`node tests/core.test.js`。

## 作者说明

作者是一名高二在读学生，负责提需求与验收；本工具主要由 AI（Muse）协助完成，在此致谢。同系列还有[表格清洗](https://ka-ggg.github.io/table-cleaner/)、[表格拆分/合并](https://ka-ggg.github.io/table-split-merge/)与[证件照换底色](https://ka-ggg.github.io/id-photo-bg/)。

MIT License

## 同系列微工具

- [表格清洗](https://ka-ggg.github.io/table-cleaner/)
- [表格拆分/合并](https://ka-ggg.github.io/table-split-merge/)
- [证件照换底色](https://ka-ggg.github.io/id-photo-bg/)
