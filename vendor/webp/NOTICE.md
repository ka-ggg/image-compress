# Third-party: WebP encoder (@jsquash/webp 1.5.0)

- 文件：`encode.js`（由 `@jsquash/webp@1.5.0` 的 `encode.js` 改写：只保留非 SIMD 编码器，去掉 `wasm-feature-detect` 依赖）、`meta.js`、`utils.js`、`codec/enc/webp_enc.js`、`codec/enc/webp_enc.wasm`、`LICENSE`、`LICENSE.codec.md`。
- 来源：npm 包 `@jsquash/webp@1.5.0`（https://github.com/jamsinclair/jSquash，源自 GoogleChromeLabs/squoosh）。jSquash 胶水代码 Apache-2.0（`LICENSE`）；libwebp 编解码器见 `LICENSE.codec.md`（BSD-3-Clause，Google Inc.）。
- 只在浏览器不能原生编码 WebP（如 Safari 的 canvas 不支持 `image/webp` 输出）且用户选择 WebP 输出时按需加载。
- 体积：`webp_enc.wasm` 281,261 B + `webp_enc.js` 38,665 B（约 0.32 MB 未压缩，gzip/brotli 后约 0.12 MB）。
- 实测（2026-12-25，Chromium 156 headless，localhost）：400×300 纯色渐变 WebP 编码（含首次 WASM 初始化）约 66 ms，输出以 `RIFF....WEBP` 开头。
