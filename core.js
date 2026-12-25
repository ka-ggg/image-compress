// 图片压缩/格式转换核心逻辑（纯函数，可在 Node 自测）
(function (root) {
  'use strict';

  var FORMATS = {
    jpeg: { mime: 'image/jpeg', ext: 'jpg', label: 'JPG', lossy: true },
    png: { mime: 'image/png', ext: 'png', label: 'PNG', lossy: false },
    webp: { mime: 'image/webp', ext: 'webp', label: 'WebP', lossy: true }
  };

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function formatBytes(n) {
    if (!isFinite(n) || n < 0) return '-';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  }

  // 按最大边长等比缩放；maxSide 为 0/空表示不缩放；不放大
  function targetDims(w, h, maxSide) {
    w = Math.round(w); h = Math.round(h);
    if (!maxSide || maxSide <= 0) return { width: w, height: h };
    var longest = Math.max(w, h);
    if (longest <= maxSide) return { width: w, height: h };
    var s = maxSide / longest;
    return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
  }

  function outputName(originalName, formatKey) {
    var fmt = FORMATS[formatKey] || FORMATS.jpeg;
    var base = String(originalName || 'image').replace(/\.[^.]+$/, '');
    if (!base) base = 'image';
    return base + '-compressed.' + fmt.ext;
  }

  function savingsPct(before, after) {
    if (!before || before <= 0) return 0;
    return Math.round((1 - after / before) * 100);
  }

  // 目标体积模式下下一轮质量（二分）：按本轮 size 是否超限收缩区间
  function nextQuality(lo, hi, size, targetBytes) {
    if (hi - lo <= 0.02) return null;
    var mid = (lo + hi) / 2;
    if (size > targetBytes) hi = mid; else lo = mid;
    if (hi - lo <= 0.02) return null;
    return { lo: lo, hi: hi, quality: (lo + hi) / 2 };
  }

  // 画布像素上限守卫（iOS Safari 画布面积约 1677 万像素，超过会失败/清空）
  function fitCanvasLimit(w, h, maxPixels) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    var limit = maxPixels > 0 ? Math.floor(maxPixels) : 16777216;
    if (w * h <= limit) return { width: w, height: h, scaled: false };
    var s = Math.sqrt(limit / (w * h));
    var nw = Math.max(1, Math.floor(w * s));
    var nh = Math.max(1, Math.floor(h * s));
    while (nw * nh > limit && nw > 1) nw--;
    return { width: nw, height: nh, scaled: true };
  }

  // 目标大小预算（字节）：
  // 上限留约 3% 余量，使 200KB 同时满足 1000 进制（200,000）与 1024 进制（204,800）；
  // 下限按 1024 进制向上取整，保证不低于最小 KB。
  function kbBudget(maxKB, minKB) {
    maxKB = Number(maxKB) || 0; minKB = Number(minKB) || 0;
    var maxBytes = maxKB > 0 ? Math.floor(maxKB * 1024 * 0.97) : 0;
    var minBytes = minKB > 0 ? Math.ceil(minKB * 1024) : 0;
    return { maxBytes: maxBytes, minBytes: minBytes,
      conflict: !!(maxBytes && minBytes && minBytes >= maxBytes) };
  }

  // 重名时加序号，避免 ZIP/批量下载互相覆盖
  function dedupeNames(names) {
    var seen = {};
    return names.map(function (name) {
      if (!seen[name]) { seen[name] = 1; return name; }
      var i = ++seen[name];
      var dot = name.lastIndexOf('.');
      return dot > 0 ? name.slice(0, dot) + '-' + i + name.slice(dot) : name + '-' + i;
    });
  }

  // 按魔数识别图片真实格式，防止「扩展名 .webp 内容是 PNG」这类坏文件
  function sniffImageMime(bytes) {
    if (!bytes || bytes.length < 4) return '';
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes.length >= 12 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
    return '';
  }

  // 场景预设（场景名来自用户侧升级方案与商业分析；不做「微信发送」档——微信自己会压）
  var PRESETS = [
    { key: 'idphoto', label: '报名照 ≤200KB', desc: 'JPG，压到 200KB 以内（留约 3% 余量，1000/1024 进制都不超）；像素以报名公告为准',
      format: 'jpeg', quality: 92, maxSide: 0, targetKB: 200, minKB: 0 },
    { key: 'passport', label: '国考/护照照 20–100KB', desc: 'JPG，20–100KB 之间；国考报名还需用官方照片处理工具再处理',
      format: 'jpeg', quality: 92, maxSide: 0, targetKB: 100, minKB: 20 },
    { key: 'web', label: '网页配图', desc: 'WebP，最长边 1600px，质量 80',
      format: 'webp', quality: 80, maxSide: 1600, targetKB: 0, minKB: 0 },
    { key: 'email', label: '邮件/表单附件 ≤1MB', desc: 'JPG，最长边 1920px，压到 1MB 以内',
      format: 'jpeg', quality: 85, maxSide: 1920, targetKB: 1000, minKB: 0 }
  ];

  // 在给定编码器上按上下限搜索 JPG/WebP 质量：
  // measure(q) -> Promise<bytes>；返回最终质量、对应大小、是否超上限/低于下限、编码次数。
  // 有上限时尽量取「不超上限的最高质量」；有下限时在不超上限前提下尽量提高质量。
  async function searchQuality(measure, opts) {
    opts = opts || {};
    var minQ = opts.minQ == null ? 0.03 : opts.minQ;
    var tol = opts.tolerance == null ? 0.02 : opts.tolerance;
    var maxSteps = opts.maxSteps == null ? 12 : opts.maxSteps;
    var maxBytes = opts.maxBytes > 0 ? opts.maxBytes : 0;
    var minBytes = opts.minBytes > 0 ? opts.minBytes : 0;
    var q0 = clamp(opts.quality == null ? 0.85 : opts.quality, minQ, 1);
    var attempts = 0;
    function m(q) { attempts++; return Promise.resolve(measure(q)); }
    var size0 = await m(q0);
    var bestQ = q0, bestSize = size0;
    if (!maxBytes && !minBytes) {
      return { quality: q0, size: size0, over: false, underMin: false, attempts: attempts };
    }
    if (maxBytes) {
      if (size0 <= maxBytes) {
        // 初始已达标：继续往高质量找，直到逼近上限
        var lo = q0, hi = 1;
        if (lo < 1) {
          var s1 = await m(1);
          if (s1 <= maxBytes) { bestQ = 1; bestSize = s1; }
          else {
            while (hi - lo > tol && attempts < maxSteps) {
              var mid = (lo + hi) / 2;
              var sm = await m(mid);
              if (sm <= maxBytes) { lo = mid; bestQ = mid; bestSize = sm; }
              else hi = mid;
            }
          }
        }
      } else {
        // 初始超上限：往下找
        var low = minQ, high = q0;
        var sLow = await m(low);
        bestQ = low; bestSize = sLow;
        if (sLow <= maxBytes) {
          while (high - low > tol && attempts < maxSteps) {
            var mid2 = (low + high) / 2;
            var sm2 = await m(mid2);
            if (sm2 <= maxBytes) { low = mid2; bestQ = mid2; bestSize = sm2; }
            else high = mid2;
          }
        }
      }
    }
    if (minBytes && bestSize < minBytes) {
      if (!maxBytes) {
        // 没有上限：提高质量以满足下限
        var sTop = await m(1);
        if (sTop < minBytes) {
          return { quality: 1, size: sTop, over: false, underMin: true, attempts: attempts };
        }
        var l3 = bestQ, h3 = 1, q3 = 1, sz3 = sTop;
        while (h3 - l3 > tol && attempts < maxSteps) {
          var mid3 = (l3 + h3) / 2;
          var sm3 = await m(mid3);
          if (sm3 >= minBytes) { h3 = mid3; q3 = mid3; sz3 = sm3; }
          else l3 = mid3;
        }
        bestQ = q3; bestSize = sz3;
      } else {
        // 有上限时 bestQ 已是「≤上限的最高质量」，再提就会超上限
        return { quality: bestQ, size: bestSize, over: false, underMin: true, attempts: attempts };
      }
    }
    return { quality: bestQ, size: bestSize, over: !!(maxBytes && bestSize > maxBytes),
      underMin: !!(minBytes && bestSize < minBytes), attempts: attempts };
  }

  // ZIP（store 无压缩）打包，files: [{name, data:Uint8Array}]
  var CRC_TABLE = null;
  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Int32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[n] = c;
      }
    }
    var crc = -1;
    for (var i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xFF];
    return (crc ^ -1) >>> 0;
  }

  function buildZip(files) {
    var enc = new TextEncoder();
    var chunks = [], central = [], offset = 0;
    files.forEach(function (f) {
      var nameBytes = enc.encode(f.name);
      var crc = crc32(f.data);
      var local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // UTF-8 文件名
      local.setUint16(8, 0, true);      // store
      local.setUint32(14, crc, true);
      local.setUint32(18, f.data.length, true);
      local.setUint32(22, f.data.length, true);
      local.setUint16(26, nameBytes.length, true);
      chunks.push(new Uint8Array(local.buffer), nameBytes, f.data);

      var cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true);
      cen.setUint16(4, 20, true);
      cen.setUint16(6, 20, true);
      cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true);
      cen.setUint32(16, crc, true);
      cen.setUint32(20, f.data.length, true);
      cen.setUint32(24, f.data.length, true);
      cen.setUint16(28, nameBytes.length, true);
      cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), nameBytes);
      offset += 30 + nameBytes.length + f.data.length;
    });
    var centralSize = central.reduce(function (s, c) { return s + c.length; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    return new Blob(chunks.concat(central, [new Uint8Array(end.buffer)]), { type: 'application/zip' });
  }

  var api = { FORMATS: FORMATS, PRESETS: PRESETS, formatBytes: formatBytes, targetDims: targetDims,
    outputName: outputName, savingsPct: savingsPct, nextQuality: nextQuality,
    fitCanvasLimit: fitCanvasLimit, kbBudget: kbBudget, dedupeNames: dedupeNames,
    sniffImageMime: sniffImageMime, searchQuality: searchQuality,
    crc32: crc32, buildZip: buildZip };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ImageCompressCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
