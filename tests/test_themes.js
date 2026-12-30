'use strict';
/* Chess Q2K — themes.js tests. Run: node tests/test_themes.js */
const assert = require('assert');
const path = require('path');

const T = require(path.join(__dirname, '..', 'assets', 'themes.js'));

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
function isColor(v) {
  if (typeof v !== 'string' || !v.trim()) return false;
  if (HEX.test(v.trim())) return true;
  // CSS gradient whose colour stops are all valid hex
  if (/^(linear|radial)-gradient\(/.test(v.trim())) {
    const hexes = v.match(/#[0-9a-fA-F]+/g) || [];
    return hexes.length >= 2 && hexes.every((h) => HEX.test(h));
  }
  return false;
}
function uniqueIds(list, label) {
  const ids = list.map((x) => x.id);
  assert(ids.every((id) => typeof id === 'string' && id.length > 0), label + ': empty id');
  assert.strictEqual(new Set(ids).size, ids.length, label + ': duplicate ids ' + ids.join(','));
}

check('exports shape', () => {
  for (const k of ['boardThemes', 'pieceSets', 'appThemes', 'glyphs', 'pieceHTML', 'boardCSS', 'comboCount']) {
    assert(k in T, 'missing export ' + k);
  }
  assert.strictEqual(typeof T.pieceHTML, 'function');
  assert.strictEqual(typeof T.boardCSS, 'function');
});

check('boardThemes >= 30, unique ids, valid fields/colors/patterns', () => {
  assert(T.boardThemes.length >= 30, 'boardThemes=' + T.boardThemes.length);
  uniqueIds(T.boardThemes, 'boardThemes');
  const patterns = new Set(['none', 'wood', 'marble', 'dots', 'grid', 'diagonal']);
  const used = new Set();
  for (const t of T.boardThemes) {
    assert(t.nameAr && /[\u0600-\u06FF]/.test(t.nameAr), t.id + ': nameAr not Arabic');
    for (const f of ['light', 'dark', 'accent']) assert(isColor(t[f]), t.id + '.' + f + ' invalid: ' + t[f]);
    assert.notStrictEqual(t.light.toLowerCase(), t.dark.toLowerCase(), t.id + ': light == dark');
    assert(patterns.has(t.pattern), t.id + ': bad pattern ' + t.pattern);
    used.add(t.pattern);
  }
  assert.strictEqual(used.size, patterns.size, 'not all patterns used: ' + [...used].join(','));
});

check('pieceSets >= 12, unique ids, valid white/black/font/scale', () => {
  assert(T.pieceSets.length >= 12, 'pieceSets=' + T.pieceSets.length);
  uniqueIds(T.pieceSets, 'pieceSets');
  for (const s of T.pieceSets) {
    assert(s.nameAr && /[\u0600-\u06FF]/.test(s.nameAr), s.id + ': nameAr not Arabic');
    for (const side of ['white', 'black']) {
      assert(s[side] && typeof s[side] === 'object', s.id + '.' + side + ' missing');
      assert(isColor(s[side].fill), s.id + '.' + side + '.fill invalid: ' + s[side].fill);
      assert(isColor(s[side].stroke), s.id + '.' + side + '.stroke invalid: ' + s[side].stroke);
      assert(typeof s[side].shadow === 'string' && s[side].shadow.length > 0, s.id + '.' + side + '.shadow');
    }
    assert(typeof s.fontFamily === 'string' && s.fontFamily.length > 0, s.id + ': fontFamily');
    assert(!/https?:|url\(/.test(s.fontFamily), s.id + ': external font reference');
    assert(typeof s.scale === 'number' && s.scale >= 0.7 && s.scale <= 1.3, s.id + ': scale ' + s.scale);
  }
});

check('appThemes >= 6, unique ids, valid colors', () => {
  assert(T.appThemes.length >= 6, 'appThemes=' + T.appThemes.length);
  uniqueIds(T.appThemes, 'appThemes');
  for (const t of T.appThemes) {
    assert(t.nameAr && /[\u0600-\u06FF]/.test(t.nameAr), t.id + ': nameAr not Arabic');
    for (const f of ['bg', 'surface', 'text', 'accent']) assert(isColor(t[f]), t.id + '.' + f + ' invalid: ' + t[f]);
  }
});

check('glyphs cover all white and black pieces', () => {
  const expected = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙',
                     k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  for (const [k, v] of Object.entries(expected)) assert.strictEqual(T.glyphs[k], v, 'glyph ' + k);
  for (const c of ['white', 'black']) {
    for (const p of 'KQRBNP') assert(T.glyphs[c][p], 'glyphs.' + c + '.' + p);
  }
});

check('comboCount = boards * pieces and >> 50', () => {
  assert.strictEqual(T.comboCount, T.boardThemes.length * T.pieceSets.length);
  assert(T.comboCount > 50, 'comboCount=' + T.comboCount);
});

check('pieceHTML renders styled span for every piece x every set', () => {
  for (const s of T.pieceSets) {
    for (const p of 'KQRBNPkqrbnp') {
      const html = T.pieceHTML(p, s.id);
      assert(html.startsWith('<span'), p + '/' + s.id + ': not a span');
      assert(html.includes(T.glyphs[p]), p + '/' + s.id + ': glyph missing');
      assert(html.includes('style="'), p + '/' + s.id + ': inline style missing');
      assert(html.includes('font-family:'), p + '/' + s.id + ': font missing');
      assert(!/https?:|<img/.test(html), p + '/' + s.id + ': external image');
    }
  }
  // Aliases + fallbacks + gradient clipping
  assert(T.pieceHTML('wK', 'classic').includes('♔'));
  assert(T.pieceHTML('bq', 'classic').includes('♛'));
  assert(T.pieceHTML('white-queen', 'classic').includes('♕'));
  assert(T.pieceHTML('K', 'no-such-set').includes('♔'), 'unknown set should fall back');
  assert(T.pieceHTML('X', 'classic').includes('q2k-piece-empty'), 'unknown piece -> empty span');
  assert(T.pieceHTML('K', 'royal-gold').includes('background-clip:text'), 'gradient fill should clip to text');
  assert(T.pieceHTML('K', 'classic', 48).includes('font-size:48px'), 'sizePx honoured');
});

check('boardCSS returns colors, pattern image and CSS variables', () => {
  for (const t of T.boardThemes) {
    const css = T.boardCSS(t.id);
    assert.strictEqual(css.light, t.light, t.id + ' light');
    assert.strictEqual(css.dark, t.dark, t.id + ' dark');
    assert.strictEqual(css.accent, t.accent, t.id + ' accent');
    assert.strictEqual(typeof css.backgroundImage, 'string');
    assert(css.backgroundImage.length > 0);
    if (t.pattern === 'none') assert.strictEqual(css.backgroundImage, 'none');
    else assert(/gradient\(/.test(css.backgroundImage), t.id + ': pattern image');
    assert.strictEqual(css.variables['--q2k-light'], t.light);
    assert(css.cssText.includes('--q2k-dark:' + t.dark), t.id + ': cssText');
  }
  assert.strictEqual(T.boardCSS('no-such-theme').id, T.boardThemes[0].id, 'unknown theme falls back');
});

console.log(
  '\nPASS ' + passed + ' checks | boardThemes=' + T.boardThemes.length +
  ' pieceSets=' + T.pieceSets.length + ' appThemes=' + T.appThemes.length +
  ' comboCount=' + T.comboCount
);
