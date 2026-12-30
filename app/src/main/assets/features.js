// Chess Q2K — features module (original code, written for Hadi's app).
// Pure functions where possible; no DOM, no network, no storage.
// Works in the browser (window.Q2KFeatures) and in Node (module.exports).
// Uses ChessLib (assets/chess.js) when available for SAN<->UCI conversion:
// in the browser it must be loaded before this file (or at any time before
// pgnToUci is called); in Node it is required lazily with a guarded try.
(function (global) {
  'use strict';

  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  function resolveChessLib() {
    if (global && global.ChessLib && global.ChessLib.Chess) return global.ChessLib;
    if (typeof require === 'function') {
      try { return require('./chess.js'); } catch (e) { /* fall through */ }
    }
    return null;
  }

  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }

  // ---------------------------------------------------------------- PGN ----

  // parsePGN(text) -> [{ tags:{...}, moves:[SAN,...], result }]
  // Supports multiple games, {comments}, ; line comments, nested (variations)
  // which are skipped safely, NAGs ($1), move numbers glued to SAN ("1.e4"),
  // annotation glyphs (! ? stripped), and results 1-0 / 0-1 / 1/2-1/2 / *.
  function parsePGN(text) {
    if (!text || typeof text !== 'string') return [];
    var src = text.replace(/^\uFEFF/, '');
    var games = [];
    var game = null;          // current game being built
    var movetextStarted = false;

    function newGame() {
      game = { tags: {}, moves: [], result: '*' };
      movetextStarted = false;
    }
    function flush() {
      if (game && (game.moves.length || Object.keys(game.tags).length)) {
        if (!game.result || game.result === '*') {
          if (game.tags.Result) game.result = game.tags.Result;
        }
        games.push(game);
      }
      game = null;
    }

    var i = 0, n = src.length;
    var tagRe = /^\[\s*([A-Za-z0-9_]+)\s+"((?:\\.|[^"\\])*)"\s*\]/;
    while (i < n) {
      var ch = src[i];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f') { i++; continue; }

      // Tag pair — a tag after movetext has started begins a new game.
      if (ch === '[') {
        var m = tagRe.exec(src.slice(i));
        if (m) {
          if (!game) newGame();
          else if (movetextStarted) { flush(); newGame(); }
          game.tags[m[1]] = m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
          i += m[0].length;
          continue;
        }
        i++; continue; // stray '[' — skip defensively
      }

      // {comment} — skipped (no nesting in PGN comments).
      if (ch === '{') {
        var end = src.indexOf('}', i + 1);
        i = end === -1 ? n : end + 1;
        continue;
      }
      // ; line comment, and % escape lines.
      if (ch === ';' || (ch === '%' && (i === 0 || src[i - 1] === '\n'))) {
        var eol = src.indexOf('\n', i);
        i = eol === -1 ? n : eol + 1;
        continue;
      }
      // (variation) — skipped with nesting; comments inside are honoured so a
      // ')' inside a comment cannot close the variation early.
      if (ch === '(') {
        var depth = 0;
        while (i < n) {
          var c = src[i];
          if (c === '{') {
            var ce = src.indexOf('}', i + 1);
            i = ce === -1 ? n : ce + 1;
            continue;
          }
          if (c === ';') {
            var le = src.indexOf('\n', i);
            i = le === -1 ? n : le + 1;
            continue;
          }
          if (c === '(') depth++;
          else if (c === ')') { depth--; if (depth === 0) { i++; break; } }
          i++;
        }
        continue;
      }
      if (ch === ')') { i++; continue; } // unbalanced — ignore

      // A word token: move number, SAN, NAG or result.
      var j = i;
      while (j < n && !/[\s{}();]/.test(src[j])) j++;
      var word = src.slice(i, j);
      i = j;
      if (!word) { i++; continue; }
      if (!game) newGame();

      if (/^\$\d+$/.test(word)) continue;                    // NAG
      word = word.replace(/^\d+\.+/, '');                    // "1." / "1..." prefix
      if (!word) continue;
      if (word === '1-0' || word === '0-1' || word === '1/2-1/2' || word === '*') {
        game.result = word;
        movetextStarted = true;
        continue;
      }
      // SAN: strip annotation glyphs, keep + and #.
      var san = word.replace(/[!?]+$/, '');
      if (!san) continue;
      game.moves.push(san);
      movetextStarted = true;
    }
    flush();
    return games;
  }

  function normalizeSan(san) {
    return String(san || '')
      .replace(/0/g, 'O')          // 0-0 -> O-O
      .replace(/[!?+#]+$/g, '')    // drop check/mate/glyph suffixes
      .replace(/=/g, '');          // a8=Q == a8Q
  }

  // pgnToUci(game) -> { uci:[...], fens:[startFen, ...afterEachMove],
  //                     sans:[canonical SAN...], ok, failedAt, error }
  // `game` is a parsePGN game object (or a raw PGN string, first game used).
  // Honours a [FEN "..."] tag as the starting position. Stops at the first
  // illegal/unknown SAN and reports its index instead of throwing.
  function pgnToUci(game) {
    var g = typeof game === 'string' ? parsePGN(game)[0] : game;
    var out = { uci: [], fens: [], sans: [], ok: false, failedAt: null, error: null };
    if (!g || !Array.isArray(g.moves)) { out.error = 'no-game'; return out; }
    var lib = resolveChessLib();
    if (!lib) { out.error = 'chesslib-unavailable'; return out; }
    var startFen = (g.tags && g.tags.FEN) || START_FEN;
    var chess;
    try { chess = new lib.Chess(startFen); }
    catch (e) { out.error = 'bad-start-fen'; return out; }
    out.fens.push(chess.fen());
    for (var k = 0; k < g.moves.length; k++) {
      var want = normalizeSan(g.moves[k]);
      var legal = chess.legalMoves();
      var found = null;
      for (var t = 0; t < legal.length; t++) {
        if (normalizeSan(chess.san(legal[t], legal)) === want) { found = legal[t]; break; }
      }
      if (!found) { out.failedAt = k; out.error = 'illegal-san:' + g.moves[k]; return out; }
      var played = chess.makeMove(found);
      out.uci.push(chess.moveToUci(played));
      out.sans.push(played.san);
      out.fens.push(chess.fen());
    }
    out.ok = true;
    return out;
  }

  var TAG_ORDER = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result'];

  // exportPGN(game, annotations) -> PGN string.
  // game: {tags, moves:[SAN]} (or {tags, uci:[...]} — converted via ChessLib).
  // annotations: array indexed by ply, or object map ply->text; each entry a
  // string or {comment}. Comments are emitted as {..} after the move.
  function exportPGN(game, annotations) {
    var g = game || {};
    var tags = {};
    var srcTags = g.tags || {};
    Object.keys(srcTags).forEach(function (k) { tags[k] = srcTags[k]; });
    var moves = Array.isArray(g.moves) ? g.moves.slice() : null;
    if (!moves && Array.isArray(g.uci)) {
      var lib = resolveChessLib();
      if (lib) moves = new lib.Chess(tags.FEN || START_FEN).lineToSan(g.uci);
      else moves = g.uci.slice();
    }
    moves = moves || [];
    var result = g.result || tags.Result || '*';
    if (!tags.Result) tags.Result = result;
    TAG_ORDER.forEach(function (k) { if (tags[k] === undefined) tags[k] = k === 'Result' ? result : '?'; });

    function esc(v) { return String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }
    var lines = [];
    var seen = {};
    TAG_ORDER.concat(Object.keys(tags)).forEach(function (k) {
      if (seen[k]) return; seen[k] = true;
      lines.push('[' + k + ' "' + esc(tags[k]) + '"]');
    });

    function annotationAt(ply) {
      if (!annotations) return null;
      var a = Array.isArray(annotations) ? annotations[ply] : annotations[ply];
      if (!a) return null;
      var txt = typeof a === 'string' ? a : (a.comment || a.text || '');
      txt = String(txt).replace(/[{}]/g, '').trim();
      return txt || null;
    }

    var tokens = [];
    // If the game starts with Black to move (FEN tag), number accordingly.
    var startBlack = false, moveNo = 1;
    if (tags.FEN) {
      var parts = String(tags.FEN).trim().split(/\s+/);
      startBlack = parts[1] === 'b';
      moveNo = parseInt(parts[5], 10) || 1;
    }
    for (var ply = 0; ply < moves.length; ply++) {
      var isWhiteMove = startBlack ? (ply % 2 === 1) : (ply % 2 === 0);
      if (isWhiteMove) tokens.push(moveNo + '.');
      else if (ply === 0 && startBlack) tokens.push(moveNo + '...');
      tokens.push(moves[ply]);
      var ann = annotationAt(ply);
      if (ann) tokens.push('{' + ann + '}');
      if (!isWhiteMove) moveNo++;
    }
    tokens.push(result);

    var wrapped = [], line = '';
    tokens.forEach(function (tok) {
      if (line && line.length + 1 + tok.length > 80) { wrapped.push(line); line = tok; }
      else line = line ? line + ' ' + tok : tok;
    });
    if (line) wrapped.push(line);
    return lines.join('\n') + '\n\n' + wrapped.join('\n') + '\n';
  }

  // ------------------------------------------------- evaluation / rating ----

  // winPercent(cp): expected score % for the side the cp value favours.
  // Lichess-style logistic: 50 + 50 * (2/(1+exp(-0.00368208*cp)) - 1).
  // cp is clamped to ±1500; mate scores (|cp| >= 10000 by convention in many
  // engines) map to ~100 / ~0. Accepts {mate: n} too (n>0 mate for side).
  function winPercent(cp) {
    if (cp && typeof cp === 'object' && isNum(cp.mate)) {
      if (cp.mate > 0) return 100;
      if (cp.mate < 0) return 0;
      return 50;
    }
    if (!isNum(cp)) return 50;
    if (cp >= 10000) return 100;
    if (cp <= -10000) return 0;
    var c = clamp(cp, -1500, 1500);
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
  }

  // classifyMove(cpLoss, opts) -> {key, labelAr, icon, cpLoss}
  // cpLoss = centipawns lost vs the engine's best move (>= 0 normally).
  // Documented thresholds (centipawn loss):
  //   brilliant   sacrifice (opts.sacrifice/brilliant) with cpLoss <= 10
  //   best        opts.isBest, or cpLoss <= 0
  //   excellent   cpLoss <= 10
  //   good        cpLoss <= 30
  //   inaccuracy  cpLoss <= 80
  //   mistake     cpLoss <= 200
  //   blunder     cpLoss > 200
  //   missedWin   opts.missedMate / opts.missedWin, or a clearly winning
  //               position thrown away: cpBefore >= 300 and cpAfter <= 50
  //               (cpBefore/cpAfter from the mover's point of view).
  var CLASS_LABELS = {
    brilliant:  { labelAr: 'رائعة',        icon: '!!' },
    best:       { labelAr: 'الأفضل',       icon: '★' },
    excellent:  { labelAr: 'ممتازة',       icon: '✓' },
    good:       { labelAr: 'جيدة',         icon: '·' },
    inaccuracy: { labelAr: 'غير دقيقة',    icon: '?!' },
    mistake:    { labelAr: 'خطأ',          icon: '?' },
    blunder:    { labelAr: 'خطأ فادح',     icon: '??' },
    missedWin:  { labelAr: 'فوز ضائع',     icon: '✗' }
  };

  function classifyMove(cpLoss, opts) {
    opts = opts || {};
    var loss = isNum(cpLoss) ? cpLoss : 0;
    var key;
    var threwWin = isNum(opts.cpBefore) && isNum(opts.cpAfter) &&
                   opts.cpBefore >= 300 && opts.cpAfter <= 50 && loss >= 200;
    if (opts.missedMate || opts.missedWin || threwWin) key = 'missedWin';
    else if ((opts.brilliant || opts.sacrifice) && loss <= 10) key = 'brilliant';
    else if (opts.isBest || loss <= 0) key = 'best';
    else if (loss <= 10) key = 'excellent';
    else if (loss <= 30) key = 'good';
    else if (loss <= 80) key = 'inaccuracy';
    else if (loss <= 200) key = 'mistake';
    else key = 'blunder';
    var meta = CLASS_LABELS[key];
    return { key: key, labelAr: meta.labelAr, icon: meta.icon, cpLoss: loss };
  }

  // accuracyFromCplosses(list) -> 0..100 (1 decimal) or null for empty list.
  // Each item is a cpLoss number, or {cpLoss}, or {cpBefore, cpAfter} (mover
  // POV) which gives the true win% drop. Per-move accuracy uses the Lichess
  // curve on win% drop: 103.1668*exp(-0.04354*drop) - 3.1669, clamped 0..100;
  // the game accuracy is the mean of per-move accuracies. When only cpLoss is
  // known the drop is estimated around equality (win%(0) - win%(-cpLoss)).
  function accuracyFromCplosses(list) {
    if (!Array.isArray(list) || !list.length) return null;
    var sum = 0, count = 0;
    list.forEach(function (item) {
      var drop = null;
      if (isNum(item)) drop = winPercent(0) - winPercent(-Math.max(0, item));
      else if (item && isNum(item.cpBefore) && isNum(item.cpAfter)) {
        drop = Math.max(0, winPercent(item.cpBefore) - winPercent(item.cpAfter));
      } else if (item && isNum(item.cpLoss)) {
        drop = winPercent(0) - winPercent(-Math.max(0, item.cpLoss));
      }
      if (drop === null) return;
      sum += clamp(103.1668 * Math.exp(-0.04354 * drop) - 3.1669, 0, 100);
      count++;
    });
    if (!count) return null;
    return Math.round((sum / count) * 10) / 10;
  }

  // estimatedRating(accuracy, avgCpl) -> rough Elo estimate (nearest 10).
  // Piecewise-linear anchor points (accuracy -> rating), calibrated so that
  // ~70% ≈ 1200, ~80% ≈ 1650, ~90% ≈ 2200, ~95% ≈ 2550. avgCpl, when given,
  // applies only a mild correction to avoid double-counting.
  var RATING_ANCHORS = [
    [0, 100], [40, 250], [50, 400], [60, 800], [70, 1200], [80, 1650],
    [85, 1900], [90, 2200], [95, 2550], [98, 2850], [100, 3200]
  ];
  function estimatedRating(accuracy, avgCpl) {
    if (!isNum(accuracy)) return null;
    var acc = clamp(accuracy, 0, 100);
    var rating = RATING_ANCHORS[RATING_ANCHORS.length - 1][1];
    for (var i = 1; i < RATING_ANCHORS.length; i++) {
      var a = RATING_ANCHORS[i - 1], b = RATING_ANCHORS[i];
      if (acc <= b[0]) {
        rating = a[1] + (b[1] - a[1]) * ((acc - a[0]) / (b[0] - a[0] || 1));
        break;
      }
    }
    if (isNum(avgCpl)) rating -= clamp(avgCpl - 40, -20, 60) * 2;
    return Math.round(clamp(rating, 100, 3400) / 10) * 10;
  }

  // ---------------------------------------------------------- explaining ----

  var PIECE_AR = { K: 'الملك', Q: 'الوزير', R: 'القلعة', B: 'الفيل', N: 'الحصان', P: 'البيدق' };
  var PHASE_AR = {
    opening: 'الافتتاح', middlegame: 'وسط اللعب', endgame: 'نهاية اللعب'
  };
  var PHASE_TIP = {
    opening: 'في الافتتاح ركّز على تطوير القطع والسيطرة على المركز وأمان الملك.',
    middlegame: 'في وسط اللعب ابحث دائماً عن التهديدات المباشرة والقطع غير المحمية قبل تنفيذ خطتك.',
    endgame: 'في نهاية اللعب كل بيدق مهم، ونشاط الملك يصبح سلاحاً هجومياً.'
  };

  function evalPhraseAr(cp) {
    if (!isNum(cp)) return null;
    if (Math.abs(cp) >= 10000) return cp > 0 ? 'مات قسري لصالحك' : 'مات قسري ضدك';
    var pawns = (Math.abs(cp) / 100).toFixed(2);
    if (Math.abs(cp) < 30) return 'الموقف متعادل تقريباً';
    if (cp > 0) return 'الأفضلية لك بما يعادل ' + pawns + ' بيدق';
    return 'الأفضلية للخصم بما يعادل ' + pawns + ' بيدق';
  }

  // explainMove(ctx) -> Arabic explanation (multiple sentences).
  // ctx: { san, bestSan, cpBefore, cpAfter (mover POV), cpLoss, captured
  //        ('Q'/'q'/... or Arabic name), check, mate, phase
  //        ('opening'|'middlegame'|'endgame'), hanging (bool|string),
  //        missedMate, isBest, sacrifice, castle, promotion, classification }
  function explainMove(ctx) {
    ctx = ctx || {};
    var san = ctx.san || 'هذه النقلة';
    var cpLoss = isNum(ctx.cpLoss) ? ctx.cpLoss
      : (isNum(ctx.cpBefore) && isNum(ctx.cpAfter) ? Math.max(0, ctx.cpBefore - ctx.cpAfter) : null);
    var cls = ctx.classification && CLASS_LABELS[ctx.classification]
      ? { key: ctx.classification, labelAr: CLASS_LABELS[ctx.classification].labelAr }
      : classifyMove(cpLoss === null ? 0 : cpLoss, {
          isBest: ctx.isBest || (ctx.bestSan && ctx.bestSan === ctx.san),
          sacrifice: ctx.sacrifice, missedMate: ctx.missedMate,
          cpBefore: ctx.cpBefore, cpAfter: ctx.cpAfter
        });
    var parts = [];

    if (ctx.mate) {
      parts.push('نقلة ' + san + ' تنهي المباراة بكش مات، وهي أقوى نهاية ممكنة لأي هجوم.');
      parts.push('لاحظ كيف حُصر الملك الخصم بلا أي مربع هروب، فهذا النمط يتكرر كثيراً في المباريات.');
      return parts.join(' ');
    }
    if (ctx.missedMate) {
      parts.push('كان عندك كش مات قسري في هذا الموقف، لكن نقلة ' + san + ' أضاعته.');
      if (ctx.bestSan) parts.push('النقلة القاتلة كانت ' + ctx.bestSan + '، فعندما يكون ملك الخصم مكشوفاً ابحث أولاً عن الكشات والتضحيات.');
      else parts.push('عندما يكون ملك الخصم مكشوفاً ابحث أولاً عن كل الكشات والأسرات قبل أي نقلة هادئة.');
    } else if (cls.key === 'brilliant') {
      parts.push('نقلة ' + san + ' رائعة! تضحية محسوبة بدقة يصعب رؤيتها على الرقعة.');
      parts.push('المحرك يؤكد أنها الأقوى، لأن التعويض الموقفي أو الهجومي يفوق المادة المضحّى بها.');
    } else if (cls.key === 'best' || cls.key === 'excellent') {
      parts.push('نقلة ' + san + ' ' + (cls.key === 'best' ? 'هي الأفضل في هذا الموقف' : 'ممتازة وقريبة جداً من الأفضل') + '.');
      parts.push('حافظت بها على أفضل فرصك دون منح الخصم أي تنازل مجاني.');
    } else if (cls.key === 'good') {
      parts.push('نقلة ' + san + ' جيدة وآمنة، وإن لم تكن الخيار الأمثل للمحرك.');
      if (ctx.bestSan) parts.push('كان ' + ctx.bestSan + ' أدق قليلاً، لكن الفرق صغير ولا يغيّر طبيعة الموقف.');
    } else if (cls.key === 'inaccuracy') {
      parts.push('نقلة ' + san + ' غير دقيقة، وقد منحت الخصم فرصة لتحسين موقفه.');
      if (ctx.bestSan) parts.push('الأدق كان ' + ctx.bestSan + ' للحفاظ على ضغطك كاملاً.');
    } else if (cls.key === 'mistake') {
      parts.push('نقلة ' + san + ' خطأ واضح غيّر تقييم الموقف لصالح الخصم.');
      if (ctx.bestSan) parts.push('كان يجب لعب ' + ctx.bestSan + ' بدلاً منها.');
    } else if (cls.key === 'missedWin') {
      parts.push('نقلة ' + san + ' أضاعت فوزاً كان في متناول اليد، فالموقف انتقل من حاسم إلى متقارب.');
      if (ctx.bestSan) parts.push('النقلة الحاسمة كانت ' + ctx.bestSan + '، وفي المواقف الرابحة بسّط اللعب وحافظ على يقظتك حتى النهاية.');
    } else { // blunder
      parts.push('نقلة ' + san + ' خطأ فادح يقلب الموقف رأساً على عقب.');
      if (ctx.bestSan) parts.push('النقلة الصحيحة كانت ' + ctx.bestSan + '. قبل أي نقلة اسأل نفسك: ما تهديد الخصم، وهل قطعي محمية؟');
      else parts.push('قبل أي نقلة اسأل نفسك: ما تهديد الخصم، وهل كل قطعي محمية؟');
    }

    if (ctx.hanging) {
      var hangingName = typeof ctx.hanging === 'string' && PIECE_AR[ctx.hanging.toUpperCase()]
        ? PIECE_AR[ctx.hanging.toUpperCase()] : 'إحدى قطعك';
      parts.push('المشكلة الأساسية أن ' + hangingName + ' بقي بلا حماية، فيستطيع الخصم أسره مجاناً.');
    }
    if (ctx.captured) {
      var capName = PIECE_AR[String(ctx.captured).toUpperCase()] || ctx.captured;
      parts.push('النقلة تأسر ' + capName + '، فانتبه دائماً لحساب التبادلات حتى نهايتها قبل الأسر.');
    }
    if (ctx.check && !ctx.mate) {
      parts.push('الكش يجبر الخصم على الرد فوراً، وهذا يمنحك زمام المبادرة إن كان لديك متابعة قوية.');
    }
    if (ctx.castle) parts.push('التبييت يضع الملك في أمان ويربط القلعتين، وهو هدف أساسي في الافتتاح.');
    if (ctx.promotion) parts.push('ترقية البيدق تقلب موازين المادة، فاحرص على اختيار قطعة الترقية المناسبة وتجنّب الجمود.');
    if (cpLoss !== null && cpLoss >= 30) {
      parts.push('خسرت هذه النقلة نحو ' + (cpLoss / 100).toFixed(2) + ' بيدق من التقييم مقارنة بالأفضل.');
    }
    var after = evalPhraseAr(ctx.cpAfter);
    if (after) parts.push('بعد هذه النقلة: ' + after + '.');
    if (ctx.phase && PHASE_TIP[ctx.phase]) {
      parts.push('نحن في مرحلة ' + PHASE_AR[ctx.phase] + '. ' + PHASE_TIP[ctx.phase]);
    }
    return parts.join(' ');
  }

  // ------------------------------------------------------------- puzzles ----

  // makePuzzles(analyzedMoves, opts) -> puzzles extracted from the player's
  // mistakes, hardest (largest cpLoss) first.
  // analyzedMoves items: {fen|fenBefore, bestUci|bestMove, playedSan|san,
  //   bestSan, cpLoss, cpBefore, cpAfter, ...}. opts: {minCpLoss=150, limit=20}
  // Puzzle: {id, fen, bestUci, playedSan, bestSan, cpLoss, classification,
  //          sideToMove, titleAr, hintAr}
  function makePuzzles(analyzedMoves, opts) {
    opts = opts || {};
    var minCpLoss = isNum(opts.minCpLoss) ? opts.minCpLoss : 150;
    var limit = isNum(opts.limit) ? opts.limit : 20;
    if (!Array.isArray(analyzedMoves)) return [];
    var seenFen = {};
    var puzzles = [];
    analyzedMoves.forEach(function (mv) {
      if (!mv) return;
      var fen = mv.fen || mv.fenBefore;
      var bestUci = mv.bestUci || mv.bestMove;
      var cpLoss = isNum(mv.cpLoss) ? mv.cpLoss
        : (isNum(mv.cpBefore) && isNum(mv.cpAfter) ? mv.cpBefore - mv.cpAfter : null);
      if (!fen || !bestUci || cpLoss === null || cpLoss < minCpLoss) return;
      if (seenFen[fen]) return;
      seenFen[fen] = true;
      var cls = classifyMove(cpLoss, mv);
      var side = String(fen).trim().split(/\s+/)[1] === 'b' ? 'b' : 'w';
      puzzles.push({
        fen: fen,
        bestUci: bestUci,
        playedSan: mv.playedSan || mv.san || null,
        bestSan: mv.bestSan || null,
        cpLoss: cpLoss,
        classification: cls.key,
        sideToMove: side,
        titleAr: cls.key === 'missedWin' ? 'فوز ضائع — جد النقلة الحاسمة'
          : 'خطأ سابق — جد النقلة الأفضل',
        hintAr: 'الدور على ' + (side === 'w' ? 'الأبيض' : 'الأسود') +
          '، وقد لُعبت سابقاً ' + (mv.playedSan || mv.san || 'نقلة خاطئة') +
          ' وخسرت نحو ' + (cpLoss / 100).toFixed(1) + ' بيدق. ابحث عن الأقوى.'
      });
    });
    puzzles.sort(function (a, b) { return b.cpLoss - a.cpLoss; });
    return puzzles.slice(0, limit).map(function (p, idx) {
      p.id = 'puzzle-' + (idx + 1);
      return p;
    });
  }

  // ------------------------------------------------------------ openings ----
  // Standard ECO openings from general chess knowledge; moves are UCI lines.
  function op(eco, nameAr, nameEn, moves) {
    return { eco: eco, nameAr: nameAr, nameEn: nameEn, moves: moves.split(' ') };
  }
  var OPENINGS = [
    // A — flank openings
    op('A00', 'الافتتاح البولندي', 'Polish Opening', 'b2b4'),
    op('A00', 'هجوم غروب', 'Grob Attack', 'g2g4'),
    op('A01', 'افتتاح لارسن', 'Larsen Opening', 'b2b3'),
    op('A02', 'افتتاح بيرد', 'Bird Opening', 'f2f4'),
    op('A03', 'بيرد ضد الهولندي', 'Bird, Dutch Variation', 'f2f4 d7d5'),
    op('A04', 'افتتاح ريتي', 'Reti Opening', 'g1f3'),
    op('A05', 'ريتي ضد حصان الملك', 'Reti vs King Knight', 'g1f3 g8f6'),
    op('A06', 'ريتي ضد بيدق الوزير', 'Reti vs Queen Pawn', 'g1f3 d7d5'),
    op('A07', 'هجوم ملك الهند', 'King Indian Attack', 'g1f3 d7d5 g2g3'),
    op('A09', 'ريتي مع c4', 'Reti, Advance Variation', 'g1f3 d7d5 c2c4'),
    op('A10', 'الافتتاح الإنجليزي', 'English Opening', 'c2c4'),
    op('A11', 'الإنجليزي ضد كارو-كان', 'English, Caro-Kann Defensive', 'c2c4 c7c6'),
    op('A13', 'الإنجليزي أغينكورت', 'English, Agincourt Defence', 'c2c4 e7e6'),
    op('A15', 'الإنجليزي الأنجلو-هندي', 'English, Anglo-Indian', 'c2c4 g8f6'),
    op('A20', 'إنجليزي الملك', 'English, King English', 'c2c4 e7e5'),
    op('A22', 'إنجليزي الملك مع حصان', 'English, King English Two Knights', 'c2c4 e7e5 b1c3 g8f6'),
    op('A25', 'الصقلي المعكوس', 'English, Reversed Sicilian', 'c2c4 e7e5 b1c3 b8c6'),
    op('A28', 'الإنجليزي أربعة أحصنة', 'English, Four Knights', 'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6'),
    op('A30', 'الإنجليزي المتماثل', 'English, Symmetrical', 'c2c4 c7c5'),
    op('A34', 'الإنجليزي المتماثل مع حصان', 'English, Symmetrical Knight', 'c2c4 c7c5 b1c3'),
    op('A36', 'الإنجليزي المتماثل فيانكيتو', 'English, Symmetrical Fianchetto', 'c2c4 c7c5 b1c3 b8c6 g2g3'),
    op('A40', 'بيدق الوزير', 'Queen Pawn Game', 'd2d4'),
    op('A43', 'بينوني القديم', 'Old Benoni', 'd2d4 c7c5'),
    op('A45', 'هجوم ترومبوفسكي', 'Trompowsky Attack', 'd2d4 g8f6 c1g5'),
    op('A46', 'هجوم توري', 'Torre Attack', 'd2d4 g8f6 g1f3 e7e6 c1g5'),
    op('A47', 'دفاع ملكة الهند المبكر', 'Queen Indian Formation', 'd2d4 g8f6 g1f3 b7b6'),
    op('A48', 'شرق الهند', 'East Indian Defence', 'd2d4 g8f6 g1f3 g7g6'),
    op('A51', 'غامبت بودابست', 'Budapest Gambit', 'd2d4 g8f6 c2c4 e7e5'),
    op('A52', 'بودابست الرئيسي', 'Budapest Gambit Main', 'd2d4 g8f6 c2c4 e7e5 d4e5 f6g4'),
    op('A53', 'الهندي القديم', 'Old Indian Defence', 'd2d4 g8f6 c2c4 d7d6'),
    op('A56', 'دفاع بينوني', 'Benoni Defence', 'd2d4 g8f6 c2c4 c7c5'),
    op('A57', 'غامبت بينكو', 'Benko Gambit', 'd2d4 g8f6 c2c4 c7c5 d4d5 b7b5'),
    op('A60', 'بينوني الحديث', 'Modern Benoni', 'd2d4 g8f6 c2c4 c7c5 d4d5 e7e6'),
    op('A65', 'بينوني الرئيسي', 'Modern Benoni Main', 'd2d4 g8f6 c2c4 c7c5 d4d5 e7e6 b1c3 e6d5 c4d5 d7d6 e2e4 g7g6'),
    op('A80', 'الدفاع الهولندي', 'Dutch Defence', 'd2d4 f7f5'),
    op('A81', 'الهولندي لينينغراد المبكر', 'Dutch, Leningrad Formation', 'd2d4 f7f5 g2g3'),
    op('A84', 'الهولندي مع c4', 'Dutch with c4', 'd2d4 f7f5 c2c4'),
    op('A87', 'هولندي لينينغراد', 'Dutch, Leningrad', 'd2d4 f7f5 g2g3 g8f6 f1g2 g7g6'),
    op('A90', 'الهولندي ستونوول', 'Dutch, Stonewall', 'd2d4 f7f5 c2c4 e7e6 g2g3 d7d5'),
    op('A96', 'الهولندي الكلاسيكي', 'Dutch, Classical', 'd2d4 f7f5 c2c4 e7e6 b1c3 g8f6'),
    // B — semi-open
    op('B00', 'دفاع نيمزوفيتش', 'Nimzowitsch Defence', 'e2e4 b8c6'),
    op('B01', 'الدفاع الاسكندنافي', 'Scandinavian Defence', 'e2e4 d7d5'),
    op('B02', 'دفاع أليخين', 'Alekhine Defence', 'e2e4 g8f6'),
    op('B04', 'أليخين الحديث', 'Alekhine, Modern', 'e2e4 g8f6 e4e5 f6d5 d2d4 d7d6 g1f3'),
    op('B06', 'الدفاع الحديث', 'Modern Defence', 'e2e4 g7g6'),
    op('B07', 'دفاع بيرك', 'Pirc Defence', 'e2e4 d7d6'),
    op('B08', 'بيرك الكلاسيكي', 'Pirc, Classical', 'e2e4 d7d6 d2d4 g8f6 b1c3 g7g6'),
    op('B09', 'بيرك النمساوي', 'Pirc, Austrian Attack', 'e2e4 d7d6 d2d4 g8f6 b1c3 g7g6 f2f4'),
    op('B10', 'كارو-كان', 'Caro-Kann Defence', 'e2e4 c7c6'),
    op('B12', 'كارو-كان المتقدم', 'Caro-Kann, Advance', 'e2e4 c7c6 d2d4 d7d5 e4e5'),
    op('B13', 'كارو-كان التبادل', 'Caro-Kann, Exchange', 'e2e4 c7c6 d2d4 d7d5 e4d5 c6d5'),
    op('B14', 'هجوم بانوف', 'Caro-Kann, Panov Attack', 'e2e4 c7c6 d2d4 d7d5 e4d5 c6d5 c2c4'),
    op('B18', 'كارو-كان الكلاسيكي', 'Caro-Kann, Classical', 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5'),
    op('B20', 'الدفاع الصقلي', 'Sicilian Defence', 'e2e4 c7c5'),
    op('B21', 'غامبت سميث-مورا', 'Sicilian, Smith-Morra Gambit', 'e2e4 c7c5 d2d4 c5d4 c2c3'),
    op('B22', 'صقلي ألابين', 'Sicilian, Alapin', 'e2e4 c7c5 c2c3'),
    op('B23', 'الصقلي المغلق', 'Sicilian, Closed', 'e2e4 c7c5 b1c3'),
    op('B25', 'الصقلي المغلق فيانكيتو', 'Sicilian, Closed Fianchetto', 'e2e4 c7c5 b1c3 b8c6 g2g3'),
    op('B27', 'التنين فائق التسارع', 'Sicilian, Hyperaccelerated Dragon', 'e2e4 c7c5 g1f3 g7g6'),
    op('B28', 'صقلي أوكيلي', 'Sicilian, OKelly', 'e2e4 c7c5 g1f3 a7a6'),
    op('B29', 'صقلي نيمزوفيتش', 'Sicilian, Nimzowitsch', 'e2e4 c7c5 g1f3 g8f6'),
    op('B30', 'الصقلي القديم', 'Sicilian, Old', 'e2e4 c7c5 g1f3 b8c6'),
    op('B31', 'صقلي روسوليمو', 'Sicilian, Rossolimo', 'e2e4 c7c5 g1f3 b8c6 f1b5 g7g6'),
    op('B32', 'الصقلي المفتوح', 'Sicilian, Open', 'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4'),
    op('B33', 'صقلي سفيشنيكوف', 'Sicilian, Sveshnikov', 'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e5'),
    op('B34', 'التنين المتسارع', 'Sicilian, Accelerated Dragon', 'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g7g6'),
    op('B36', 'رباط ماروتسي', 'Sicilian, Maroczy Bind', 'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g7g6 c2c4'),
    op('B40', 'الصقلي مع e6', 'Sicilian with e6', 'e2e4 c7c5 g1f3 e7e6'),
    op('B41', 'صقلي كان', 'Sicilian, Kan', 'e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 a7a6'),
    op('B44', 'صقلي تايمانوف', 'Sicilian, Taimanov', 'e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 b8c6'),
    op('B45', 'الصقلي أربعة أحصنة', 'Sicilian, Four Knights', 'e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 g8f6 b1c3 b8c6'),
    op('B50', 'الصقلي مع d6', 'Sicilian with d6', 'e2e4 c7c5 g1f3 d7d6'),
    op('B51', 'صقلي موسكو', 'Sicilian, Moscow', 'e2e4 c7c5 g1f3 d7d6 f1b5'),
    op('B53', 'صقلي تشيخوفر', 'Sicilian, Chekhover', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 d1d4'),
    op('B54', 'الصقلي المفتوح d6', 'Sicilian, Open d6', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3'),
    op('B56', 'الصقلي الكلاسيكي', 'Sicilian, Classical', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 b8c6'),
    op('B60', 'ريختر-راوزر', 'Sicilian, Richter-Rauzer', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 b8c6 c1g5'),
    op('B70', 'صقلي التنين', 'Sicilian, Dragon', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6'),
    op('B75', 'التنين اليوغوسلافي', 'Sicilian, Yugoslav Attack', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6 c1e3 f8g7 f2f3'),
    op('B80', 'صقلي شيفينينغن', 'Sicilian, Scheveningen', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e6'),
    op('B84', 'شيفينينغن باولسن', 'Sicilian, Scheveningen Paulsen', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e6 f1e2 a7a6'),
    op('B86', 'هجوم سوزين', 'Sicilian, Sozin Attack', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e6 f1c4'),
    op('B90', 'صقلي نايدورف', 'Sicilian, Najdorf', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6'),
    op('B92', 'نايدورف أوبوتشينسكي', 'Sicilian, Najdorf Opocensky', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 f1e2'),
    op('B94', 'نايدورف مع Bg5', 'Sicilian, Najdorf Bg5', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1g5 b8d7'),
    op('B97', 'نايدورف البيدق المسموم', 'Sicilian, Najdorf Poisoned Pawn', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1g5 e7e6 f2f4 d8b6'),
    op('B99', 'نايدورف الرئيسي', 'Sicilian, Najdorf Main Line', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1g5 e7e6 f2f4 f8e7 d1f3 d8c7 e1c1 b8d7'),
    // C — open games & French
    op('C00', 'الدفاع الفرنسي', 'French Defence', 'e2e4 e7e6'),
    op('C01', 'الفرنسي التبادل', 'French, Exchange', 'e2e4 e7e6 d2d4 d7d5 e4d5 e6d5'),
    op('C02', 'الفرنسي المتقدم', 'French, Advance', 'e2e4 e7e6 d2d4 d7d5 e4e5'),
    op('C03', 'فرنسي تاراش', 'French, Tarrasch', 'e2e4 e7e6 d2d4 d7d5 b1d2'),
    op('C05', 'تاراش مع حصان', 'French, Tarrasch Nf6', 'e2e4 e7e6 d2d4 d7d5 b1d2 g8f6'),
    op('C07', 'تاراش المفتوح', 'French, Tarrasch Open', 'e2e4 e7e6 d2d4 d7d5 b1d2 c7c5 e4d5 d8d5'),
    op('C10', 'فرنسي روبنشتاين', 'French, Rubinstein', 'e2e4 e7e6 d2d4 d7d5 b1c3 d5e4'),
    op('C11', 'الفرنسي الكلاسيكي', 'French, Classical', 'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6'),
    op('C12', 'ماكوتشون', 'French, McCutcheon', 'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8b4'),
    op('C14', 'الكلاسيكي مع Be7', 'French, Classical Be7', 'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7'),
    op('C15', 'فرنسي ويناور', 'French, Winawer', 'e2e4 e7e6 d2d4 d7d5 b1c3 f8b4'),
    op('C18', 'ويناور مع Qc7', 'French, Winawer Qc7', 'e2e4 e7e6 d2d4 d7d5 b1c3 f8b4 e4e5 c7c5 a2a3 b4c3 b2c3 d8c7'),
    op('C20', 'لعبة بيدق الملك', 'King Pawn Game', 'e2e4 e7e5'),
    op('C21', 'الغامبت الدنماركي', 'Danish Gambit', 'e2e4 e7e5 d2d4 e5d4 c2c3'),
    op('C22', 'لعبة المركز', 'Centre Game', 'e2e4 e7e5 d2d4 e5d4 d1d4'),
    op('C23', 'افتتاح الفيل', 'Bishop Opening', 'e2e4 e7e5 f1c4'),
    op('C24', 'افتتاح الفيل برلين', 'Bishop Opening, Berlin', 'e2e4 e7e5 f1c4 g8f6'),
    op('C25', 'لعبة فيينا', 'Vienna Game', 'e2e4 e7e5 b1c3'),
    op('C27', 'غامبت فيينا', 'Vienna Gambit', 'e2e4 e7e5 b1c3 g8f6 f2f4'),
    op('C28', 'فيينا مع حصان الوزير', 'Vienna, Queen Knight', 'e2e4 e7e5 b1c3 b8c6'),
    op('C30', 'غامبت الملك', 'King Gambit', 'e2e4 e7e5 f2f4'),
    op('C31', 'غامبت فالكبير', 'King Gambit, Falkbeer', 'e2e4 e7e5 f2f4 d7d5'),
    op('C33', 'غامبت الملك المقبول', 'King Gambit Accepted', 'e2e4 e7e5 f2f4 e5f4'),
    op('C34', 'غامبت الملك مع حصان', 'King Gambit, Knight', 'e2e4 e7e5 f2f4 e5f4 g1f3'),
    op('C36', 'غامبت الملك الحديث', 'King Gambit, Modern', 'e2e4 e7e5 f2f4 e5f4 g1f3 d7d5'),
    op('C37', 'غامبت موتسيو', 'King Gambit, Muzio', 'e2e4 e7e5 f2f4 e5f4 g1f3 g7g5 f1c4 g5g4 e1g1'),
    op('C40', 'حصان الملك', 'King Knight Opening', 'e2e4 e7e5 g1f3'),
    op('C41', 'دفاع فيليدور', 'Philidor Defence', 'e2e4 e7e5 g1f3 d7d6'),
    op('C42', 'دفاع بتروف', 'Petrov Defence', 'e2e4 e7e5 g1f3 g8f6'),
    op('C43', 'بتروف شتاينتز', 'Petrov, Steinitz Attack', 'e2e4 e7e5 g1f3 g8f6 d2d4'),
    op('C44', 'افتتاح بونزياني', 'Ponziani Opening', 'e2e4 e7e5 g1f3 b8c6 c2c3'),
    op('C45', 'اللعبة الاسكتلندية', 'Scotch Game', 'e2e4 e7e5 g1f3 b8c6 d2d4'),
    op('C46', 'ثلاثة أحصنة', 'Three Knights Game', 'e2e4 e7e5 g1f3 b8c6 b1c3'),
    op('C47', 'أربعة أحصنة', 'Four Knights Game', 'e2e4 e7e5 g1f3 b8c6 b1c3 g8f6'),
    op('C48', 'أربعة أحصنة الإسبانية', 'Four Knights, Spanish', 'e2e4 e7e5 g1f3 b8c6 b1c3 g8f6 f1b5'),
    op('C50', 'اللعبة الإيطالية', 'Italian Game', 'e2e4 e7e5 g1f3 b8c6 f1c4'),
    op('C51', 'غامبت إيفانز', 'Evans Gambit', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 b2b4'),
    op('C52', 'إيفانز المقبول', 'Evans Gambit Accepted', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 b2b4 c5b4 c2c3'),
    op('C53', 'جيوكو بيانو', 'Giuoco Piano', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3'),
    op('C54', 'جيوكو بيانو الرئيسي', 'Giuoco Piano Main', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d4'),
    op('C55', 'دفاع الحصانين', 'Two Knights Defence', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6'),
    op('C57', 'هجوم الكبد المقلي', 'Two Knights, Fried Liver', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 d7d5 e4d5 f6d5 g5f7'),
    op('C58', 'الحصانان مع Na5', 'Two Knights, Na5', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 d7d5 e4d5 c6a5'),
    op('C60', 'روي لوبيز', 'Ruy Lopez', 'e2e4 e7e5 g1f3 b8c6 f1b5'),
    op('C61', 'روي لوبيز بيرد', 'Ruy Lopez, Bird Defence', 'e2e4 e7e5 g1f3 b8c6 f1b5 c6d4'),
    op('C62', 'روي لوبيز شتاينتز القديم', 'Ruy Lopez, Old Steinitz', 'e2e4 e7e5 g1f3 b8c6 f1b5 d7d6'),
    op('C63', 'دفاع شليمان', 'Ruy Lopez, Schliemann', 'e2e4 e7e5 g1f3 b8c6 f1b5 f7f5'),
    op('C64', 'روي لوبيز الكلاسيكي', 'Ruy Lopez, Classical', 'e2e4 e7e5 g1f3 b8c6 f1b5 f8c5'),
    op('C65', 'دفاع برلين', 'Ruy Lopez, Berlin Defence', 'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6'),
    op('C67', 'جدار برلين', 'Ruy Lopez, Berlin Endgame', 'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4 d2d4 e4d6 b5c6 d7c6 d4e5 d6f5 d1d8 e8d8'),
    op('C68', 'روي لوبيز التبادل', 'Ruy Lopez, Exchange', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6'),
    op('C70', 'دفاع مورفي', 'Ruy Lopez, Morphy Defence', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6'),
    op('C71', 'شتاينتز الحديث', 'Ruy Lopez, Modern Steinitz', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 d7d6'),
    op('C77', 'روي لوبيز مع حصان', 'Ruy Lopez, Anderssen', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6'),
    op('C78', 'مورفي مع b5', 'Ruy Lopez, Morphy b5', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 a4b3'),
    op('C80', 'روي لوبيز المفتوح', 'Ruy Lopez, Open', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f6e4'),
    op('C84', 'روي لوبيز المغلق', 'Ruy Lopez, Closed', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 a4b3 f8e7'),
    op('C86', 'هجوم وورال', 'Ruy Lopez, Worrall Attack', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 d1e2'),
    op('C88', 'المغلق مع التبييت', 'Ruy Lopez, Closed Castling', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 a4b3 b7b5 e1g1 f8e7'),
    op('C89', 'هجوم مارشال', 'Ruy Lopez, Marshall Attack', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 e8g8 c2c3 d7d5 e4d5 f6d5 f3e5 c6e5 e1e5 c7c6'),
    op('C90', 'المغلق مع d3', 'Ruy Lopez, Closed d3', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 a4b3 b7b5 d2d3 d7d6'),
    op('C92', 'المغلق مع h3', 'Ruy Lopez, Closed h3', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 a4b3 b7b5 e1g1 f8e7 f1e1 d7d6 c2c3 e8g8 h2h3'),
    op('C94', 'دفاع براير', 'Ruy Lopez, Breyer Defence', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 a4b3 b7b5 e1g1 f8e7 f1e1 d7d6 c2c3 e8g8 h2h3 c6b8'),
    op('C96', 'دفاع تشيغورين', 'Ruy Lopez, Chigorin', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 a4b3 b7b5 e1g1 f8e7 f1e1 d7d6 c2c3 e8g8 h2h3 c6a5 b3c2 c7c5'),
    // D — queen pawn / gambits / Gruenfeld
    op('D00', 'لعبة بيدق الوزير', 'Queen Pawn Game', 'd2d4 d7d5'),
    op('D01', 'هجوم ريختر-فيريسوف', 'Richter-Veresov Attack', 'd2d4 d7d5 b1c3 g8f6 c1g5'),
    op('D02', 'نظام لندن', 'London System', 'd2d4 d7d5 c1f4'),
    op('D03', 'هجوم توري ضد d5', 'Torre Attack vs d5', 'd2d4 d7d5 g1f3 g8f6 c1g5'),
    op('D04', 'نظام كول', 'Colle System', 'd2d4 d7d5 g1f3 g8f6 e2e3'),
    op('D06', 'غامبت الوزير', 'Queen Gambit', 'd2d4 d7d5 c2c4'),
    op('D07', 'دفاع تشيغورين ضد الغامبت', 'Queen Gambit, Chigorin', 'd2d4 d7d5 c2c4 b8c6'),
    op('D08', 'غامبت ألبين المضاد', 'Albin Countergambit', 'd2d4 d7d5 c2c4 e7e5'),
    op('D10', 'الدفاع السلافي', 'Slav Defence', 'd2d4 d7d5 c2c4 c7c6'),
    op('D11', 'السلافي مع حصان', 'Slav with Nf3', 'd2d4 d7d5 c2c4 c7c6 g1f3'),
    op('D12', 'السلافي مع Bf5', 'Slav, Bf5', 'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 e2e3 c8f5'),
    op('D13', 'السلافي التبادل', 'Slav, Exchange', 'd2d4 d7d5 c2c4 c7c6 c4d5 c6d5 b1c3 g8f6 c1f4'),
    op('D16', 'السلافي المقبول', 'Slav Accepted', 'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4'),
    op('D17', 'السلافي التشيكي', 'Slav, Czech', 'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5'),
    op('D20', 'غامبت الوزير المقبول', 'Queen Gambit Accepted', 'd2d4 d7d5 c2c4 d5c4'),
    op('D21', 'المقبول مع حصان', 'QGA with Nf3', 'd2d4 d7d5 c2c4 d5c4 g1f3'),
    op('D25', 'المقبول الكلاسيكي المبكر', 'QGA, Classical Formation', 'd2d4 d7d5 c2c4 d5c4 g1f3 g8f6 e2e3 e7e6 f1c4 c7c5'),
    op('D30', 'غامبت الوزير المرفوض', 'Queen Gambit Declined', 'd2d4 d7d5 c2c4 e7e6'),
    op('D31', 'المرفوض مع حصان الوزير', 'QGD with Nc3', 'd2d4 d7d5 c2c4 e7e6 b1c3'),
    op('D32', 'دفاع تاراش', 'Tarrasch Defence', 'd2d4 d7d5 c2c4 e7e6 b1c3 c7c5'),
    op('D35', 'المرفوض التبادل', 'QGD, Exchange', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c4d5 e6d5'),
    op('D36', 'التبادل مع Bg5', 'QGD, Exchange Bg5', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c4d5 e6d5 c1g5 c7c6 e2e3 f8e7 d1c2'),
    op('D37', 'المرفوض مع حصان الملك', 'QGD with Nf3', 'd2d4 d7d5 c2c4 e7e6 g1f3'),
    op('D38', 'دفاع راغوزين', 'Ragozin Defence', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 g1f3 f8b4'),
    op('D40', 'شبه تاراش', 'Semi-Tarrasch Defence', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 g1f3 c7c5'),
    op('D43', 'شبه السلافي', 'Semi-Slav Defence', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 g1f3 c7c6'),
    op('D44', 'نظام بوتفينيك', 'Semi-Slav, Botvinnik', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 g1f3 c7c6 c1g5 d5c4 e2e4 b7b5'),
    op('D45', 'شبه السلافي الهادئ', 'Semi-Slav, Quiet', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 g1f3 c7c6 e2e3'),
    op('D47', 'نظام ميران', 'Semi-Slav, Meran', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 g1f3 c7c6 e2e3 b8d7 f1d3 d5c4 d3c4 b7b5 c4d3 a7a6 e3e4 c6c5'),
    op('D50', 'المرفوض مع Bg5', 'QGD with Bg5', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5'),
    op('D51', 'كامبريدج سبرينغز', 'Cambridge Springs Defence', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 b8d7 g1f3 c7c6 e2e3 d8a5'),
    op('D53', 'المرفوض مع Be7', 'QGD with Be7', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7'),
    op('D55', 'الأرثوذكسي الحديث', 'QGD, Neo-Orthodox', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3'),
    op('D58', 'دفاع تارتاكوفر', 'Tartakower Defence', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3 h7h6 g5h4 b7b6'),
    op('D60', 'الدفاع الأرثوذكسي', 'QGD, Orthodox', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 b8d7'),
    op('D70', 'دفاع غرونفيلد', 'Gruenfeld Defence', 'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5'),
    op('D71', 'غرونفيلد فيانكيتو', 'Gruenfeld, Fianchetto', 'd2d4 g8f6 c2c4 g7g6 g2g3 d7d5 f1g2'),
    op('D80', 'غرونفيلد مع Bg5', 'Gruenfeld with Bg5', 'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c1g5'),
    op('D82', 'غرونفيلد مع Bf4', 'Gruenfeld with Bf4', 'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c1f4'),
    op('D85', 'غرونفيلد التبادل', 'Gruenfeld, Exchange', 'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c4d5 f6d5 e2e4'),
    op('D87', 'غرونفيلد سباسكي', 'Gruenfeld, Spassky', 'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c4d5 f6d5 e2e4 d5c3'),
    op('D90', 'غرونفيلد مع حصان', 'Gruenfeld with Nf3', 'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 g1f3'),
    op('D96', 'غرونفيلد النظام الروسي', 'Gruenfeld, Russian System', 'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 g1f3 f8g7 d1b3'),
    // E — Indian defences
    op('E00', 'بيدق الوزير الهندي', 'Queen Pawn, Indian', 'd2d4 g8f6 c2c4 e7e6'),
    op('E01', 'الافتتاح الكتالوني', 'Catalan Opening', 'd2d4 g8f6 c2c4 e7e6 g2g3'),
    op('E02', 'الكتالوني المفتوح', 'Catalan, Open', 'd2d4 g8f6 c2c4 e7e6 g2g3 d7d5 f1g2 d5c4'),
    op('E06', 'الكتالوني المغلق', 'Catalan, Closed', 'd2d4 g8f6 c2c4 e7e6 g2g3 d7d5 f1g2 f8e7'),
    op('E10', 'دفاع ملكة الهند', 'Queen Indian Defence', 'd2d4 g8f6 c2c4 e7e6 g1f3 b7b6'),
    op('E11', 'دفاع بوغو-الهند', 'Bogo-Indian Defence', 'd2d4 g8f6 c2c4 e7e6 g1f3 f8b4'),
    op('E12', 'ملكة الهند مع a3', 'Queen Indian, a3', 'd2d4 g8f6 c2c4 e7e6 g1f3 b7b6 a2a3'),
    op('E15', 'ملكة الهند فيانكيتو', 'Queen Indian, Fianchetto', 'd2d4 g8f6 c2c4 e7e6 g1f3 b7b6 g2g3'),
    op('E20', 'دفاع نيمزو-الهند', 'Nimzo-Indian Defence', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4'),
    op('E21', 'نيمزو ثلاثة أحصنة', 'Nimzo-Indian, Three Knights', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 g1f3'),
    op('E22', 'نيمزو سبيلمان', 'Nimzo-Indian, Spielmann', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 d1b3'),
    op('E24', 'نيمزو زيميش', 'Nimzo-Indian, Saemisch', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 a2a3'),
    op('E25', 'زيميش الرئيسي', 'Nimzo-Indian, Saemisch Main', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 a2a3 b4c3 b2c3 c7c5'),
    op('E30', 'نيمزو لينينغراد', 'Nimzo-Indian, Leningrad', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 c1g5'),
    op('E32', 'نيمزو الكلاسيكي', 'Nimzo-Indian, Classical', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 d1c2'),
    op('E34', 'الكلاسيكي نوا', 'Nimzo-Indian, Noa', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 d1c2 d7d5'),
    op('E40', 'نيمزو روبنشتاين', 'Nimzo-Indian, Rubinstein', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3'),
    op('E41', 'روبنشتاين هوبنر', 'Nimzo-Indian, Huebner', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 c7c5'),
    op('E43', 'روبنشتاين فيشر', 'Nimzo-Indian, Fischer', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 b7b6'),
    op('E50', 'روبنشتاين مع Bd3', 'Nimzo-Indian, Rubinstein Bd3', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 c7c5 f1d3'),
    op('E60', 'دفاع ملك الهند', 'King Indian Defence', 'd2d4 g8f6 c2c4 g7g6'),
    op('E62', 'ملك الهند فيانكيتو', 'KID, Fianchetto', 'd2d4 g8f6 c2c4 g7g6 g2g3 f8g7 f1g2 e8g8 b1c3 d7d6 g1f3'),
    op('E68', 'فيانكيتو الكلاسيكي', 'KID, Fianchetto Classical', 'd2d4 g8f6 c2c4 g7g6 g2g3 f8g7 f1g2 e8g8 b1c3 d7d6 g1f3 b8c6 e1g1 e7e5'),
    op('E70', 'ملك الهند مع e4', 'KID with e4', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4'),
    op('E73', 'ملك الهند مع Be2', 'KID with Be2', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 f1e2'),
    op('E76', 'هجوم البيادق الأربعة', 'KID, Four Pawns Attack', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 f2f4'),
    op('E80', 'ملك الهند زيميش', 'KID, Saemisch', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 f2f3'),
    op('E83', 'زيميش مع Nc6', 'KID, Saemisch Nc6', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 f2f3 e8g8 c1e3 b8c6'),
    op('E90', 'ملك الهند مع حصان', 'KID with Nf3', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3'),
    op('E92', 'ملك الهند الكلاسيكي', 'KID, Classical', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5'),
    op('E93', 'نظام بتروسيان', 'KID, Petrosian System', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5 d4d5'),
    op('E97', 'مار دل بلاتا', 'KID, Mar del Plata', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 b8c6 e1g1 e7e5 d4d5 c6e7'),
    op('E99', 'مار دل بلاتا الرئيسي', 'KID, Mar del Plata Main', 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 b8c6 e1g1 e7e5 d4d5 c6e7 f3e1 f6d7 c1e3 f7f5 f2f3 f5f4 e3f2 g6g5')
  ];

  // Longest-prefix opening match for a UCI move list (extra helper).
  function detectOpening(uciMoves) {
    if (!Array.isArray(uciMoves) || !uciMoves.length) return null;
    var best = null;
    OPENINGS.forEach(function (o) {
      if (o.moves.length > uciMoves.length) return;
      for (var i = 0; i < o.moves.length; i++) if (o.moves[i] !== uciMoves[i]) return;
      if (!best || o.moves.length > best.moves.length) best = o;
    });
    return best;
  }

  // --------------------------------------------------------------- traps ----
  function trap(nameAr, moves, ideaAr) {
    return { nameAr: nameAr, moves: moves.split(' '), ideaAr: ideaAr };
  }
  var TRAPS = [
    trap('فخ ليغال', 'e2e4 e7e5 g1f3 d7d6 f1c4 c8g4 b1c3 b8c6 f3e5 g4d1 c4f7 e8e7 c3d5',
      'يضحي الأبيض بالوزير ظاهرياً، فإذا أُسر جاء Bxf7+ ثم Nd5# مات بقطع صغيرة.'),
    trap('مات الأحمق', 'f2f3 e7e5 g2g4 d8h4',
      'أسرع مات ممكن: إضعاف قطر الملك بـf3 وg4 يسمح بـQh4#.'),
    trap('مات الراعي', 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7',
      'هجوم مبكر على f7 أضعف نقطة قرب الملك، وينجح فقط إذا لم يدافع الأسود بـg6 أو Qe7.'),
    trap('فخ بلاكبيرن شيلينغ', 'e2e4 e7e5 g1f3 b8c6 f1c4 c6d4 f3e5 d8g5 e5f7 g5g2 h1f1 g2e4 c4e2 d4f3',
      'طمع الأبيض بأسر f7 يفتح هجوماً قاتلاً على ملكه ينتهي بـNf3#.'),
    trap('فخ الفيل', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 b8d7 c4d5 e6d5 c3d5 f6d5 g5d8 f8b4 d1d2 b4d2 e1d2 e8d8',
      'يظن الأبيض أنه ربح بيدقاً بـNxd5، لكن Bb4+ يسترد الوزير ويبقى الأسود متفوقاً بقطعة.'),
    trap('فخ لاسكر', 'd2d4 d7d5 c2c4 e7e5 d4e5 d5d4 e2e3 f8b4 c1d2 d4e3 d2b4 e3f2 e1e2 f2g1n h1g1 c8g4',
      'في غامبت ألبين يتقدم بيدق d4 حتى الترقية بحصان مع كش، ويخسر الأبيض مادة وموقفاً.'),
    trap('فخ ستافورد', 'e2e4 e7e5 g1f3 g8f6 f3e5 b8c6 e5c6 d7c6 d2d3 f8c5 c1g5 f6e4 g5d8 c5f2 e1e2 c8g4',
      'أسر الوزير Bxd8 يقود إلى Bxf2+ ثم Bg4#؛ الطمع بالمادة يعاقَب بمات.'),
    trap('فخ إنجلوند', 'd2d4 e7e5 d4e5 b8c6 g1f3 d8e7 c1f4 e7b4 f4d2 b4b2 d2c3 f8b4 d1d2 b4c3 d2c3 b2c1',
      'وزير الأسود يتوغل ويأسر b2، وينتهي الأمر بـQc1# إذا حاول الأبيض حبسه بلا حساب.'),
    trap('فخ هالوسار', 'd2d4 d7d5 e2e4 d5e4 b1c3 g8f6 f2f3 e4f3 d1f3 d8d4 c1e3 d4b4 e1c1 c8g4 c3b5',
      'في غامبت بلاكمار-ديمر يهدد Nb5 الوزير والمات على c7 معاً.'),
    trap('الفخ السيبيري', 'e2e4 c7c5 d2d4 c5d4 c2c3 d4c3 b1c3 b8c6 g1f3 e7e6 f1c4 d8c7 e1g1 g8f6 d1e2 f6g4 h2h3 c6d4',
      'في سميث-مورا يأتي Nd4 مهاجماً الوزير وحصان f3 معاً بعد Ng4 الخادع.'),
    trap('فخ مورتيمر', 'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 d2d3 c6e7 f3e5 c7c6 b5a4 d8a5',
      'أسر e5 الطماع في برلين يقابل بـc6 ثم Qa5+ مسترداً القطعة مع أفضلية.'),
    trap('فخ سفينة نوح', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 d7d6 d2d4 b7b5 a4b3 c6d4 f3d4 e5d4 d1d4 c7c5 d4d5 c8e6 d5c6 e6d7 c6d5 c5c4',
      'فيل b3 يُحبس ببيادق a6 وb5 وc4 إذا أسر الأبيض في المركز بلا حذر.'),
    trap('فخ صنارة الصيد', 'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6g4 h2h3 h7h5 h3g4 h5g4 f3e1 d8h4 f2f3 g4g3',
      'أسر حصان g4 يفتح عمود h أمام القلعة، ويقترب المات على h2 وg3.'),
    trap('الكبد المقلي', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 d7d5 e4d5 f6d5 g5f7 e8f7 d1f3 f7e6 b1c3',
      'تضحية حصان على f7 تجر الملك إلى الوسط حيث تهاجمه كل القطع البيضاء.'),
    trap('هجوم تراكسلر المضاد', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 f8c5 g5f7 c5f2 e1f1 d8e7 f7h8 d7d5 e4d5 c6d4',
      'بدل الدفاع عن f7 يضحي الأسود بفيله على f2 ويشن هجوماً مضاداً عنيفاً.'),
    trap('فخ مونتيتشيلي', 'd2d4 g8f6 c2c4 e7e6 g1f3 f8b4 c1d2 b4d2 d1d2 b7b6 g2g3 c8b7 f1g2 e8g8 e1g1 c7c5 d4c5 b6c5 d2d6',
      'Qd6 يهاجم قلعة a8 وحصان f6 معاً في بوغو-الهند.'),
    trap('فخ كينينغر', 'd2d4 g8f6 c2c4 e7e5 d4e5 f6g4 e2e4 g4e5 f2f4 e5c6 c1e3 f8b4 b1c3 d8h4 g2g3 b4c3 b2c3 h4e7',
      'في بودابست يؤدي Qh4+ وBxc3+ إلى إضعاف ملك الأبيض وربح المادة.'),
    trap('فخ كارو-كان', 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 b8d7 d1e2 g8f6 e4d6',
      'Nd6# مات مخنوق بقطع الأسود نفسه إذا لعب Ngf6 بلا انتباه.'),
    trap('فخ ستونتون الهولندي', 'd2d4 f7f5 e2e4 f5e4 b1c3 g8f6 c1g5 d7d5 g5f6 e7f6 d1h5 g7g6 h5d5 d8d5 c3d5',
      'Qh5+ يجبر g6 فيسقط بيدق d5 وتبقى بنية الأسود محطمة.'),
    trap('فخ غرونفيلد', 'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c1f4 f8g7 e2e3 e8g8 c4d5 f6d5 c3d5 d8d5 f4c7 d5a5',
      'أسر Bxc7 الطماع يقابل بـQa5+ مسترداً القطعة مع هجوم.'),
    trap('غامبت موتسيو', 'e2e4 e7e5 f2f4 e5f4 g1f3 g7g5 f1c4 g5g4 e1g1 g4f3 d1f3',
      'يضحي الأبيض بحصان كامل مقابل هجوم ساحق على f7 وملك مكشوف.'),
    trap('فخ الوزير الإيطالي', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 d2d3 g8f6 b1c3 d7d6 c1g5 h7h6 g5h4 g7g5 f3g5 h6g5 h4g5',
      'Nxg5 يفتح خطوطاً على ملك الأسود، وأسر الفيل يعرّي الملك أكثر.'),
    trap('فخ الاسكندنافي', 'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6 g1f3 c7c6 f1c4 c8f5 c1d2 e7e6 c3d5 a5d8 d5f6 g7f6',
      'Nd5 يهدد الوزير وحصان f6، وأسره يدمر بنية بيادق الأسود.'),
    trap('فخ الفرنسي ميلنر-باري', 'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 e4e5 f6d7 f2f4 c7c5 g1f3 b8c6 c1e3 d8b6 a2a3 c5d4 f3d4 b6b2 c3a4 b2a3 c2c3',
      'أسر b2 الطماع يحبس الوزير الأسود في جناح الوزير بينما يهاجم الأبيض الملك.'),
    trap('فخ بودابست فاجاروفيتش', 'd2d4 g8f6 c2c4 e7e5 d4e5 f6e4',
      'بدل Ng4 يلعب الأسود Ne4 فوراً مهدداً Bb4+ ومضاعفة البيادق.'),
    trap('فخ داميانو في بتروف', 'e2e4 e7e5 g1f3 g8f6 f3e5 f6e4 d1e2 e4f6 e5c6 f8e7 c6d8 e8d8',
      'أسر e4 الطماع يقابل بـQe2، ثم Nc6+ كش مكشوف يربح الوزير.')
  ];

  // ---------------------------------------------------------------- bots ----
  // 34 original bots: 10 levels x (attacking / defensive / balanced) + 4 special.
  var BOT_ELOS = [400, 600, 800, 1000, 1200, 1400, 1600, 1850, 2150, 2450];
  var BOT_NAMES = {
    attacking: ['الشرارة', 'المشاكس', 'الصقر الصغير', 'المهاجم', 'العاصفة الصغيرة',
                'النمر', 'الصاعقة', 'البركان', 'الإعصار', 'ملك الهجوم'],
    defensive: ['الحارس', 'السور', 'الصبور', 'الجدار الصغير', 'المتحصّن',
                'الصخرة', 'الحصن', 'القلعة', 'السد المنيع', 'ملك الدفاع'],
    balanced:  ['المتدرب', 'الطالب', 'الهاوي', 'المتوازن', 'المخطط',
                'الاستراتيجي', 'الخبير', 'الأستاذ', 'العبقري', 'البطل']
  };
  var BOT_STYLE_AR = { attacking: 'هجومي', defensive: 'دفاعي', balanced: 'محايد', special: 'خاص' };
  var BOT_DESC = {
    attacking: 'يحب التضحيات وفتح الخطوط نحو ملكك، ويضغط منذ النقلات الأولى.',
    defensive: 'يبني جداراً صلباً وينتظر خطأك، ويعاقب التضحيات غير المحسوبة.',
    balanced: 'يلعب بهدوء وتوازن، يطوّر قطعه ويستغل الأخطاء الصغيرة تدريجياً.'
  };
  var BOTS = [];
  ['attacking', 'defensive', 'balanced'].forEach(function (style) {
    BOT_ELOS.forEach(function (elo, idx) {
      BOTS.push({
        id: 'bot-' + style + '-' + (idx + 1),
        nameAr: BOT_NAMES[style][idx],
        elo: elo,
        style: style,
        styleAr: BOT_STYLE_AR[style],
        level: idx + 1,
        descAr: BOT_DESC[style] + ' مستواه التقريبي ' + elo + '.'
      });
    });
  });
  [
    { id: 'bot-special-sage', nameAr: 'الحكيم الصامت', elo: 2600,
      descAr: 'بوت خاص يلعب كأستاذ كبير: صبر عميق ونهايات لعب قاتلة.' },
    { id: 'bot-special-storm', nameAr: 'العاصفة الكبرى', elo: 2800,
      descAr: 'بوت خاص هجومي بلا رحمة، يحسب التضحيات حتى النهاية.' },
    { id: 'bot-special-wall', nameAr: 'الجدار الأخير', elo: 2900,
      descAr: 'بوت خاص دفاعي شبه مستحيل الاختراق، يحوّل التعادل إلى فوز.' },
    { id: 'bot-special-shadow', nameAr: 'الظل', elo: 3100,
      descAr: 'أقوى بوت في التطبيق: دقة محرك كاملة تقريباً، تحدٍّ للمحترفين فقط.' }
  ].forEach(function (b) {
    b.style = 'special'; b.styleAr = BOT_STYLE_AR.special; b.level = 11;
    BOTS.push(b);
  });

  // ----------------------------------------------------------- tournament ----
  // Plain JSON state; functions mutate and return the tournament object.
  // Formats: 'round-robin' (دوري), 'knockout' (إقصاء), 'swiss' (سويسري).
  function normalizePlayers(players) {
    return (players || []).map(function (p, i) {
      var obj = typeof p === 'string' ? { name: p } : (p || {});
      return {
        id: obj.id !== undefined ? obj.id : 'p' + (i + 1),
        name: obj.name || ('لاعب ' + (i + 1)),
        rating: isNum(obj.rating) ? obj.rating : 0,
        seed: i + 1,
        score: 0, wins: 0, draws: 0, losses: 0, byes: 0,
        opponents: []
      };
    });
  }

  function makeMatch(white, black) {
    return {
      white: white ? white.id : null,
      black: black ? black.id : null,
      whiteName: white ? white.name : null,
      blackName: black ? black.name : null,
      result: null, winner: null
    };
  }

  function createTournament(players, format, opts) {
    opts = opts || {};
    var fmt = ['round-robin', 'knockout', 'swiss'].indexOf(format) >= 0 ? format : 'round-robin';
    var ps = normalizePlayers(players);
    var t = {
      format: fmt,
      players: ps,
      rounds: [],
      currentRound: 0,
      totalRounds: isNum(opts.rounds) ? opts.rounds : null,
      status: ps.length < 2 ? 'finished' : 'playing',
      champion: null
    };
    if (fmt === 'round-robin' && ps.length >= 2) {
      // Circle method: fix first player, rotate the rest.
      var ring = ps.slice();
      if (ring.length % 2) ring.push(null); // bye slot
      var roundsCount = ring.length - 1;
      for (var r = 0; r < roundsCount; r++) {
        var matches = [];
        for (var k = 0; k < ring.length / 2; k++) {
          var a = ring[k], b = ring[ring.length - 1 - k];
          if (!a || !b) {
            var byePlayer = a || b;
            if (byePlayer) matches.push({ white: byePlayer.id, black: null,
              whiteName: byePlayer.name, blackName: null, result: 'bye', winner: byePlayer.id });
          } else {
            matches.push(r % 2 ? makeMatch(b, a) : makeMatch(a, b));
          }
        }
        t.rounds.push(matches);
        ring.splice(1, 0, ring.pop());
      }
      t.totalRounds = t.rounds.length;
    }
    if (fmt === 'knockout' && ps.length >= 2) {
      // Seed by rating (desc), pair 1 vs last, 2 vs second-last, ...;
      // top seeds receive byes when the field is not a power of two.
      var seeded = ps.slice().sort(function (x, y) { return y.rating - x.rating || x.seed - y.seed; });
      var size = 1;
      while (size < seeded.length) size *= 2;
      var slots = seeded.slice();
      while (slots.length < size) slots.push(null);
      var first = [];
      for (var s = 0; s < size / 2; s++) {
        var hi = slots[s], lo = slots[size - 1 - s];
        if (hi && !lo) first.push({ white: hi.id, black: null, whiteName: hi.name,
          blackName: null, result: 'bye', winner: hi.id });
        else first.push(makeMatch(hi, lo));
      }
      t.rounds.push(first);
      t.totalRounds = Math.log2(size);
    }
    if (fmt === 'swiss') {
      t.totalRounds = t.totalRounds || Math.max(1, Math.ceil(Math.log2(Math.max(2, ps.length))));
    }
    return t;
  }

  function playerById(t, id) {
    for (var i = 0; i < t.players.length; i++) if (t.players[i].id === id) return t.players[i];
    return null;
  }

  function pairSwissRound(t) {
    var sorted = t.players.slice().sort(function (a, b) {
      return b.score - a.score || b.rating - a.rating || a.seed - b.seed;
    });
    var matches = [];
    var pool = sorted.slice();
    if (pool.length % 2) {
      // Bye: lowest-ranked player who has not had one yet.
      var byeIdx = pool.length - 1;
      for (var i = pool.length - 1; i >= 0; i--) {
        if (!pool[i].byes) { byeIdx = i; break; }
      }
      var byePlayer = pool.splice(byeIdx, 1)[0];
      matches.push({ white: byePlayer.id, black: null, whiteName: byePlayer.name,
        blackName: null, result: 'bye', winner: byePlayer.id });
    }
    while (pool.length) {
      var a = pool.shift();
      var pick = 0;
      for (var j = 0; j < pool.length; j++) {
        if (a.opponents.indexOf(pool[j].id) === -1) { pick = j; break; }
      }
      var b = pool.splice(pick, 1)[0];
      matches.push(makeMatch(a, b));
    }
    return matches;
  }

  // pairRound(t) -> matches of the next round (also stored in t.rounds).
  // Round-robin/knockout rounds are pre-built / built from winners; Swiss
  // rounds are paired on demand by score, avoiding rematches where possible.
  function pairRound(t) {
    if (!t || t.status === 'finished') return [];
    if (t.format === 'swiss') {
      if (t.rounds.length >= t.totalRounds) { finishTournament(t); return []; }
      var matches = pairSwissRound(t);
      t.rounds.push(matches);
      t.currentRound = t.rounds.length - 1;
      applyByes(t, matches);
      return matches;
    }
    // round-robin / knockout: return the first round with unplayed matches.
    for (var r = 0; r < t.rounds.length; r++) {
      var pending = t.rounds[r].some(function (m) { return !m.result; });
      if (pending) { t.currentRound = r; applyByes(t, t.rounds[r]); return t.rounds[r]; }
    }
    if (t.format === 'knockout') {
      var last = t.rounds[t.rounds.length - 1] || [];
      var winners = last.map(function (m) { return playerById(t, m.winner); }).filter(Boolean);
      if (winners.length === 1) { finishTournament(t, winners[0]); return []; }
      var next = [];
      for (var k = 0; k + 1 < winners.length; k += 2) next.push(makeMatch(winners[k], winners[k + 1]));
      if (winners.length % 2) {
        var w = winners[winners.length - 1];
        next.push({ white: w.id, black: null, whiteName: w.name, blackName: null,
          result: 'bye', winner: w.id });
      }
      t.rounds.push(next);
      t.currentRound = t.rounds.length - 1;
      applyByes(t, next);
      return next;
    }
    finishTournament(t);
    return [];
  }

  function applyByes(t, matches) {
    matches.forEach(function (m) {
      if (m.result === 'bye' && !m._byeApplied) {
        m._byeApplied = true;
        var p = playerById(t, m.winner);
        if (p) { p.score += 1; p.byes += 1; }
      }
    });
  }

  function finishTournament(t, champion) {
    t.status = 'finished';
    var table = standings(t);
    t.champion = champion ? champion.id : (table.length ? table[0].id : null);
  }

  // recordResult(t, roundIndex, matchIndex, result, opts)
  // result: '1-0' | '0-1' | '1/2-1/2' (also 'draw'). In knockout a draw
  // advances opts.winnerId, else the higher-rated / better-seeded player.
  // Recording the same match twice is a no-op (scores never double-count).
  function recordResult(t, roundIndex, matchIndex, result, opts) {
    opts = opts || {};
    if (!t || !t.rounds[roundIndex]) return t;
    var m = t.rounds[roundIndex][matchIndex];
    if (!m || m.result) return t;
    var white = playerById(t, m.white), black = playerById(t, m.black);
    if (!white || !black) return t;
    var res = result === 'draw' ? '1/2-1/2' : result;
    if (['1-0', '0-1', '1/2-1/2'].indexOf(res) === -1) return t;
    m.result = res;
    white.opponents.push(black.id);
    black.opponents.push(white.id);
    if (res === '1-0') {
      white.score += 1; white.wins++; black.losses++; m.winner = white.id;
    } else if (res === '0-1') {
      black.score += 1; black.wins++; white.losses++; m.winner = black.id;
    } else {
      white.score += 0.5; black.score += 0.5; white.draws++; black.draws++;
      if (t.format === 'knockout') {
        var adv = opts.winnerId ? playerById(t, opts.winnerId) : null;
        if (!adv || (adv.id !== white.id && adv.id !== black.id)) {
          adv = (black.rating > white.rating ||
                 (black.rating === white.rating && black.seed < white.seed)) ? black : white;
        }
        m.winner = adv.id;
      }
    }
    // Auto-finish when everything is played.
    var allDone = t.rounds.every(function (round) {
      return round.every(function (mm) { return !!mm.result; });
    });
    if (allDone) {
      if (t.format === 'knockout') {
        var lastRound = t.rounds[t.rounds.length - 1];
        if (lastRound.length === 1 && lastRound[0].winner) {
          finishTournament(t, playerById(t, lastRound[0].winner));
        } else pairRound(t); // build the next knockout round
      } else if (t.format === 'swiss' && t.rounds.length < t.totalRounds) {
        // more Swiss rounds remain; caller pairs the next one
      } else {
        finishTournament(t);
      }
    }
    return t;
  }

  // standings(t) -> ranked copy: score desc, Buchholz desc, wins desc, rating.
  function standings(t) {
    if (!t) return [];
    var scoreOf = {};
    t.players.forEach(function (p) { scoreOf[p.id] = p.score; });
    return t.players.map(function (p) {
      var buchholz = p.opponents.reduce(function (s, id) { return s + (scoreOf[id] || 0); }, 0);
      return {
        id: p.id, name: p.name, rating: p.rating, seed: p.seed,
        score: p.score, wins: p.wins, draws: p.draws, losses: p.losses,
        byes: p.byes, buchholz: buchholz
      };
    }).sort(function (a, b) {
      return b.score - a.score || b.buchholz - a.buchholz ||
             b.wins - a.wins || b.rating - a.rating || a.seed - b.seed;
    }).map(function (row, i) { row.rank = i + 1; return row; });
  }

  var Tournament = {
    createTournament: createTournament,
    pairRound: pairRound,
    recordResult: recordResult,
    standings: standings
  };

  // -------------------------------------------------------------- search ----
  function normalizeText(s) {
    return String(s === undefined || s === null ? '' : s)
      .toLowerCase()
      .replace(/[\u064B-\u0652\u0640]/g, '')  // Arabic diacritics + tatweel
      .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
      .trim();
  }

  function gameFens(game) {
    if (Array.isArray(game.fens)) return game.fens;
    var conv = pgnToUci(game);
    return conv.fens || [];
  }

  // searchArchive(games, query) -> matching games (original references).
  // query: free text, or {text, player, white, black, result, eco, fen}.
  // A query string containing '/' is also tried as a FEN (board part match).
  // Games may be parsePGN objects or raw PGN strings.
  function searchArchive(games, query) {
    if (!Array.isArray(games)) return [];
    var q = typeof query === 'string' ? { text: query } : (query || {});
    var text = normalizeText(q.text || '');
    var player = normalizeText(q.player || '');
    var white = normalizeText(q.white || '');
    var black = normalizeText(q.black || '');
    var result = q.result || '';
    var eco = String(q.eco || '').toUpperCase();
    var fen = q.fen || (typeof query === 'string' && query.indexOf('/') >= 0 ? query : '');
    var fenBoard = fen ? String(fen).trim().split(/\s+/)[0] : '';

    return games.filter(function (raw) {
      var g = typeof raw === 'string' ? parsePGN(raw)[0] : raw;
      if (!g) return false;
      var tags = g.tags || {};
      if (result && (g.result || tags.Result) !== result) return false;
      if (eco && String(tags.ECO || '').toUpperCase() !== eco) return false;
      if (white && normalizeText(tags.White).indexOf(white) === -1) return false;
      if (black && normalizeText(tags.Black).indexOf(black) === -1) return false;
      if (player &&
          normalizeText(tags.White).indexOf(player) === -1 &&
          normalizeText(tags.Black).indexOf(player) === -1) return false;
      if (fenBoard) {
        var fens = gameFens(g);
        var hit = fens.some(function (f) { return String(f).split(/\s+/)[0] === fenBoard; });
        if (!hit) return false;
      }
      if (text && !fenBoard) {
        var hay = normalizeText(
          Object.keys(tags).map(function (k) { return tags[k]; }).join(' ') +
          ' ' + (g.moves || []).join(' ') + ' ' + (g.result || '')
        );
        var terms = text.split(/\s+/).filter(Boolean);
        for (var i = 0; i < terms.length; i++) {
          if (hay.indexOf(terms[i]) === -1) return false;
        }
      }
      return true;
    });
  }

  // ------------------------------------------------------------ settings ----
  function deepFreeze(obj) {
    Object.keys(obj).forEach(function (k) {
      if (obj[k] && typeof obj[k] === 'object') deepFreeze(obj[k]);
    });
    return Object.freeze(obj);
  }

  var DEFAULT_SETTINGS = deepFreeze({
    language: 'ar',
    direction: 'rtl',
    engine: {
      name: 'Stockfish',
      fastDepth: 14,          // quick analysis depth
      deepDepth: 30,          // deep analysis depth (adjustable up to maxDepth)
      maxDepth: 36,
      fastTimeMs: 1000,
      deepTimeMs: 10000,
      moveTimeMs: 3000,
      multiPv: 3,
      threads: 2,
      hashMb: 128,
      skillLevel: 20,
      contempt: 0,
      showLines: 3,
      analysisMovesLimit: 0   // 0 = analyse all moves
    },
    analysis: {
      classifyMoves: true,
      explainMoves: true,
      showAccuracy: true,
      showEstimatedRating: true,
      puzzleMinCpLoss: 150,
      blunderAlertCp: 200
    },
    game: {
      playerColor: 'white',
      botId: 'bot-balanced-5',
      timeControlMinutes: 10,
      incrementSeconds: 0,
      allowTakeback: true,
      allowHints: true,
      autoQueen: false,
      confirmResign: true
    },
    board: {
      theme: 'dark',
      boardTheme: 'brown',
      pieceSet: 'classic',
      showCoordinates: true,
      highlightLastMove: true,
      highlightLegalMoves: true,
      showArrows: true,
      animationMs: 200,
      flipBoard: false
    },
    sound: {
      enabled: true,
      volume: 0.8,
      move: true,
      capture: true,
      check: true,
      castle: true,
      gameEnd: true,
      vibrate: false
    },
    ui: {
      fontFamily: 'Lora, Noto Sans Arabic, sans-serif',
      fontScale: 1,
      showEvalBar: true,
      showMoveList: true,
      notation: 'san'
    }
  });

  // Shallow-merge user settings over defaults per section (extra helper).
  function mergeSettings(user) {
    var out = {};
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
      var d = DEFAULT_SETTINGS[k];
      if (d && typeof d === 'object') {
        out[k] = {};
        Object.keys(d).forEach(function (kk) { out[k][kk] = d[kk]; });
        if (user && user[k] && typeof user[k] === 'object') {
          Object.keys(user[k]).forEach(function (kk) { out[k][kk] = user[k][kk]; });
        }
      } else {
        out[k] = user && user[k] !== undefined ? user[k] : d;
      }
    });
    return out;
  }

  var api = {
    START_FEN: START_FEN,
    parsePGN: parsePGN,
    pgnToUci: pgnToUci,
    exportPGN: exportPGN,
    classifyMove: classifyMove,
    accuracyFromCplosses: accuracyFromCplosses,
    winPercent: winPercent,
    estimatedRating: estimatedRating,
    explainMove: explainMove,
    makePuzzles: makePuzzles,
    OPENINGS: OPENINGS,
    TRAPS: TRAPS,
    BOTS: BOTS,
    detectOpening: detectOpening,
    Tournament: Tournament,
    createTournament: createTournament,
    pairRound: pairRound,
    recordResult: recordResult,
    standings: standings,
    searchArchive: searchArchive,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    mergeSettings: mergeSettings
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Q2KFeatures = api;
})(typeof window !== 'undefined' ? window : globalThis);
