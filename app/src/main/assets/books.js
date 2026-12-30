// Chess Q2K — books module (original code): EPUB/PDF text extraction,
// FEN hunting in book/OCR text, and an OCR interface.
//
// Honest limits:
//  - EPUB: hand-rolled ZIP reader (stored + deflate). No DRM support.
//    Decompression uses DecompressionStream when available (Node zlib as a
//    test-environment fallback only).
//  - PDF: deliberately simple extractor. It reads uncompressed and
//    FlateDecode content streams and Tj/TJ text operators. It does NOT do
//    OCR, does NOT decode ToUnicode CMaps (custom-encoded fonts may come
//    out garbled), and does NOT open encrypted PDFs. Scanned books will
//    return empty text with an Arabic warning.
//  - OCR is NOT built in. ocrImage only works if the app loads Tesseract.js
//    itself (window.Tesseract); otherwise it returns a clear Arabic error.
(function (global) {
  'use strict';

  function toBytes(input) {
    if (!input) throw new Error('لا توجد بيانات ملف');
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    throw new Error('المدخل يجب أن يكون ArrayBuffer');
  }

  function decodeUtf8(bytes) {
    return new TextDecoder('utf-8').decode(bytes);
  }

  function latin1(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 8192) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return out;
  }

  async function inflate(bytes, format) {
    // format: 'deflate-raw' (ZIP) or 'deflate' (PDF FlateDecode, zlib wrapper)
    if (typeof DecompressionStream !== 'undefined') {
      var ds = new DecompressionStream(format);
      var writer = ds.writable.getWriter();
      var reader = ds.readable.getReader();
      var chunks = [], total = 0;
      var reading = (async function () {
        for (;;) {
          var r = await reader.read();
          if (r.done) break;
          chunks.push(r.value);
          total += r.value.length;
        }
      })();
      await writer.write(bytes);
      await writer.close();
      await reading;
      var out = new Uint8Array(total), off = 0;
      chunks.forEach(function (c) { out.set(c, off); off += c.length; });
      return out;
    }
    if (typeof require === 'function') { // Node test fallback only
      var zlib = require('zlib');
      var buf = format === 'deflate-raw'
        ? zlib.inflateRawSync(Buffer.from(bytes))
        : zlib.inflateSync(Buffer.from(bytes));
      return new Uint8Array(buf);
    }
    throw new Error('فك الضغط غير متاح في هذه البيئة (لا يوجد DecompressionStream)');
  }

  // ---------- ZIP (EPUB container) ----------
  function parseZip(bytes) {
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Find End Of Central Directory, scanning backwards over the comment.
    var eocd = -1;
    var minPos = Math.max(0, bytes.length - 22 - 65536);
    for (var i = bytes.length - 22; i >= minPos; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('ملف EPUB/ZIP غير صالح: لم يُعثر على فهرس ZIP');
    var count = view.getUint16(eocd + 10, true);
    var cdOffset = view.getUint32(eocd + 16, true);
    var entries = [];
    var pos = cdOffset;
    for (var n = 0; n < count; n++) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;
      var method = view.getUint16(pos + 10, true);
      var compSize = view.getUint32(pos + 20, true);
      var nameLen = view.getUint16(pos + 28, true);
      var extraLen = view.getUint16(pos + 30, true);
      var commentLen = view.getUint16(pos + 32, true);
      var localOffset = view.getUint32(pos + 42, true);
      var name = decodeUtf8(bytes.subarray(pos + 46, pos + 46 + nameLen));
      entries.push({ name: name, method: method, compSize: compSize, localOffset: localOffset });
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  async function zipEntryBytes(bytes, entry) {
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var pos = entry.localOffset;
    if (view.getUint32(pos, true) !== 0x04034b50) {
      throw new Error('ملف EPUB/ZIP تالف عند: ' + entry.name);
    }
    var nameLen = view.getUint16(pos + 26, true);
    var extraLen = view.getUint16(pos + 28, true);
    var start = pos + 30 + nameLen + extraLen;
    if (entry.compSize === 0xffffffff) throw new Error('ZIP64 غير مدعوم');
    var data = bytes.subarray(start, start + entry.compSize);
    if (entry.method === 0) return data.slice();
    if (entry.method === 8) return inflate(data, 'deflate-raw');
    throw new Error('طريقة ضغط ZIP غير مدعومة (' + entry.method + ') في: ' + entry.name);
  }

  // ---------- HTML -> text ----------
  var ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    mdash: '—', ndash: '–', hellip: '…', laquo: '«', raquo: '»',
    lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”'
  };
  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, function (m, body) {
      if (body[0] === '#') {
        var code = body[1] === 'x' || body[1] === 'X'
          ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        return isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[body] !== undefined ? ENTITIES[body] : m;
    });
  }

  function htmlToText(html) {
    var s = String(html)
      .replace(/<\?xml[\s\S]*?\?>/g, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|tr|section|article|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    s = decodeEntities(s);
    return s.split('\n')
      .map(function (line) { return line.replace(/[ \t ]+/g, ' ').trim(); })
      .filter(Boolean)
      .join('\n');
  }

  function resolvePath(baseDir, href) {
    href = decodeURIComponent(String(href).split('#')[0]);
    var parts = (baseDir ? baseDir.split('/') : []).concat(href.split('/'));
    var out = [];
    parts.forEach(function (p) {
      if (p === '' || p === '.') return;
      if (p === '..') out.pop(); else out.push(p);
    });
    return out.join('/');
  }

  // extractEpubText(arrayBuffer) -> {text, files:[chapter paths in reading order], warning}
  async function extractEpubText(arrayBuffer) {
    var bytes = toBytes(arrayBuffer);
    var entries = parseZip(bytes);
    var byName = {};
    entries.forEach(function (e) { byName[e.name] = e; });

    async function readText(name) {
      return decodeUtf8(await zipEntryBytes(bytes, byName[name]));
    }

    var chapterNames = null;
    try {
      // META-INF/container.xml -> OPF -> spine order
      if (byName['META-INF/container.xml']) {
        var container = await readText('META-INF/container.xml');
        var m = container.match(/full-path\s*=\s*"([^"]+)"/);
        if (m && byName[m[1]]) {
          var opfPath = m[1];
          var opfDir = opfPath.indexOf('/') >= 0 ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
          var opf = await readText(opfPath);
          var manifest = {};
          var itemRe = /<item\b[^>]*>/g, tag;
          while ((tag = itemRe.exec(opf))) {
            var id = (tag[0].match(/\bid\s*=\s*"([^"]+)"/) || [])[1];
            var href = (tag[0].match(/\bhref\s*=\s*"([^"]+)"/) || [])[1];
            if (id && href) manifest[id] = resolvePath(opfDir, href);
          }
          var spine = opf.match(/<spine\b[\s\S]*?<\/spine>/);
          if (spine) {
            var names = [];
            var refRe = /<itemref\b[^>]*\bidref\s*=\s*"([^"]+)"/g, ref;
            while ((ref = refRe.exec(spine[0]))) {
              var path = manifest[ref[1]];
              if (path && byName[path] && /\.(xhtml|html|htm)$/i.test(path)) names.push(path);
            }
            if (names.length) chapterNames = names;
          }
        }
      }
    } catch (e) { chapterNames = null; } // fall back to sorted order below

    if (!chapterNames) {
      chapterNames = entries
        .map(function (e) { return e.name; })
        .filter(function (name) { return /\.(xhtml|html|htm)$/i.test(name); })
        .sort();
    }
    if (!chapterNames.length) {
      return { text: '', files: [], warning: 'لم يُعثر على فصول XHTML داخل ملف EPUB' };
    }

    var parts = [];
    for (var i = 0; i < chapterNames.length; i++) {
      var text = htmlToText(await readText(chapterNames[i]));
      if (text) parts.push(text);
    }
    return {
      text: parts.join('\n\n'),
      files: chapterNames,
      warning: parts.length ? null : 'فصول EPUB فارغة أو غير قابلة للقراءة'
    };
  }

  // ---------- PDF ----------
  function pdfStringBytes(s) {
    // s includes the surrounding parentheses; returns raw bytes.
    var inner = s.slice(1, -1), out = [];
    for (var i = 0; i < inner.length; i++) {
      var ch = inner[i];
      if (ch === '\\' && i + 1 < inner.length) {
        var n = inner[++i];
        if (n === 'n') out.push(10);
        else if (n === 'r') out.push(13);
        else if (n === 't') out.push(9);
        else if (n === 'b') out.push(8);
        else if (n === 'f') out.push(12);
        else if (n === '(' || n === ')' || n === '\\') out.push(n.charCodeAt(0));
        else if (n >= '0' && n <= '7') {
          var oct = n;
          while (oct.length < 3 && inner[i + 1] >= '0' && inner[i + 1] <= '7') oct += inner[++i];
          out.push(parseInt(oct, 8) & 0xff);
        } else if (n === '\n' || n === '\r') {
          if (n === '\r' && inner[i + 1] === '\n') i++; // line continuation
        } else out.push(n.charCodeAt(0));
      } else {
        out.push(ch.charCodeAt(0) & 0xff);
      }
    }
    return new Uint8Array(out);
  }

  function hexBytes(hex) {
    var clean = hex.replace(/[^0-9a-fA-F]/g, '');
    if (clean.length % 2) clean += '0';
    var out = new Uint8Array(clean.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
    return out;
  }

  function decodePdfBytes(bytes) {
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }
    // Heuristic: UTF-16BE without BOM (every second byte zero, ASCII range)
    if (bytes.length >= 4 && bytes.length % 2 === 0) {
      var zeros = 0;
      for (var i = 0; i < bytes.length; i += 2) if (bytes[i] === 0) zeros++;
      if (zeros === bytes.length / 2) return new TextDecoder('utf-16be').decode(bytes);
    }
    return latin1(bytes);
  }

  function pdfContentText(content) {
    var out = [];
    var re = /(\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>|\[(?:\\.|[^\]\\])*\])\s*(Tj|TJ|'|")|\b(Td|TD|T\*|ET)\b/g;
    var m;
    while ((m = re.exec(content))) {
      if (m[3]) { out.push('\n'); continue; }
      var operand = m[1], chunk = '';
      if (operand[0] === '(') {
        chunk = decodePdfBytes(pdfStringBytes(operand));
      } else if (operand[0] === '<') {
        chunk = decodePdfBytes(hexBytes(operand.slice(1, -1)));
      } else { // TJ array: strings + kerning numbers (very negative = word gap)
        var inner = /(\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>)|(-?\d+(?:\.\d+)?)/g, t;
        while ((t = inner.exec(operand))) {
          if (t[1]) {
            chunk += t[1][0] === '('
              ? decodePdfBytes(pdfStringBytes(t[1]))
              : decodePdfBytes(hexBytes(t[1].slice(1, -1)));
          } else if (parseFloat(t[2]) < -250) {
            chunk += ' ';
          }
        }
      }
      if (chunk) {
        out.push(chunk);
        if (!/[\s]$/.test(chunk)) out.push(' ');
      }
    }
    return out.join('')
      .split('\n')
      .map(function (line) { return line.replace(/[ \t]+/g, ' ').trim(); })
      .filter(Boolean)
      .join('\n');
  }

  // extractPdfText(arrayBuffer) -> {text, warning}
  async function extractPdfText(arrayBuffer) {
    var bytes = toBytes(arrayBuffer);
    var raw = latin1(bytes);
    if (raw.slice(0, 5) !== '%PDF-') {
      return { text: '', warning: 'هذا الملف ليس PDF صالحاً (لا يبدأ بـ %PDF-)' };
    }
    var encrypted = /\/Encrypt\b/.test(raw);
    var texts = [], streamCount = 0, failed = 0;
    var pos = 0;
    for (;;) {
      var sIdx = raw.indexOf('stream', pos);
      if (sIdx < 0) break;
      if (raw.slice(Math.max(0, sIdx - 3), sIdx) === 'end') { pos = sIdx + 6; continue; }
      var dataStart = sIdx + 6;
      if (raw[dataStart] === '\r' && raw[dataStart + 1] === '\n') dataStart += 2;
      else if (raw[dataStart] === '\n' || raw[dataStart] === '\r') dataStart += 1;
      else { pos = sIdx + 6; continue; }
      var eIdx = raw.indexOf('endstream', dataStart);
      if (eIdx < 0) break;
      var dataEnd = eIdx;
      while (dataEnd > dataStart && (raw[dataEnd - 1] === '\n' || raw[dataEnd - 1] === '\r')) dataEnd--;
      var dict = raw.slice(Math.max(0, sIdx - 1024), sIdx);
      var data = bytes.subarray(dataStart, dataEnd);
      streamCount++;
      try {
        var contentBytes = /FlateDecode/.test(dict) ? await inflate(data, 'deflate') : data;
        var text = pdfContentText(latin1(contentBytes));
        if (text) texts.push(text);
      } catch (e) { failed++; }
      pos = eIdx + 9;
    }
    var text2 = texts.join('\n');
    var warning = null;
    if (!text2) {
      warning = encrypted
        ? 'ملف PDF محمي/مشفر؛ لا يمكن استخراج نصه بهذه الأداة البسيطة'
        : 'لم يُستخرج أي نص: قد يكون الكتاب ممسوحاً ضوئياً (صور) ويحتاج OCR، أو يستخدم ترميز خطوط خاصاً لا تفكّه هذه الأداة البسيطة';
    } else if (failed) {
      warning = 'تعذّر فك ضغط ' + failed + ' من تدفقات PDF؛ النص المستخرج قد يكون ناقصاً';
    }
    return { text: text2, warning: warning, streams: streamCount };
  }

  // ---------- FEN hunting ----------
  function validRank(rank) {
    if (/[1-8]{2}/.test(rank)) return false; // canonical FEN: no adjacent digits
    var sum = 0;
    for (var i = 0; i < rank.length; i++) {
      var ch = rank[i];
      sum += (ch >= '1' && ch <= '8') ? ch.charCodeAt(0) - 48 : 1;
    }
    return sum === 8;
  }

  // findFensInText(text) -> [fen, ...] unique, in order of appearance.
  // Board-only FENs are completed with ' w - - 0 1'.
  function findFensInText(text) {
    if (!text) return [];
    var rank = '[pnbrqkPNBRQK1-8]+';
    var re = new RegExp(
      '(' + rank + '(?:\\s*/\\s*' + rank + '){7})' +
      '(?:\\s+([wb])\\b' +
        '(?:\\s+(-|[KQkq]{1,4}|[A-Ha-h]{1,4})(?![A-Za-z0-9])' +
          '(?:\\s+(-|[a-h][36])(?![A-Za-z0-9])' +
            '(?:\\s+(\\d+)\\b(?:\\s+(\\d+)\\b)?)?' +
          ')?' +
        ')?' +
      ')?', 'g');
    var found = [], seen = {}, m;
    while ((m = re.exec(String(text)))) {
      var ranks = m[1].split('/').map(function (r) { return r.trim(); });
      if (ranks.length !== 8 || !ranks.every(validRank)) continue;
      var board = ranks.join('/');
      if (!/[pnbrqkPNBRQK]/.test(board)) continue;              // empty board
      if (/[pP]/.test(ranks[0]) || /[pP]/.test(ranks[7])) continue; // pawn on back rank
      var fen = board + ' ' + (m[2] || 'w') + ' ' + (m[3] || '-') + ' ' +
                (m[4] || '-') + ' ' + (m[5] || '0') + ' ' + (m[6] || '1');
      if (!seen[fen]) { seen[fen] = true; found.push(fen); }
    }
    return found;
  }

  // ---------- OCR interface (not built in) ----------
  // ocrImage(file, options?) -> {text, fens, error}
  // Works only when the app itself has loaded Tesseract.js (window.Tesseract).
  async function ocrImage(file, options) {
    options = options || {};
    var T = global.Tesseract;
    if (!T || typeof T.recognize !== 'function') {
      return {
        text: '', fens: [],
        error: 'OCR غير مدمج في التطبيق: حمّل مكتبة Tesseract.js أولاً (window.Tesseract) ثم أعد المحاولة'
      };
    }
    try {
      var result = await T.recognize(file, options.lang || 'ara+eng', options.tesseractOptions);
      var text = (result && result.data && result.data.text) || (result && result.text) || '';
      return { text: text, fens: findFensInText(text), error: null };
    } catch (e) {
      return { text: '', fens: [], error: 'فشل OCR: ' + (e && e.message ? e.message : e) };
    }
  }

  var api = {
    extractEpubText: extractEpubText,
    extractPdfText: extractPdfText,
    findFensInText: findFensInText,
    ocrImage: ocrImage,
    htmlToText: htmlToText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Q2KBooks = api;
})(typeof window !== 'undefined' ? window : globalThis);
