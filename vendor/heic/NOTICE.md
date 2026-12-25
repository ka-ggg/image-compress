# Third-party: HEIC decoder (@discourse/heic 1.0.0)

- 文件：`decode.js`、`meta.js`、`utils.js`、`index.js`、`codec/dec/heic_dec.js`、`codec/dec/heic_dec.wasm`、`LICENSE`，取自 npm 包 `@discourse/heic@1.0.0`（2026-12-25 获取；仓库 `github:discourse/jSquash`，源自 Jamie Sinclair 的 jSquash）。包内声明许可证为 Apache-2.0（见 `LICENSE`）。
- 该 WASM 解码器基于 **libheif**（https://github.com/strukturag/libheif）与 **libde265**（https://github.com/strukturag/libde265），二者许可证为 **LGPL-3.0**；npm 包未随附这两份 LGPL 文本，对外再分发前请复核其 LGPL-3.0 义务（源码链接见上）。
- 只在选中 `.heic/.heif` 文件且浏览器不能原生解码时按需加载，不上传任何文件。
- 实测（2026-12-25，Chromium 156 headless，localhost）：`heic_dec.wasm` 959,554 B + `heic_dec.js` 60,964 B（约 1.02 MB 未压缩）；1440×960 样张首次解码（含 WASM 加载）约 124–386 ms。
