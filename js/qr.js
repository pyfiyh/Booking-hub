/* Minimal QR code generator (byte mode, error-correction level M, versions 1-10).
   No dependencies, works offline. Usage: qrSvg("https://...", {margin: 4}) -> SVG string. */
(function () {
  var ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];   // level M, index = version
  var NUM_BLOCKS    = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];

  function rawModules(ver) {
    var r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var a = Math.floor(ver / 7) + 2;
      r -= (25 * a - 10) * a - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }
  function dataCodewords(ver) { return Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ver] * NUM_BLOCKS[ver]; }

  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; }
    return z;
  }
  function rsDivisor(degree) {
    var result = []; for (var i = 0; i < degree; i++) result.push(0);
    result[degree - 1] = 1;
    var root = 1;
    for (var i2 = 0; i2 < degree; i2++) {
      for (var j = 0; j < degree; j++) {
        result[j] = gfMul(result[j], root);
        if (j + 1 < degree) result[j] ^= result[j + 1];
      }
      root = gfMul(root, 2);
    }
    return result;
  }
  function rsRemainder(data, divisor) {
    var result = divisor.map(function () { return 0; });
    data.forEach(function (b) {
      var factor = b ^ result.shift();
      result.push(0);
      divisor.forEach(function (c, i) { result[i] ^= gfMul(c, factor); });
    });
    return result;
  }
  function bit(x, i) { return ((x >>> i) & 1) !== 0; }

  function encodeData(bytes) {
    var ver, capBits;
    for (ver = 1; ver <= 10; ver++) {
      capBits = dataCodewords(ver) * 8;
      var need = 4 + (ver < 10 ? 8 : 16) + bytes.length * 8;
      if (need <= capBits) break;
    }
    if (ver > 10) throw new Error("Text too long for QR");
    var bits = [];
    function put(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    put(4, 4);                                   // byte mode
    put(bytes.length, ver < 10 ? 8 : 16);
    bytes.forEach(function (b) { put(b, 8); });
    put(0, Math.min(4, capBits - bits.length));  // terminator
    put(0, (8 - bits.length % 8) % 8);
    for (var pad = 0xEC; bits.length < capBits; pad ^= 0xEC ^ 0x11) put(pad, 8);
    var words = [];
    for (var i = 0; i < bits.length; i += 8) {
      var v = 0; for (var k = 0; k < 8; k++) v = (v << 1) | bits[i + k];
      words.push(v);
    }
    return { ver: ver, words: words };
  }

  function addEccAndInterleave(ver, data) {
    var nb = NUM_BLOCKS[ver], ecc = ECC_PER_BLOCK[ver];
    var raw = Math.floor(rawModules(ver) / 8);
    var shortCount = nb - raw % nb, shortLen = Math.floor(raw / nb);
    var blocks = [], div = rsDivisor(ecc), k = 0;
    for (var i = 0; i < nb; i++) {
      var len = shortLen - ecc + (i < shortCount ? 0 : 1);
      var dat = data.slice(k, k + len); k += len;
      var e = rsRemainder(dat, div);
      if (i < shortCount) dat.push(0);           // placeholder to align columns
      blocks.push(dat.concat(e));
    }
    var out = [];
    for (var col = 0; col < blocks[0].length; col++) {
      for (var b = 0; b < blocks.length; b++) {
        if (col !== shortLen - ecc || b >= shortCount) out.push(blocks[b][col]);
      }
    }
    return out;
  }

  function build(text) {
    var bytes = Array.from(new TextEncoder().encode(text));
    var enc = encodeData(bytes), ver = enc.ver, size = ver * 4 + 17;
    var codewords = addEccAndInterleave(ver, enc.words);

    var modules = [], isFn = [];
    for (var y = 0; y < size; y++) { modules.push(new Array(size).fill(false)); isFn.push(new Array(size).fill(false)); }
    function setFn(x, y, dark) { modules[y][x] = dark; isFn[y][x] = true; }

    for (var i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy)), xx = cx + dx, yy = cy + dy;
        if (xx >= 0 && xx < size && yy >= 0 && yy < size) setFn(xx, yy, dist !== 2 && dist !== 4);
      }
    }
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);

    var pos = [];
    if (ver > 1) {
      var n = Math.floor(ver / 7) + 2;
      var step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
      pos = [6];
      for (var p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p);
    }
    for (var a = 0; a < pos.length; a++) for (var b = 0; b < pos.length; b++) {
      if ((a === 0 && b === 0) || (a === 0 && b === pos.length - 1) || (a === pos.length - 1 && b === 0)) continue;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++)
        setFn(pos[a] + dx, pos[b] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }

    function drawFormat(mask) {
      var d = (0 << 3) | mask, rem = d;                      // level M = 0
      for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var bits = ((d << 10) | rem) ^ 0x5412;
      for (var i1 = 0; i1 <= 5; i1++) setFn(8, i1, bit(bits, i1));
      setFn(8, 7, bit(bits, 6)); setFn(8, 8, bit(bits, 7)); setFn(7, 8, bit(bits, 8));
      for (var i2 = 9; i2 < 15; i2++) setFn(14 - i2, 8, bit(bits, i2));
      for (var i3 = 0; i3 < 8; i3++) setFn(size - 1 - i3, 8, bit(bits, i3));
      for (var i4 = 8; i4 < 15; i4++) setFn(8, size - 15 + i4, bit(bits, i4));
      setFn(8, size - 8, true);
    }
    drawFormat(0);
    if (ver >= 7) {
      var rem = ver;
      for (var i5 = 0; i5 < 12; i5++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      var vb = (ver << 12) | rem;
      for (var i6 = 0; i6 < 18; i6++) {
        var c = bit(vb, i6), aa = size - 11 + i6 % 3, bb = Math.floor(i6 / 3);
        setFn(aa, bb, c); setFn(bb, aa, c);
      }
    }

    var k = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) for (var j = 0; j < 2; j++) {
        var x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? size - 1 - vert : vert;
        if (!isFn[y][x] && k < codewords.length * 8) { modules[y][x] = bit(codewords[k >>> 3], 7 - (k & 7)); k++; }
      }
    }

    function applyMask(mask) {
      for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) {
        var inv;
        switch (mask) {
          case 0: inv = (x + y) % 2 === 0; break;
          case 1: inv = y % 2 === 0; break;
          case 2: inv = x % 3 === 0; break;
          case 3: inv = (x + y) % 3 === 0; break;
          case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: inv = x * y % 2 + x * y % 3 === 0; break;
          case 6: inv = (x * y % 2 + x * y % 3) % 2 === 0; break;
          default: inv = ((x + y) % 2 + x * y % 3) % 2 === 0;
        }
        if (!isFn[y][x] && inv) modules[y][x] = !modules[y][x];
      }
    }
    function penalty() {
      var score = 0, dark = 0, x, y, run, line;
      for (y = 0; y < size; y++) { run = 1; for (x = 1; x < size; x++) { if (modules[y][x] === modules[y][x - 1]) { run++; if (run === 5) score += 3; else if (run > 5) score++; } else run = 1; } }
      for (x = 0; x < size; x++) { run = 1; for (y = 1; y < size; y++) { if (modules[y][x] === modules[y - 1][x]) { run++; if (run === 5) score += 3; else if (run > 5) score++; } else run = 1; } }
      for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) { var v = modules[y][x]; if (v === modules[y][x + 1] && v === modules[y + 1][x] && v === modules[y + 1][x + 1]) score += 3; }
      for (y = 0; y < size; y++) { line = ''; for (x = 0; x < size; x++) line += modules[y][x] ? '1' : '0'; score += 40 * (line.split('10111010000').length - 1 + line.split('00001011101').length - 1); }
      for (x = 0; x < size; x++) { line = ''; for (y = 0; y < size; y++) line += modules[y][x] ? '1' : '0'; score += 40 * (line.split('10111010000').length - 1 + line.split('00001011101').length - 1); }
      for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (modules[y][x]) dark++;
      score += Math.floor(Math.abs(dark * 100 / (size * size) - 50) / 5) * 10;
      return score;
    }
    var best = 0, bestScore = Infinity;
    for (var m = 0; m < 8; m++) {
      applyMask(m); drawFormat(m);
      var s = penalty();
      if (s < bestScore) { bestScore = s; best = m; }
      applyMask(m);                                    // undo
    }
    applyMask(best); drawFormat(best);
    return { size: size, modules: modules };
  }

  window.qrSvg = function (text, opts) {
    opts = opts || {};
    var qr = build(text), m = opts.margin == null ? 4 : opts.margin, dim = qr.size + m * 2, d = '';
    for (var y = 0; y < qr.size; y++) for (var x = 0; x < qr.size; x++)
      if (qr.modules[y][x]) d += 'M' + (x + m) + ' ' + (y + m) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + dim + ' ' + dim + '" shape-rendering="crispEdges" role="img" aria-label="QR code">' +
      '<rect width="100%" height="100%" fill="' + (opts.light || '#fff') + '"/><path d="' + d + '" fill="' + (opts.dark || '#000') + '"/></svg>';
  };
})();
