/*
 * Chess Q2K — themes.js
 * Arabic RTL WebView module: board themes, piece sets (Unicode glyphs + CSS),
 * and app themes. No external images, no copied artwork.
 * Usage (browser):  window.Q2KThemes.boardThemes / .pieceHTML('K','classic')
 * Usage (Node):     const Q2KThemes = require('./themes.js');
 */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Glyphs: piece -> Unicode chess symbol (white outline / black solid) */
  /* ------------------------------------------------------------------ */
  var glyphs = {
    K: '\u2654', Q: '\u2655', R: '\u2656', B: '\u2657', N: '\u2658', P: '\u2659',
    k: '\u265A', q: '\u265B', r: '\u265C', b: '\u265D', n: '\u265E', p: '\u265F',
    // Aliases commonly used by board code (wK/bK style)
    wK: '\u2654', wQ: '\u2655', wR: '\u2656', wB: '\u2657', wN: '\u2658', wP: '\u2659',
    bK: '\u265A', bQ: '\u265B', bR: '\u265C', bB: '\u265D', bN: '\u265E', bP: '\u265F',
    white: { K: '\u2654', Q: '\u2655', R: '\u2656', B: '\u2657', N: '\u2658', P: '\u2659' },
    black: { K: '\u265A', Q: '\u265B', R: '\u265C', B: '\u265D', N: '\u265E', P: '\u265F' }
  };

  /* ------------------------------------------------------------------ */
  /* Board themes (>=30). pattern: none|wood|marble|dots|grid|diagonal  */
  /* ------------------------------------------------------------------ */
  var boardThemes = [
    { id: 'classic-wood',   nameAr: 'خشبي كلاسيكي',    light: '#F0D9B5', dark: '#B58863', accent: '#8B5E34', pattern: 'wood' },
    { id: 'dark-walnut',    nameAr: 'جوز داكن',        light: '#E8D0B0', dark: '#7A4A2B', accent: '#4E2C17', pattern: 'wood' },
    { id: 'light-maple',    nameAr: 'قيقب فاتح',       light: '#FAEFD8', dark: '#D9A066', accent: '#B97A3C', pattern: 'wood' },
    { id: 'tournament-green', nameAr: 'أخضر البطولات', light: '#EEEED2', dark: '#769656', accent: '#4E7A3A', pattern: 'none' },
    { id: 'emerald',        nameAr: 'زمردي',           light: '#E6F2E4', dark: '#2E7D5B', accent: '#14532D', pattern: 'dots' },
    { id: 'forest',         nameAr: 'غابة',            light: '#DDE8CB', dark: '#5B7F4E', accent: '#2F4A26', pattern: 'wood' },
    { id: 'mint',           nameAr: 'نعناعي',          light: '#F2FBF5', dark: '#7FC8A9', accent: '#2F8F6E', pattern: 'dots' },
    { id: 'ocean',          nameAr: 'محيط',            light: '#DEEAF6', dark: '#4A7FB5', accent: '#1D4E79', pattern: 'diagonal' },
    { id: 'deep-sea',       nameAr: 'أعماق البحر',     light: '#CFE3EC', dark: '#1F4E5F', accent: '#0B2E3A', pattern: 'marble' },
    { id: 'sky',            nameAr: 'سماوي',           light: '#EFF6FF', dark: '#7FB2E5', accent: '#2563EB', pattern: 'none' },
    { id: 'midnight-blue',  nameAr: 'أزرق منتصف الليل', light: '#C9D4E8', dark: '#2B3A67', accent: '#F5C542', pattern: 'dots' },
    { id: 'royal-purple',   nameAr: 'بنفسجي ملكي',     light: '#EDE7F6', dark: '#6A4C93', accent: '#3B2566', pattern: 'diagonal' },
    { id: 'lavender',       nameAr: 'خزامى',           light: '#F5F0FA', dark: '#B39DDB', accent: '#6A4C93', pattern: 'dots' },
    { id: 'plum',           nameAr: 'برقوقي',          light: '#F3E5E8', dark: '#7B2D4B', accent: '#4A1226', pattern: 'marble' },
    { id: 'black-gold',     nameAr: 'أسود وذهبي',      light: '#E8DCC0', dark: '#1C1C1E', accent: '#D4AF37', pattern: 'diagonal' },
    { id: 'onyx',           nameAr: 'عقيق أسود',       light: '#D8D8D8', dark: '#2B2B2B', accent: '#9E9E9E', pattern: 'marble' },
    { id: 'charcoal',       nameAr: 'فحمي',            light: '#E5E7EB', dark: '#4B5563', accent: '#111827', pattern: 'grid' },
    { id: 'marble-white',   nameAr: 'رخام أبيض',       light: '#F8F8F6', dark: '#B8BDC4', accent: '#6B7280', pattern: 'marble' },
    { id: 'marble-rose',    nameAr: 'رخام وردي',       light: '#FBEFEF', dark: '#C98A94', accent: '#8E4A57', pattern: 'marble' },
    { id: 'sunset',         nameAr: 'غروب',            light: '#FDEBD0', dark: '#E07A3F', accent: '#9C4221', pattern: 'diagonal' },
    { id: 'desert',         nameAr: 'صحراوي',          light: '#F7E8C3', dark: '#C99B5F', accent: '#8A5A2B', pattern: 'dots' },
    { id: 'terracotta',     nameAr: 'طيني',            light: '#F6E3D4', dark: '#B4654A', accent: '#6E3320', pattern: 'wood' },
    { id: 'crimson',        nameAr: 'قرمزي',           light: '#F9E8E8', dark: '#A63D40', accent: '#5F1F22', pattern: 'none' },
    { id: 'ruby-night',     nameAr: 'ياقوت ليلي',      light: '#E8D8DC', dark: '#571C2E', accent: '#D4AF37', pattern: 'dots' },
    { id: 'coral',          nameAr: 'مرجاني',          light: '#FFF1E6', dark: '#F08A6B', accent: '#C2512F', pattern: 'dots' },
    { id: 'peach',          nameAr: 'خوخي',            light: '#FFF4E5', dark: '#F2B880', accent: '#C97B3D', pattern: 'none' },
    { id: 'olive',          nameAr: 'زيتوني',          light: '#EFF0DC', dark: '#8A8B5C', accent: '#55562E', pattern: 'grid' },
    { id: 'sage',           nameAr: 'مريمية',          light: '#EEF3EE', dark: '#9CAF88', accent: '#5F7355', pattern: 'none' },
    { id: 'teal',           nameAr: 'فيروزي',          light: '#E0F2F1', dark: '#2A9D8F', accent: '#14524A', pattern: 'diagonal' },
    { id: 'turquoise-sand', nameAr: 'فيروز ورمل',      light: '#F7ECD2', dark: '#3AA6A0', accent: '#1B5E5A', pattern: 'dots' },
    { id: 'slate',          nameAr: 'أردوازي',         light: '#E2E8F0', dark: '#64748B', accent: '#1E293B', pattern: 'grid' },
    { id: 'steel',          nameAr: 'فولاذي',          light: '#EDF2F7', dark: '#718096', accent: '#2D3748', pattern: 'grid' },
    { id: 'paper',          nameAr: 'ورقي',            light: '#FDF6E3', dark: '#D8C7A3', accent: '#8A7A52', pattern: 'grid' },
    { id: 'newspaper',      nameAr: 'صحيفة',           light: '#F5F5F0', dark: '#8D8D84', accent: '#333333', pattern: 'grid' },
    { id: 'neon-night',     nameAr: 'نيون ليلي',       light: '#2A2D4A', dark: '#14162B', accent: '#00E5FF', pattern: 'dots' },
    { id: 'candy',          nameAr: 'حلوى',            light: '#FFF0F6', dark: '#F49AC1', accent: '#C2437E', pattern: 'dots' },
    { id: 'coffee',         nameAr: 'قهوة',            light: '#EFE0D0', dark: '#6F4E37', accent: '#3B2416', pattern: 'wood' },
    { id: 'ice',            nameAr: 'جليدي',           light: '#F4FBFF', dark: '#A8D8EA', accent: '#3E7CB1', pattern: 'marble' }
  ];

  /* ------------------------------------------------------------------ */
  /* Piece sets (>=12). Unicode glyphs styled with fill/gradient,       */
  /* stroke (-webkit-text-stroke) and text-shadow. No external images.  */
  /* fill may be a hex colour or a CSS linear-gradient of hex colours.  */
  /* ------------------------------------------------------------------ */
  var SYMBOL_FONTS = '"Segoe UI Symbol","Noto Sans Symbols 2","DejaVu Sans",sans-serif';
  var SERIF_FONTS = 'Georgia,"Times New Roman","Noto Serif",serif';

  var pieceSets = [
    { id: 'classic', nameAr: 'كلاسيكي',
      white: { fill: '#FFFFFF', stroke: '#1A1A1A', shadow: '0 2px 3px rgba(0,0,0,0.45)' },
      black: { fill: '#1A1A1A', stroke: '#000000', shadow: '0 2px 3px rgba(0,0,0,0.55)' },
      fontFamily: SYMBOL_FONTS, scale: 1.0 },
    { id: 'royal-gold', nameAr: 'ذهبي ملكي',
      white: { fill: 'linear-gradient(160deg,#FFF7D6 0%,#F5D76E 45%,#B8860B 100%)', stroke: '#7A5A00', shadow: '0 2px 4px rgba(122,90,0,0.55)' },
      black: { fill: 'linear-gradient(160deg,#4A3A12 0%,#1C1608 60%,#000000 100%)', stroke: '#D4AF37', shadow: '0 2px 4px rgba(0,0,0,0.7)' },
      fontFamily: SERIF_FONTS, scale: 1.05 },
    { id: 'silver', nameAr: 'فضي',
      white: { fill: 'linear-gradient(160deg,#FFFFFF 0%,#D9DEE6 50%,#9AA5B5 100%)', stroke: '#4B5563', shadow: '0 2px 4px rgba(75,85,99,0.5)' },
      black: { fill: 'linear-gradient(160deg,#5B6472 0%,#23272F 60%,#0B0D10 100%)', stroke: '#C0C8D4', shadow: '0 2px 4px rgba(0,0,0,0.65)' },
      fontFamily: SYMBOL_FONTS, scale: 1.0 },
    { id: 'wooden', nameAr: 'خشبي',
      white: { fill: 'linear-gradient(160deg,#F3DDBB 0%,#D9A066 55%,#A96F35 100%)', stroke: '#5C3A17', shadow: '0 3px 4px rgba(92,58,23,0.5)' },
      black: { fill: 'linear-gradient(160deg,#8A5A33 0%,#4E2C17 60%,#2A1608 100%)', stroke: '#1F1005', shadow: '0 3px 4px rgba(0,0,0,0.6)' },
      fontFamily: SERIF_FONTS, scale: 1.02 },
    { id: 'marble', nameAr: 'رخامي',
      white: { fill: 'linear-gradient(150deg,#FFFFFF 0%,#EDEEF0 45%,#C9CDD4 100%)', stroke: '#6B7280', shadow: '0 2px 5px rgba(107,114,128,0.45)' },
      black: { fill: 'linear-gradient(150deg,#6B7280 0%,#2F343B 50%,#101216 100%)', stroke: '#D7DBE0', shadow: '0 2px 5px rgba(0,0,0,0.6)' },
      fontFamily: SERIF_FONTS, scale: 1.0 },
    { id: 'obsidian', nameAr: 'سبجي',
      white: { fill: '#F2F2F2', stroke: '#111111', shadow: '0 1px 2px rgba(0,0,0,0.6)' },
      black: { fill: 'linear-gradient(160deg,#3A3A3A 0%,#0A0A0A 70%)', stroke: '#666666', shadow: '0 2px 6px rgba(0,0,0,0.8)' },
      fontFamily: SYMBOL_FONTS, scale: 1.08 },
    { id: 'emerald', nameAr: 'زمردي',
      white: { fill: 'linear-gradient(160deg,#F2FFF7 0%,#B9E7CC 50%,#5FAF82 100%)', stroke: '#14532D', shadow: '0 2px 4px rgba(20,83,45,0.5)' },
      black: { fill: 'linear-gradient(160deg,#1E6B4A 0%,#0B3524 65%,#04170F 100%)', stroke: '#7FD1A8', shadow: '0 2px 4px rgba(0,0,0,0.65)' },
      fontFamily: SYMBOL_FONTS, scale: 1.0 },
    { id: 'ruby', nameAr: 'ياقوتي',
      white: { fill: 'linear-gradient(160deg,#FFF2F2 0%,#F3B8C6 50%,#C95D7B 100%)', stroke: '#7A1F3D', shadow: '0 2px 4px rgba(122,31,61,0.5)' },
      black: { fill: 'linear-gradient(160deg,#8E2447 0%,#4A0E24 65%,#1E0510 100%)', stroke: '#F0A8BC', shadow: '0 2px 4px rgba(0,0,0,0.65)' },
      fontFamily: SERIF_FONTS, scale: 1.03 },
    { id: 'sapphire', nameAr: 'ياقوت أزرق',
      white: { fill: 'linear-gradient(160deg,#F0F7FF 0%,#BCD6F7 50%,#6FA3DC 100%)', stroke: '#1D4E79', shadow: '0 2px 4px rgba(29,78,121,0.5)' },
      black: { fill: 'linear-gradient(160deg,#2B5EA8 0%,#122F5C 65%,#050F24 100%)', stroke: '#A9C8F0', shadow: '0 2px 4px rgba(0,0,0,0.65)' },
      fontFamily: SYMBOL_FONTS, scale: 1.0 },
    { id: 'neon', nameAr: 'نيون',
      white: { fill: '#EFFFFF', stroke: '#00B8CC', shadow: '0 0 6px rgba(0,229,255,0.85),0 0 14px rgba(0,229,255,0.45)' },
      black: { fill: '#1A0B2E', stroke: '#FF2FB3', shadow: '0 0 6px rgba(255,47,179,0.85),0 0 14px rgba(255,47,179,0.45)' },
      fontFamily: SYMBOL_FONTS, scale: 1.05 },
    { id: 'pastel', nameAr: 'باستيل',
      white: { fill: 'linear-gradient(160deg,#FFFFFF 0%,#FFE9F3 55%,#F7C8DC 100%)', stroke: '#B56B8C', shadow: '0 2px 3px rgba(181,107,140,0.4)' },
      black: { fill: 'linear-gradient(160deg,#CDB4E8 0%,#8E7CC3 60%,#5B4A8A 100%)', stroke: '#3E2F63', shadow: '0 2px 3px rgba(62,47,99,0.5)' },
      fontFamily: SYMBOL_FONTS, scale: 0.97 },
    { id: 'fiery', nameAr: 'ناري',
      white: { fill: 'linear-gradient(170deg,#FFF3C4 0%,#FFB347 50%,#E07A3F 100%)', stroke: '#8A3B12', shadow: '0 2px 5px rgba(224,122,63,0.6)' },
      black: { fill: 'linear-gradient(170deg,#7A1F12 0%,#3D0A06 65%,#140202 100%)', stroke: '#FF9A5C', shadow: '0 2px 5px rgba(0,0,0,0.7)' },
      fontFamily: SERIF_FONTS, scale: 1.04 },
    { id: 'ice', nameAr: 'جليدي',
      white: { fill: 'linear-gradient(160deg,#FFFFFF 0%,#DFF4FF 50%,#9FD4EE 100%)', stroke: '#3E7CB1', shadow: '0 2px 4px rgba(62,124,177,0.45)' },
      black: { fill: 'linear-gradient(160deg,#4E86B8 0%,#1E3E63 65%,#08182E 100%)', stroke: '#CFEAFF', shadow: '0 2px 4px rgba(0,0,0,0.6)' },
      fontFamily: SYMBOL_FONTS, scale: 1.0 },
    { id: 'monochrome', nameAr: 'أحادي اللون',
      white: { fill: '#FFFFFF', stroke: '#000000', shadow: 'none' },
      black: { fill: '#000000', stroke: '#FFFFFF', shadow: 'none' },
      fontFamily: SYMBOL_FONTS, scale: 0.95 },
    { id: 'bronze', nameAr: 'برونزي',
      white: { fill: 'linear-gradient(160deg,#F7E3C3 0%,#D9A066 45%,#9C6B30 100%)', stroke: '#5C3A17', shadow: '0 2px 4px rgba(92,58,23,0.55)' },
      black: { fill: 'linear-gradient(160deg,#6E4A24 0%,#33200E 65%,#140B03 100%)', stroke: '#E0B87F', shadow: '0 2px 4px rgba(0,0,0,0.65)' },
      fontFamily: SERIF_FONTS, scale: 1.01 },
    { id: 'violet-royal', nameAr: 'بنفسجي ملكي',
      white: { fill: 'linear-gradient(160deg,#FBF7FF 0%,#DDD0F5 50%,#A98BD8 100%)', stroke: '#4A2E7A', shadow: '0 2px 4px rgba(74,46,122,0.5)' },
      black: { fill: 'linear-gradient(160deg,#5B3E99 0%,#2A1752 65%,#0E0622 100%)', stroke: '#CDB8F5', shadow: '0 2px 4px rgba(0,0,0,0.65)' },
      fontFamily: SERIF_FONTS, scale: 1.02 }
  ];

  /* ------------------------------------------------------------------ */
  /* App themes (>=6)                                                    */
  /* ------------------------------------------------------------------ */
  var appThemes = [
    { id: 'dark-classic', nameAr: 'داكن كلاسيكي', bg: '#121212', surface: '#1E1E1E', text: '#F5F5F5', accent: '#D4AF37' },
    { id: 'light-classic', nameAr: 'فاتح كلاسيكي', bg: '#FAFAF7', surface: '#FFFFFF', text: '#1A1A1A', accent: '#769656' },
    { id: 'midnight', nameAr: 'منتصف الليل', bg: '#0B1026', surface: '#161D3D', text: '#E8ECFA', accent: '#00E5FF' },
    { id: 'forest-dark', nameAr: 'غابة داكنة', bg: '#0E1A12', surface: '#18281D', text: '#E6F2E4', accent: '#7FC8A9' },
    { id: 'warm-paper', nameAr: 'ورق دافئ', bg: '#F7F0E1', surface: '#FFFDF6', text: '#3B2F23', accent: '#B58863' },
    { id: 'royal-purple-app', nameAr: 'بنفسجي ملكي', bg: '#1B1030', surface: '#2A1B4A', text: '#F1EAFC', accent: '#B39DDB' },
    { id: 'ocean-app', nameAr: 'محيطي', bg: '#0A1E33', surface: '#12314F', text: '#E3F0FA', accent: '#4AA3E0' },
    { id: 'sunset-app', nameAr: 'غروب دافئ', bg: '#241318', surface: '#38202A', text: '#FBEDE6', accent: '#F08A6B' }
  ];

  /* ------------------------------------------------------------------ */
  /* Helpers                                                             */
  /* ------------------------------------------------------------------ */
  function findById(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function getBoardTheme(id) { return findById(boardThemes, id) || boardThemes[0]; }
  function getPieceSet(id) { return findById(pieceSets, id) || pieceSets[0]; }
  function getAppTheme(id) { return findById(appThemes, id) || appThemes[0]; }

  // Normalise piece input: 'K'|'k'|'wK'|'bK'|'white-king'|'black-queen'|...
  function parsePiece(piece) {
    if (!piece || typeof piece !== 'string') return null;
    var s = piece.trim();
    if (/^[KQRBNPkqrbnp]$/.test(s)) {
      return { type: s.toUpperCase(), color: s === s.toUpperCase() ? 'white' : 'black' };
    }
    var m = s.match(/^([wb])([KQRBNP])$/i);
    if (m) return { type: m[2].toUpperCase(), color: m[1].toLowerCase() === 'w' ? 'white' : 'black' };
    var names = { king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: 'P' };
    m = s.toLowerCase().match(/^(white|black)[-_ ]?(king|queen|rook|bishop|knight|pawn)$/);
    if (m) return { type: names[m[2]], color: m[1] };
    return null;
  }

  function escapeAttr(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  /**
   * pieceHTML(piece, setId[, sizePx]) -> <span> with inline style.
   * Gradient fills use background-clip:text; solid fills use color.
   * Unknown piece -> empty span. Unknown set -> classic.
   */
  function pieceHTML(piece, setId, sizePx) {
    var parsed = parsePiece(piece);
    if (!parsed) return '<span class="q2k-piece q2k-piece-empty" aria-hidden="true"></span>';
    var set = getPieceSet(setId);
    var side = parsed.color === 'white' ? set.white : set.black;
    var glyph = glyphs[parsed.color][parsed.type];
    var size = (typeof sizePx === 'number' && sizePx > 0) ? sizePx : null;

    var styles = [
      'display:inline-flex', 'align-items:center', 'justify-content:center',
      'line-height:1', 'user-select:none', '-webkit-user-select:none',
      'font-family:' + set.fontFamily,
      'transform:scale(' + set.scale + ')',
      '-webkit-text-stroke:1.2px ' + side.stroke,
      'text-shadow:' + side.shadow
    ];
    if (size) styles.push('font-size:' + size + 'px', 'width:' + size + 'px', 'height:' + size + 'px');
    if (/gradient\(/.test(side.fill)) {
      styles.push('background:' + side.fill,
        '-webkit-background-clip:text', 'background-clip:text',
        '-webkit-text-fill-color:transparent', 'color:transparent');
    } else {
      styles.push('color:' + side.fill);
    }
    var label = (parsed.color === 'white' ? 'أبيض ' : 'أسود ') + parsed.type;
    return '<span class="q2k-piece q2k-piece-' + parsed.color + '" data-piece="' +
      escapeAttr(parsed.color === 'white' ? parsed.type : parsed.type.toLowerCase()) +
      '" data-set="' + escapeAttr(set.id) + '" role="img" aria-label="' + escapeAttr(label) +
      '" style="' + escapeAttr(styles.join(';')) + '">' + glyph + '</span>';
  }

  // Pattern overlay (CSS background-image value) tinted by the accent colour.
  function patternBackground(theme) {
    var a = theme.accent;
    switch (theme.pattern) {
      case 'wood':
        return 'repeating-linear-gradient(92deg, rgba(0,0,0,0.06) 0 2px, transparent 2px 9px),' +
               'repeating-linear-gradient(88deg, rgba(255,255,255,0.05) 0 3px, transparent 3px 14px)';
      case 'marble':
        return 'radial-gradient(ellipse at 20% 30%, rgba(255,255,255,0.35), transparent 55%),' +
               'radial-gradient(ellipse at 80% 75%, rgba(0,0,0,0.10), transparent 50%),' +
               'linear-gradient(125deg, transparent 42%, rgba(255,255,255,0.22) 48%, transparent 55%)';
      case 'dots':
        return 'radial-gradient(circle, ' + a + '33 1.5px, transparent 1.6px)';
      case 'grid':
        return 'linear-gradient(rgba(0,0,0,0.07) 1px, transparent 1px),' +
               'linear-gradient(90deg, rgba(0,0,0,0.07) 1px, transparent 1px)';
      case 'diagonal':
        return 'repeating-linear-gradient(45deg, rgba(255,255,255,0.07) 0 6px, transparent 6px 12px)';
      case 'none':
      default:
        return 'none';
    }
  }
  function patternSize(theme) {
    if (theme.pattern === 'dots') return '14px 14px';
    if (theme.pattern === 'grid') return '12px 12px';
    return 'auto';
  }

  /**
   * boardCSS(themeId) -> colours + pattern + CSS variables.
   * Apply as: Object.assign(el.style, ...) per variable, or use cssText
   * inside a style rule. Light/dark squares: background-color + overlay.
   */
  function boardCSS(themeId) {
    var t = getBoardTheme(themeId);
    var bgImage = patternBackground(t);
    var bgSize = patternSize(t);
    var variables = {
      '--q2k-light': t.light,
      '--q2k-dark': t.dark,
      '--q2k-accent': t.accent,
      '--q2k-board-pattern': bgImage,
      '--q2k-board-pattern-size': bgSize
    };
    var cssText = Object.keys(variables).map(function (k) {
      return k + ':' + variables[k] + ';';
    }).join('');
    return {
      id: t.id, nameAr: t.nameAr, pattern: t.pattern,
      light: t.light, dark: t.dark, accent: t.accent,
      backgroundImage: bgImage, backgroundSize: bgSize,
      lightSquare: { backgroundColor: t.light, backgroundImage: bgImage, backgroundSize: bgSize },
      darkSquare: { backgroundColor: t.dark, backgroundImage: bgImage, backgroundSize: bgSize },
      variables: variables, cssVariables: variables, cssText: cssText
    };
  }

  /** appCSS(themeId) -> app colours as CSS variables (bonus helper). */
  function appCSS(themeId) {
    var t = getAppTheme(themeId);
    var variables = {
      '--q2k-bg': t.bg, '--q2k-surface': t.surface,
      '--q2k-text': t.text, '--q2k-app-accent': t.accent
    };
    return {
      id: t.id, nameAr: t.nameAr, bg: t.bg, surface: t.surface,
      text: t.text, accent: t.accent, variables: variables,
      cssText: Object.keys(variables).map(function (k) {
        return k + ':' + variables[k] + ';';
      }).join('')
    };
  }

  var Q2KThemes = {
    boardThemes: boardThemes,
    pieceSets: pieceSets,
    appThemes: appThemes,
    glyphs: glyphs,
    pieceHTML: pieceHTML,
    boardCSS: boardCSS,
    appCSS: appCSS,
    getBoardTheme: getBoardTheme,
    getPieceSet: getPieceSet,
    getAppTheme: getAppTheme,
    parsePiece: parsePiece,
    comboCount: boardThemes.length * pieceSets.length
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Q2KThemes;
  if (global) global.Q2KThemes = Q2KThemes;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
