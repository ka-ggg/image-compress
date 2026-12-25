# 图片压缩 / 格式转换

免费在线图片压缩与格式转换小工具：批量把 JPG / PNG / WebP 互转，支持 iPhone **HEIC** 照片在浏览器本地解码，可调质量、限制最大边长，或压到指定 KB **范围**（上限 + 下限，适合报名照、护照、附件限大小等场景）。

**在线使用：https://ka-ggg.github.io/image-compress/**

## 特点

- 纯浏览器本地处理，图片不上传服务器，免注册打开即用；支持拖拽、点击选择、粘贴图片
- **场景预设**：报名照 ≤200KB / 国考·护照照 20–100KB / 网页配图（WebP 1600px）/ 邮件·表单附件 ≤1MB
- **智能目标体积**：上限留约 3% 余量（200KB 在 1000 与 1024 进制下都不超）；JPG/WebP 先二分质量找「不超上限的最高质量」，仍超限才逐步缩小尺寸并写明最终尺寸；支持最小 KB 下限（国考/护照不能太小）
- **HEIC 输入**：浏览器能原生解码时用原生；否则按需加载约 1MB 的本地解码器（`vendor/heic/`），照片仍不上传
- **HEIC / WebP 编码修复**：Safari 的 Canvas 不能原生编码 WebP（会静默回退成 PNG）。本工具先探测编码能力并校验输出的真实格式；不能原生编码时按需加载约 0.3MB 的本地 WebP 编码器（`vendor/webp/`），不会产出「扩展名 .webp、内容却是 PNG」的坏文件
- **EXIF 方向与隐私**：按 EXIF 方向自动转正（手机竖拍不躺倒）；Canvas 重编码去掉定位、设备等 EXIF 元数据
- **画布像素上限守卫**：输出面积超过约 1677 万像素（iOS Safari 画布上限）时自动等比缩小并提示
- **对比预览**：处理后可左右拖动滑杆对比原图与压缩后画质
- 批量处理，逐张对比压缩前后体积与尺寸，可单张下载或打包 ZIP（重名自动加序号，不覆盖）；核心为原生 JS（Canvas 编码），HEIC/WebP 回退解码器按需懒加载（见上），**首屏不加载任何第三方脚本**

## 隐私

纯前端本地处理，图片不上传服务器，页面不加载第三方统计脚本（GoatCounter 接入点默认关闭，见 `ANALYTICS.md`）；关掉页面图片即消失。
（同系列的表格清洗在线版不同：文件会上传到服务器内存中处理。）

## 评估与取舍（2026-12-25）

### HEIC 输入：已上线（懒加载）
- 竞品：TinyPNG / iLoveIMG 免费支持 HEIC 但要上传服务器；纯本地的 Squoosh 不支持 HEIC（许可证原因）。本地 HEIC→JPG 是空档，也是「heic 转 jpg」的明确搜索意图（出处见 PR 与 `升级商业分析-2026-12-25.md`）。
- 实现：`vendor/heic/`（`@discourse/heic@1.0.0` 的 WASM 解码器）。体积：`heic_dec.wasm` 959,554 B + `heic_dec.js` 60,964 B（约 1.02 MB 未压缩），**只在选中 HEIC 且浏览器不能原生解码时加载**，首屏零影响。
- 性能（Chromium 156 headless，localhost，2026-12-25 实测）：1440×960 HEIC 首次解码（含 WASM 加载）约 124–386 ms。
- 许可证注意：npm 包声明 Apache-2.0，但解码器内部基于 libheif / libde265（LGPL-3.0），详见 `vendor/heic/NOTICE.md`。若再分发需复核 LGPL 义务。
- 局限：HEIC 动图/多图序列只取首帧；损坏或非标准 HEIC 会给出失败原因。

### AVIF 输出：评估后不做（输入可用）
- 浏览器能显示 AVIF（约 93–96% 支持）但**没有浏览器能用 canvas 原生编码 AVIF**，要额外引入约 3.3MB WASM 编码器，1.44MP 照片编码约 3.6 秒。
- 目标用户是报名交图、微信发图、做 PPT 的人，AVIF 发出去对方大概率打不开；会要 AVIF 的是站长，站长已有 TinyPNG/Squoosh。投入（体积+速度）与收益不成比例，市场核查后砍掉。
- 输入侧：浏览器支持时可直接把 AVIF 当输入转 JPG/PNG/WebP。

## 说明

转 JPG 时透明背景填白色；PNG 为无损格式，照片转 PNG 体积通常变大。报名照限大小时可把目标大小设为上限以内（如教资照片官方要求 JPG、不大于 200KB），但本工具只调整格式与体积，不保证报名审核通过，规格以报考省份公告为准。

## 本地运行

直接用浏览器打开 `index.html` 即可（HEIC/WebP 懒加载通过 `file://` 可能受浏览器模块跨域限制，建议起本地 HTTP 服务，如 `python3 -m http.server`）。核心逻辑在 `core.js`，自测：

```bash
node tests/core.test.js
```

浏览器 E2E（Chromium + puppeteer-core）：

```bash
python3 tests/make_fixtures.py /tmp/ic-fixtures   # 需要 Pillow；可再把公开 HEIC 样张放到 /tmp/ic-fixtures/heic-sample.heic
NODE_PATH=/path/to/node_modules node tests/browser.e2e.js
```

可用环境变量：`BASE_URL`、`FIXTURES`（测试图片目录，含 `heic-sample.heic` 时跑 HEIC 用例）、`CHROME_BIN`、`EVIDENCE_DIR`。

## 作者说明

作者是一名高二在读学生，负责提需求与验收；本工具主要由 AI（Muse）协助完成，在此致谢。同系列还有[表格清洗](https://ka-ggg.github.io/table-cleaner/)、[表格拆分/合并](https://ka-ggg.github.io/table-split-merge/)、[证件照换底色](https://ka-ggg.github.io/id-photo-bg/)与[批量加水印](https://ka-ggg.github.io/image-watermark/)。

MIT License（第三方解码器许可证见 `vendor/*/NOTICE.md`）

## 同系列微工具

- [表格清洗](https://ka-ggg.github.io/table-cleaner/)
- [表格拆分/合并](https://ka-ggg.github.io/table-split-merge/)
- [证件照换底色](https://ka-ggg.github.io/id-photo-bg/)
- [批量加水印](https://ka-ggg.github.io/image-watermark/)
