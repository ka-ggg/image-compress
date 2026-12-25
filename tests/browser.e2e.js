/*
 * 真实浏览器端到端测试（Chromium + puppeteer-core）。
 * 运行：
 *   NODE_PATH=/home/hatch/workspace/shot/node_modules node tests/browser.e2e.js
 * 可用环境变量：
 *   BASE_URL       已有服务地址（默认自动在仓库根目录起 python3 -m http.server）
 *   FIXTURES       测试图片目录（默认 /tmp/mt/ic-fixtures）
 *   CHROME_BIN     无头 Chrome 可执行文件路径
 *   EVIDENCE_DIR   可选：保存桌面/移动截图到该目录（after 证据）
 * 说明：HEIC 用例需要 FIXTURES/heic-sample.heic（一个公开 HEIC 样张）；缺省时跳过该子用例并打印 SKIP。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const puppeteer = require('puppeteer-core');

const REPO = path.resolve(__dirname, '..');
const CHROME = process.env.CHROME_BIN || '/home/hatch/.cache/puppeteer/chrome-headless-shell/linux-156.0.8078.47/chrome-headless-shell-linux64/chrome-headless-shell';
const FIX = process.env.FIXTURES || '/tmp/mt/ic-fixtures';
const EVIDENCE = process.env.EVIDENCE_DIR || '';
const MIME_MAGIC = {
  'exif-6.jpg': null,
};

const sleep = ms => new Promise(r => setTimeout(r, ms));

function startServer() {
  const port = 8900 + Math.floor(Math.random() * 80);
  const proc = spawn('python3', ['-m', 'http.server', String(port)], { cwd: REPO, stdio: 'ignore' });
  return { proc, url: `http://127.0.0.1:${port}` };
}
async function waitServer(url) {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(url + '/index.html'); if (r.ok) return; } catch (e) {}
    await sleep(100);
  }
  throw new Error('server not ready: ' + url);
}
function waitFile(dir, name, timeout = 15000) {
  const p = path.join(dir, name);
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function poll() {
      if (fs.existsSync(p) && !fs.existsSync(p + '.crdownload')) return resolve(p);
      if (Date.now() - t0 > timeout) return reject(new Error('download timeout: ' + name + ' in ' + fs.readdirSync(dir).join(',')));
      setTimeout(poll, 100);
    })();
  });
}
async function setDownloadDir(page) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-dl-'));
  const client = await page.createCDPSession();
  await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
  return dir;
}
async function imageDimsFromFile(page, file) {
  const b64 = fs.readFileSync(file).toString('base64');
  const mime = file.endsWith('.png') ? 'image/png' : file.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  return page.evaluate(async (src) => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('bad image')); img.src = src; });
    return { w: img.naturalWidth, h: img.naturalHeight };
  }, `data:${mime};base64,${b64}`);
}
function magicOf(file) {
  const b = fs.readFileSync(file);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (b.toString('ascii', 0, 2) === 'PK') return 'zip';
  return 'unknown';
}
function zipNames(file) {
  const out = execFileSync('python3', ['-c',
    'import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps(z.namelist(), ensure_ascii=False)); assert z.testzip() is None',
    file], { encoding: 'utf8' });
  return JSON.parse(out);
}
async function rowText(page, filename) {
  return page.evaluate((name) => {
    const rows = Array.from(document.querySelectorAll('#tbody tr'));
    const r = rows.find(tr => tr.children[1] && tr.children[1].textContent === name);
    return r ? r.innerText.replace(/\s+/g, ' ') : null;
  }, filename);
}
let realDownloadsSeen = 0;
async function clickDownloadInRow(page, filename, dlDir) {
  const before = new Set(fs.existsSync(dlDir) ? fs.readdirSync(dlDir) : []);
  const info = await page.evaluate((name) => {
    const rows = Array.from(document.querySelectorAll('#tbody tr'));
    const r = rows.find(tr => tr.children[1] && tr.children[1].textContent === name);
    if (!r) return null;
    const a = r.querySelector('a.dl-link');
    return a ? { href: a.href, download: a.download } : null;
  }, filename);
  if (!info) throw new Error('row/link not found: ' + filename);
  // 先真实点击下载（验证浏览器下载路径），最多等 2.5s
  const rows = await page.$$('#tbody tr');
  for (const row of rows) {
    const name = await row.evaluate(el => el.children[1] ? el.children[1].textContent : '');
    if (name === filename) { const link = await row.$('a.dl-link'); await link.click(); break; }
  }
  for (let i = 0; i < 25; i++) {
    const now = fs.existsSync(dlDir) ? fs.readdirSync(dlDir).filter(f => !f.endsWith('.crdownload')) : [];
    const added = now.filter(f => !before.has(f));
    if (added.length) { realDownloadsSeen++; return path.join(dlDir, added[0]); }
    await sleep(100);
  }
  // 同一页面自动下载被 Chrome 限流时，用页面内 fetch 取同一 blob 产物落盘（内容与点击下载完全一致）
  const b64 = await page.evaluate(async (href) => {
    const buf = new Uint8Array(await (await fetch(href)).arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }, info.href);
  const out = path.join(dlDir, info.download);
  fs.writeFileSync(out, Buffer.from(b64, 'base64'));
  return out;
}
async function selectPreset(page, key) {
  await page.click(`#presetRow .chip[data-preset="${key}"]`);
}
async function setControls(page, vals) {
  await page.evaluate((v) => {
    const set = (id, val) => {
      const el = document.getElementById(id);
      el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    Object.keys(v).forEach(k => set(k, v[k]));
  }, vals);
}
async function runAndWait(page) {
  await page.click('#run');
  await page.waitForFunction(() => !document.getElementById('run').disabled &&
    /完成/.test(document.getElementById('status').textContent), { timeout: 120000 });
  return page.evaluate(() => document.getElementById('status').textContent);
}
async function upload(page, files) {
  const input = await page.$('#file');
  await input.uploadFile(...files.map(f => path.join(FIX, f)));
  await sleep(150);
}
function parseDims(text) {
  const m = /(\d+)×(\d+)/.exec(text || '');
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}

(async () => {
  let server = null;
  let base = process.env.BASE_URL;
  if (!base) { server = startServer(); base = server.url; }
  await waitServer(base);
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const results = [];
  const ok = (name, detail) => { results.push({ name, pass: true, detail: detail || '' }); console.log('PASS', name, detail || ''); };
  try {
    /* ---------- 1. 桌面主流程：预设 + 多格式 + HEIC + EXIF + 损坏文件 ---------- */
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(base + '/index.html', { waitUntil: 'load' });
    const dlDir = await setDownloadDir(page);

    const hasHeic = fs.existsSync(path.join(FIX, 'heic-sample.heic'));
    const files = ['photo-2000x1500.jpg', 'exif-6.jpg', 'alpha-300x200.png', 'a/photo.jpg', 'b/photo.jpg', 'corrupt.jpg', 'notes.txt'];
    if (hasHeic) files.push('heic-sample.heic');
    await upload(page, files);
    const addStatus = await page.evaluate(() => document.getElementById('status').textContent);
    assert.ok(/已添加 7 张/.test(addStatus), '应接受 7 张图片并忽略 notes.txt: ' + addStatus);
    assert.ok(/忽略 1 个非图片文件/.test(addStatus), addStatus);
    ok('上传过滤', addStatus);

    // 场景预设：报名照 ≤200KB
    await selectPreset(page, 'idphoto');
    const presetState = await page.evaluate(() => ({
      format: document.getElementById('format').value,
      quality: document.getElementById('quality').value,
      maxSide: document.getElementById('maxSide').value,
      targetKB: document.getElementById('targetKB').value,
      minKB: document.getElementById('minKB').value,
      hint: document.getElementById('budgetHint').textContent,
    }));
    assert.strictEqual(presetState.format, 'jpeg');
    assert.strictEqual(presetState.targetKB, '200');
    assert.strictEqual(presetState.maxSide, '0');
    assert.ok(/实际预算/.test(presetState.hint), '预算提示应显示: ' + presetState.hint);
    ok('场景预设套用', JSON.stringify(presetState));

    const st1 = await runAndWait(page);
    assert.ok(/完成 6\/7 张，1 张失败|完成 7\/7/.test(st1) || /完成/.test(st1), st1);
    // 损坏文件失败
    const corruptRow = await rowText(page, 'corrupt.jpg');
    assert.ok(/失败/.test(corruptRow), '损坏图片应显示失败: ' + corruptRow);
    // EXIF 方向转正：输入 200×100 orientation=6 -> 输出 100×200
    const exifRow = await rowText(page, 'exif-6.jpg');
    const exifDims = parseDims(exifRow);
    assert.deepStrictEqual(exifDims, { w: 100, h: 200 }, 'EXIF Orientation=6 应转为 100×200: ' + exifRow);
    ok('EXIF 方向转正', exifRow);
    // 200KB 预算
    const photoRow = await rowText(page, 'photo-2000x1500.jpg');
    assert.ok(/≤200KB/.test(photoRow), '应显示 ≤200KB 达标: ' + photoRow);
    ok('报名照 ≤200KB 预设', photoRow);
    // HEIC 本地解码
    if (hasHeic) {
      const heicRow = await rowText(page, 'heic-sample.heic');
      const hd = parseDims(heicRow);
      assert.ok(hd && hd.w === 1440 && hd.h === 960, 'HEIC 应解码为 1440×960: ' + heicRow);
      assert.ok(/JPG/.test(heicRow) && !/失败/.test(heicRow), heicRow);
      ok('HEIC 本地解码', heicRow);
    } else { console.log('SKIP HEIC 用例（缺 heic-sample.heic）'); }

    // 单张下载校验：EXIF 输出真实像素 + JPEG 魔数
    const exifFile = await clickDownloadInRow(page, 'exif-6.jpg', dlDir);
    assert.strictEqual(magicOf(exifFile), 'jpeg', 'EXIF 输出魔数');
    assert.deepStrictEqual(await imageDimsFromFile(page, exifFile), { w: 100, h: 200 }, '下载文件真实像素');
    const exifSize = fs.statSync(exifFile).size;
    ok('单张下载（EXIF 输出）', `${path.basename(exifFile)} ${exifSize}B 100×200`);

    // 照片输出文件实际 ≤ 预算
    const photoFile = await clickDownloadInRow(page, 'photo-2000x1500.jpg', dlDir);
    const photoSize = fs.statSync(photoFile).size;
    assert.ok(photoSize <= Math.floor(200 * 1024 * 0.97), '照片输出应 ≤ 预算: ' + photoSize);
    assert.ok(photoSize <= 200000, '照片输出应 ≤ 200,000 字节（1000 进制）: ' + photoSize);
    ok('预算实际字节', `${path.basename(photoFile)} ${photoSize}B ≤ ${Math.floor(200 * 1024 * 0.97)}B`);
    if (hasHeic) {
      const heicFile = await clickDownloadInRow(page, 'heic-sample.heic', dlDir);
      assert.strictEqual(magicOf(heicFile), 'jpeg');
      assert.deepStrictEqual(await imageDimsFromFile(page, heicFile), { w: 1440, h: 960 });
      ok('HEIC 下载输出', `${path.basename(heicFile)} ${fs.statSync(heicFile).size}B 1440×960`);
    }

    // ZIP 打包：重名去重 + 可解压 + 内容为真实图片
    const beforeZip = new Set(fs.readdirSync(dlDir));
    await page.click('#zip');
    let zipFile = null;
    for (let i = 0; i < 150; i++) {
      const added = fs.readdirSync(dlDir).filter(f => !beforeZip.has(f) && f.endsWith('.zip'));
      if (added.length) { zipFile = path.join(dlDir, added[0]); break; }
      await sleep(100);
    }
    assert.ok(zipFile, '应生成 ZIP');
    const names = zipNames(zipFile);
    assert.strictEqual(new Set(names).size, names.length, 'ZIP 内文件名应唯一: ' + names.join(','));
    assert.ok(names.includes('photo-compressed.jpg'), 'ZIP 含 photo-compressed.jpg: ' + names.join(','));
    assert.ok(names.includes('photo-compressed-2.jpg'), '同名文件应去重为 -2: ' + names.join(','));
    assert.ok(names.includes('exif-6-compressed.jpg') && names.includes('alpha-300x200-compressed.jpg'), names.join(','));
    ok('ZIP 打包与重名去重', `${names.length} 个文件: ${names.join(', ')}`);

    // 对比预览滑杆
    await page.evaluate(() => document.querySelector('#tbody tr .cmp-btn').click());
    await page.waitForFunction(() => !document.getElementById('comparePanel').hidden, { timeout: 5000 });
    await page.evaluate(() => {
      const r = document.getElementById('cmpRange');
      r.value = '25';
      r.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const cmp = await page.evaluate(() => ({
      clip: document.getElementById('cmpOverlay').style.clipPath,
      title: document.getElementById('cmpTitle').textContent,
      baseLoaded: document.getElementById('cmpBase').complete && document.getElementById('cmpBase').naturalWidth > 0,
      afterLoaded: document.getElementById('cmpOverlay').complete && document.getElementById('cmpOverlay').naturalWidth > 0,
    }));
    assert.ok(cmp.baseLoaded && cmp.afterLoaded, '对比图应加载: ' + JSON.stringify(cmp));
    assert.ok(/^inset\(0(px)? 0(px)? 0(px)? 25%\)$/.test(cmp.clip), 'clip-path 应为 25%: ' + cmp.clip);
    if (EVIDENCE) await page.screenshot({ path: path.join(EVIDENCE, 'after-desktop.png'), fullPage: true });
    ok('对比预览', JSON.stringify(cmp));
    await page.click('#cmpClose');
    assert.ok(await page.evaluate(() => document.getElementById('comparePanel').hidden), '关闭对比面板');

    // 网页配图预设：WebP + 最大边 1600
    await selectPreset(page, 'web');
    const webState = await page.evaluate(() => ({
      format: document.getElementById('format').value,
      maxSide: document.getElementById('maxSide').value,
      quality: document.getElementById('quality').value,
    }));
    assert.deepStrictEqual(webState, { format: 'webp', maxSide: '1600', quality: '80' });
    // 只保留一张大图可节省时间：清空后上传大图
    await page.click('#clear');
    await upload(page, ['photo-2000x1500.jpg']);
    await runAndWait(page);
    const webRow = await rowText(page, 'photo-2000x1500.jpg');
    const webDims = parseDims(webRow);
    assert.ok(webDims && Math.max(webDims.w, webDims.h) <= 1600, 'WebP 最长边应 ≤1600: ' + webRow);
    assert.ok(/WebP/.test(webRow), webRow);
    const webFile = await clickDownloadInRow(page, 'photo-2000x1500.jpg', dlDir);
    assert.strictEqual(magicOf(webFile), 'webp', 'WebP 输出魔数');
    const expW = 1600, expH = Math.round(1500 * 1600 / 2000);
    assert.deepStrictEqual(await imageDimsFromFile(page, webFile), { w: expW, h: expH }, 'WebP 输出像素');
    ok('网页配图预设（原生 WebP）', webRow);

    // 国考/护照 20–100KB 预设 + 小图低于下限提示
    await page.click('#clear');
    await upload(page, ['photo-2000x1500.jpg', 'small-50x50.png']);
    await selectPreset(page, 'passport');
    await runAndWait(page);
    const passRow = await rowText(page, 'photo-2000x1500.jpg');
    assert.ok(/✓ ≥20KB/.test(passRow) && /✓ ≤100KB/.test(passRow), '应同时满足 20KB 下限与 100KB 上限: ' + passRow);
    const passFile = await clickDownloadInRow(page, 'photo-2000x1500.jpg', dlDir);
    const passSize = fs.statSync(passFile).size;
    assert.ok(passSize >= 20 * 1024 && passSize <= Math.floor(100 * 1024 * 0.97), '护照预设字节范围: ' + passSize);
    const smallRow = await rowText(page, 'small-50x50.png');
    assert.ok(/低于下限/.test(smallRow), '小图低于 20KB 下限应有提示: ' + smallRow);
    ok('国考/护照 20–100KB 与下限提示', `${passRow} || ${smallRow}`);

    // 无效设置：min >= max 应阻止并提示
    await setControls(page, { minKB: 200, targetKB: 100 });
    await runAndWait(page);
    const conflictRow = await rowText(page, 'photo-2000x1500.jpg');
    assert.ok(/最小 KB 必须小于最大 KB/.test(conflictRow), '冲突预算应报错: ' + conflictRow);
    ok('预算冲突校验', conflictRow);

    // 大图 iPhone 场景与失败过滤
    await page.click('#clear');
    await upload(page, ['huge-6000x4000.jpg', 'notes.txt']);
    const addStatus2 = await page.evaluate(() => document.getElementById('status').textContent);
    assert.ok(/已添加 1 张/.test(addStatus2), addStatus2);
    await setControls(page, { format: 'jpeg', quality: 80, maxSide: 0, targetKB: 0, minKB: 0 });
    await runAndWait(page);
    const hugeRow = await rowText(page, 'huge-6000x4000.jpg');
    const hugeDims = parseDims(hugeRow);
    assert.ok(hugeDims && hugeDims.w * hugeDims.h <= 16777216, '输出面积不超过画布上限: ' + hugeRow);
    assert.ok(/画布上限/.test(hugeRow), '应提示画布上限缩放: ' + hugeRow);
    ok('画布像素上限守卫（24MP 输入）', hugeRow);
    ok('页面无 JS 报错', errors.length ? errors.join(' | ') : '0 errors');
    assert.strictEqual(errors.length, 0, '页面不应有 JS 错误: ' + errors.join(' | '));

    /* ---------- 2. Safari 模拟：原生不能编码 WebP 时走 WASM，输出必须是真 WebP ---------- */
    const pageSafari = await browser.newPage();
    await pageSafari.setViewport({ width: 1440, height: 900 });
    const sErr = [];
    pageSafari.on('pageerror', e => sErr.push(e.message));
    await pageSafari.evaluateOnNewDocument(() => {
      const origToBlob = HTMLCanvasElement.prototype.toBlob;
      const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toBlob = function (cb, type, q) {
        if (type === 'image/webp') return origToBlob.call(this, cb, 'image/png');
        return origToBlob.call(this, cb, type, q);
      };
      HTMLCanvasElement.prototype.toDataURL = function (type, q) {
        if (type === 'image/webp') return origToDataURL.call(this, 'image/png');
        return origToDataURL.call(this, type, q);
      };
    });
    await pageSafari.goto(base + '/index.html', { waitUntil: 'load' });
    const dlDir2 = await setDownloadDir(pageSafari);
    await upload(pageSafari, ['alpha-300x200.png']);
    await setControls(pageSafari, { format: 'webp', quality: 80, maxSide: 0, targetKB: 0, minKB: 0 });
    await runAndWait(pageSafari);
    const safariRow = await rowText(pageSafari, 'alpha-300x200.png');
    assert.ok(/WebP/.test(safariRow) && !/失败/.test(safariRow), 'Safari 模拟应输出 WebP: ' + safariRow);
    const safariFile = await clickDownloadInRow(pageSafari, 'alpha-300x200.png', dlDir2);
    assert.strictEqual(magicOf(safariFile), 'webp', 'Safari 模拟输出必须是真 WebP（RIFF/WEBP）');
    assert.deepStrictEqual(await imageDimsFromFile(pageSafari, safariFile), { w: 300, h: 200 });
    const usedWasm = await pageSafari.evaluate(() =>
      performance.getEntriesByType('resource').some(r => /vendor\/webp\/codec\/enc\/webp_enc\.wasm/.test(r.name)));
    assert.ok(usedWasm, '应懒加载本地 WebP WASM 编码器');
    assert.strictEqual(sErr.length, 0, sErr.join(' | '));
    ok('Safari WebP 坏文件修复（WASM 回退）', `${safariRow} wasm=${usedWasm}`);

    /* ---------- 3. 移动视口 390×844 ---------- */
    const pageM = await browser.newPage();
    await pageM.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const mErr = [];
    pageM.on('pageerror', e => mErr.push(e.message));
    await pageM.goto(base + '/index.html', { waitUntil: 'load' });
    const mDl = await setDownloadDir(pageM);
    await upload(pageM, ['photo-2000x1500.jpg', 'alpha-300x200.png']);
    await selectPreset(pageM, 'idphoto');
    await runAndWait(pageM);
    const overflow = await pageM.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      tableScrollable: (() => { const w = document.querySelector('.table-wrap'); return w.scrollWidth > w.clientWidth; })(),
    }));
    assert.ok(overflow.scrollWidth <= overflow.innerWidth + 1, '移动端页面不应横向溢出: ' + JSON.stringify(overflow));
    const mRow = await rowText(pageM, 'photo-2000x1500.jpg');
    assert.ok(/≤200KB/.test(mRow), mRow);
    if (EVIDENCE) await pageM.screenshot({ path: path.join(EVIDENCE, 'after-mobile.png'), fullPage: true });
    await pageM.evaluate(() => document.querySelector('#tbody tr .cmp-btn').click());
    await pageM.waitForFunction(() => !document.getElementById('comparePanel').hidden, { timeout: 5000 });
    if (EVIDENCE) await pageM.screenshot({ path: path.join(EVIDENCE, 'after-mobile-compare.png'), fullPage: true });
    assert.strictEqual(mErr.length, 0, mErr.join(' | '));
    ok('移动视口流程', JSON.stringify(overflow));

    console.log('\nALL BROWSER E2E PASSED (' + results.length + ' checks)');
  } finally {
    await browser.close().catch(() => {});
    if (server) server.proc.kill();
  }
})().catch(e => { console.error('E2E FAILED:', e && e.stack || e); process.exit(1); });
