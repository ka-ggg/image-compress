const assert = require('assert');
const c = require('../core.js');

assert.strictEqual(c.formatBytes(500), '500 B');
assert.strictEqual(c.formatBytes(2048), '2.0 KB');
assert.strictEqual(c.formatBytes(3 * 1024 * 1024), '3.00 MB');
assert.deepStrictEqual(c.targetDims(4000, 3000, 1920), { width: 1920, height: 1440 });
assert.deepStrictEqual(c.targetDims(800, 600, 1920), { width: 800, height: 600 }); // 不放大
assert.deepStrictEqual(c.targetDims(800, 600, 0), { width: 800, height: 600 });
assert.strictEqual(c.outputName('照片 1.PNG', 'webp'), '照片 1-compressed.webp');
assert.strictEqual(c.outputName('a.jpeg', 'jpeg'), 'a-compressed.jpg');
assert.strictEqual(c.savingsPct(1000, 250), 75);
assert.strictEqual(c.savingsPct(1000, 1200), -20);
// crc32 已知向量 "123456789" -> 0xCBF43926
assert.strictEqual(c.crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
const nq = c.nextQuality(0.1, 0.95, 500000, 200000);
assert.ok(nq && nq.quality < 0.95 && nq.hi < 0.95);
assert.strictEqual(c.nextQuality(0.5, 0.51, 1, 2), null);

// ===== 新增功能测试（先写失败测试） =====

// 画布像素上限守卫（iOS 约 1677 万像素）
assert.strictEqual(typeof c.fitCanvasLimit, 'function', 'fitCanvasLimit 应存在');
const fl = c.fitCanvasLimit(6000, 4000);
assert.strictEqual(fl.scaled, true);
assert.ok(fl.width * fl.height <= 16777216, '面积不超过上限: ' + fl.width * fl.height);
assert.ok(Math.abs(fl.width / fl.height - 1.5) < 0.01, '保持宽高比');
const fl2 = c.fitCanvasLimit(1920, 1080);
assert.deepStrictEqual(fl2, { width: 1920, height: 1080, scaled: false });
const fl3 = c.fitCanvasLimit(1, 1);
assert.strictEqual(fl3.scaled, false);
assert.ok(c.fitCanvasLimit(6000, 4000, 1000000).width * c.fitCanvasLimit(6000, 4000, 1000000).height <= 1000000);

// KB 预算（1000/1024 进制都安全的余量 + 下限）
assert.strictEqual(typeof c.kbBudget, 'function', 'kbBudget 应存在');
const b1 = c.kbBudget(200, 0);
assert.strictEqual(b1.maxBytes, Math.floor(200 * 1024 * 0.97));
assert.ok(b1.maxBytes <= 200 * 1000, '按 1000 进制也不超 200KB');
assert.strictEqual(b1.minBytes, 0);
assert.strictEqual(b1.conflict, false);
const b2 = c.kbBudget(0, 20);
assert.strictEqual(b2.maxBytes, 0);
assert.strictEqual(b2.minBytes, 20 * 1024);
const b3 = c.kbBudget(100, 20);
assert.strictEqual(b3.minBytes, 20 * 1024);
assert.ok(b3.maxBytes >= b3.minBytes && !b3.conflict);
assert.strictEqual(c.kbBudget(20, 20).conflict, true, '下限>=上限应报冲突');
assert.strictEqual(c.kbBudget(10, 20).conflict, true);

// nextQuality 修正版：按测量结果收缩区间
const nq1 = c.nextQuality(0.1, 0.95, 500000, 200000);
assert.ok(nq1 && nq1.hi === (0.1 + 0.95) / 2 && nq1.quality > nq1.lo && nq1.quality < nq1.hi);
const nq2 = c.nextQuality(0.5, 0.6, 100, 200000);
assert.ok(nq2 && nq2.lo === 0.55 && nq2.hi === 0.6);
assert.strictEqual(c.nextQuality(0.5, 0.51, 1, 2), null);

// 文件名去重
assert.strictEqual(typeof c.dedupeNames, 'function', 'dedupeNames 应存在');
assert.deepStrictEqual(c.dedupeNames(['x.jpg', 'x.jpg', 'y.jpg', 'x.jpg']),
  ['x.jpg', 'x-2.jpg', 'y.jpg', 'x-3.jpg']);

// 输出格式校验（防止 Safari PNG-in-WebP / 扩展名与内容不符）
assert.strictEqual(typeof c.sniffImageMime, 'function', 'sniffImageMime 应存在');
assert.strictEqual(c.sniffImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
assert.strictEqual(c.sniffImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png');
assert.strictEqual(c.sniffImageMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), 'image/webp');
assert.strictEqual(c.sniffImageMime(new Uint8Array([1, 2, 3])), '');

// 场景预设
assert.ok(Array.isArray(c.PRESETS), 'PRESETS 应为数组');
const presets = c.PRESETS;
assert.ok(Array.isArray(presets) && presets.length >= 3, '至少 3 个预设');
presets.forEach(p => {
  assert.ok(p.key && p.label && c.FORMATS[p.format], '预设字段完整: ' + JSON.stringify(p));
  assert.ok(p.quality >= 0 && p.quality <= 100);
  assert.ok(p.maxSide >= 0);
  assert.ok(p.targetKB >= 0 && p.minKB >= 0);
});
const idp = presets.find(p => p.targetKB === 200);
assert.ok(idp, '应有报名照 ≤200KB 预设');
assert.strictEqual(idp.format, 'jpeg');
assert.strictEqual(idp.maxSide, 0);

// 质量二分搜索（用可预测的假测量函数验证）
const { searchQuality } = c;
(async () => {
  assert.strictEqual(typeof searchQuality, 'function', 'searchQuality 应存在');
  const linear = q => Math.round(q * 1000);
  // 最高质量且 ≤ 上限
  const r1 = await searchQuality(async q => linear(q), { quality: 0.9, maxBytes: 500 });
  assert.ok(r1.size <= 500 && !r1.over, '应找到不超上限的质量');
  assert.ok(r1.quality >= 0.47 && r1.quality <= 0.5, '质量应逼近 0.5，实际 ' + r1.quality);
  assert.ok(r1.attempts <= 12, '尝试次数应有界: ' + r1.attempts);
  // 初始质量已低于上限时，应继续提高质量
  const r2 = await searchQuality(async q => linear(q), { quality: 0.2, maxBytes: 800 });
  assert.ok(r2.size <= 800 && r2.quality >= 0.78, '应提升质量逼近上限，实际 ' + r2.quality);
  // 任何质量都超上限
  const r3 = await searchQuality(async q => linear(q), { quality: 0.9, maxBytes: 5 });
  assert.strictEqual(r3.over, true);
  assert.strictEqual(r3.quality, 0.03);
  // 无上限、有下限：初始低于下限时提高质量
  const r4 = await searchQuality(async q => linear(q), { quality: 0.5, minBytes: 700 });
  assert.ok(r4.size >= 700 && !r4.underMin, '应提高到 ≥下限');
  assert.ok(r4.quality >= 0.7 && r4.quality <= 0.73, '质量应逼近 0.7，实际 ' + r4.quality);
  // 上限内无法达到下限 -> underMin
  const r5 = await searchQuality(async q => linear(q), { quality: 0.9, maxBytes: 300, minBytes: 400 });
  assert.ok(r5.size <= 300, '不能超上限');
  assert.strictEqual(r5.underMin, true);
  // 最大质量也达不到下限
  const r6 = await searchQuality(async q => linear(q), { quality: 0.5, maxBytes: 0, minBytes: 5000 });
  assert.strictEqual(r6.underMin, true);
  assert.strictEqual(r6.quality, 1);
  // 上下限都满足
  const r7 = await searchQuality(async q => linear(q), { quality: 0.5, maxBytes: 500, minBytes: 450 });
  assert.ok(r7.size <= 500 && r7.size >= 450 && !r7.over && !r7.underMin);
  console.log('core tests passed');
})().catch(e => { console.error(e); process.exit(1); });

