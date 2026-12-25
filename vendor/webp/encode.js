/* Modified from @jsquash/webp 1.5.0 (Apache-2.0): non-SIMD encoder only, no wasm-feature-detect dependency. */
import { defaultOptions } from './meta.js';
import { initEmscriptenModule } from './utils.js';
let emscriptenModule;
export async function init(module, moduleOptionOverrides) {
  const webpEncoder = await import('./codec/enc/webp_enc.js');
  emscriptenModule = initEmscriptenModule(webpEncoder.default, module, moduleOptionOverrides);
  return emscriptenModule;
}
export default async function encode(data, options = {}) {
  if (!emscriptenModule) emscriptenModule = init();
  const _options = { ...defaultOptions, ...options };
  const module = await emscriptenModule;
  const result = module.encode(data.data, data.width, data.height, _options);
  if (!result) throw new Error('Encoding error.');
  return result.buffer;
}
