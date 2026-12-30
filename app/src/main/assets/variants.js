// Chess Q2K — variants module (original code).
// Board convention matches assets/chess.js (ChessLib):
//   array of 64, index 0 = a8 ... 63 = h1, 'P'..'K' white, 'p'..'k' black, null = empty.
//
// Honest limits:
//  - This module knows variant *win conditions* and *move side-effects*
//    (atomic explosion, crazyhouse pocket). It does NOT generate variant-legal
//    moves: compulsory captures (antichess), drops (crazyhouse), atomic check
//    rules, racing-kings "no check" rule and Chess960 castling geometry must
//    be enforced by the app layer on top of ChessLib. ChessLib castling only
//    understands the standard king/rook squares.
//  - simpleEngineMove searches with standard legal moves only (no drops, no
//    explosion modelling); it is a fallback/variant sparring engine, not Stockfish.
(function (global) {
  'use strict';

  var STANDARD_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  var VARIANTS = [
    { id: 'standard', nameAr: 'الشطرنج القياسي', nameEn: 'Standard',
      descAr: 'القواعد العادية: كش مات للفوز، والجمود (ستيلميت) تعادل.',
      startFen: STANDARD_FEN },
    { id: 'chess960', nameAr: 'شطرنج 960 (فيشر)', nameEn: 'Chess960',
      descAr: 'ترتيب عشوائي قانوني لقطع الصف الأخير (960 وضعية): الفيلان على لونين مختلفين والملك بين الرخين. استخدم chess960Fen لتوليد وضعية جديدة.',
      startFen: STANDARD_FEN },
    { id: 'atomic', nameAr: 'الذري', nameEn: 'Atomic',
      descAr: 'عند أي أسر تنفجر القطعة الآسِرة والمأسورة وكل القطع المجاورة عدا البيادق. من يفجّر ملك الخصم يفوز، ولا يجوز تفجير ملكك.',
      startFen: STANDARD_FEN },
    { id: 'crazyhouse', nameAr: 'بيت المجانين', nameEn: 'Crazyhouse',
      descAr: 'القطع المأسورة تنضم إلى جيبك ويمكنك إنزالها على أي مربع فارغ بدل النقلة. القطعة المرقّاة تعود بيدقاً عند أسرها.',
      startFen: STANDARD_FEN },
    { id: 'horde', nameAr: 'الحشد', nameEn: 'Horde',
      descAr: 'الأبيض جيش من البيادق بلا ملك، والأسود بجيشه العادي. يفوز الأبيض بكش مات ملك الأسود، ويفوز الأسود بإبادة كل بيادق/قطع الأبيض.',
      startFen: 'rnbqkbnr/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP w kq - 0 1' },
    { id: 'kingofthehill', nameAr: 'ملك التل', nameEn: 'King of the Hill',
      descAr: 'يفوز من يوصل ملكه إلى أحد مربعات الوسط الأربعة (d4/e4/d5/e5)، أو بكش مات عادي.',
      startFen: STANDARD_FEN },
    { id: 'racingkings', nameAr: 'سباق الملوك', nameEn: 'Racing Kings',
      descAr: 'سباق لإيصال الملك إلى الصف الثامن؛ الكش ممنوع. إذا وصل الأبيض أولاً يحصل الأسود على نقلة أخيرة للتعادل بالوصول أيضاً.',
      startFen: '8/8/8/8/8/8/krbnNBRK/qrbnNBRQ w - - 0 1' },
    { id: 'threecheck', nameAr: 'ثلاثة كشات', nameEn: 'Three-check',
      descAr: 'يفوز من يعطي كشاً ثلاث مرات، أو بكش مات عادي قبل ذلك.',
      startFen: STANDARD_FEN },
    { id: 'antichess', nameAr: 'الشطرنج المضاد (الخاسر يفوز)', nameEn: 'Antichess',
      descAr: 'الأسر إجباري متى توفر، والملك قطعة عادية. يفوز من يخسر كل قطعه أو يعجز عن النقل.',
      startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1' }
  ];

  function variantById(id) {
    for (var i = 0; i < VARIANTS.length; i++) if (VARIANTS[i].id === id) return VARIANTS[i];
    return null;
  }

  // ---------- helpers ----------
  function fileOf(i) { return i % 8; }
  function rankOf(i) { return Math.floor(i / 8); } // 0 = rank 8
  function sqName(i) { return 'abcdefgh'[fileOf(i)] + (8 - rankOf(i)); }
  function parseSq(s) {
    if (typeof s === 'number') return s;
    if (typeof s !== 'string' || s.length < 2) return -1;
    var f = s.charCodeAt(0) - 97, r = 8 - (s.charCodeAt(1) - 48);
    return (f >= 0 && f < 8 && r >= 0 && r < 8) ? r * 8 + f : -1;
  }
  function colorOf(p) { return p === p.toUpperCase() ? 'w' : 'b'; }
  function opp(c) { return c === 'w' ? 'b' : 'w'; }

  // ---------- Chess960 ----------
  // Scharnagl numbering: index 518 is the standard arrangement.
  function arrangement960(index) {
    var files = new Array(8).fill(null);
    var n = index;
    // light-squared bishop on b/d/f/h, dark-squared on a/c/e/g
    files[[1, 3, 5, 7][n % 4]] = 'B'; n = Math.floor(n / 4);
    files[[0, 2, 4, 6][n % 4]] = 'B'; n = Math.floor(n / 4);
    var empty = [];
    for (var i = 0; i < 8; i++) if (!files[i]) empty.push(i);
    files[empty[n % 6]] = 'Q'; n = Math.floor(n / 6);
    empty = empty.filter(function (f) { return !files[f]; });
    var knightPairs = [[0,1],[0,2],[0,3],[0,4],[1,2],[1,3],[1,4],[2,3],[2,4],[3,4]];
    var pair = knightPairs[n % 10];
    files[empty[pair[0]]] = 'N';
    files[empty[pair[1]]] = 'N';
    empty = empty.filter(function (f) { return !files[f]; });
    // remaining three squares, left to right: R K R (king between rooks)
    files[empty[0]] = 'R'; files[empty[1]] = 'K'; files[empty[2]] = 'R';
    return files.join('');
  }

  function hashSeed(seed) {
    var s = String(seed), h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) % 960;
  }

  // chess960Fen()            -> random legal position
  // chess960Fen(0..959)      -> Scharnagl index (518 = standard)
  // chess960Fen(anythingElse)-> deterministic hash of the seed into 0..959
  function chess960Fen(seedOrIndex) {
    var index;
    if (seedOrIndex === undefined || seedOrIndex === null) {
      index = Math.floor(Math.random() * 960);
    } else if (typeof seedOrIndex === 'number' && isFinite(seedOrIndex) &&
               Math.floor(seedOrIndex) === seedOrIndex &&
               seedOrIndex >= 0 && seedOrIndex <= 959) {
      index = seedOrIndex;
    } else {
      index = hashSeed(seedOrIndex);
    }
    var back = arrangement960(index);
    return back.toLowerCase() + '/pppppppp/8/8/8/8/PPPPPPPP/' + back + ' w KQkq - 0 1';
  }

  // ---------- status ----------
  function boardOf(chessLike) {
    if (!chessLike) return null;
    if (Array.isArray(chessLike)) return chessLike;
    if (Array.isArray(chessLike.board)) return chessLike.board;
    return null;
  }
  function turnOf(chessLike, extra) {
    if (extra && extra.turn) return extra.turn;
    if (chessLike && chessLike.turn) return chessLike.turn;
    return 'w';
  }
  function kingIndex(board, color) {
    var k = color === 'w' ? 'K' : 'k';
    for (var i = 0; i < 64; i++) if (board[i] === k) return i;
    return -1;
  }
  function countPieces(board, color) {
    var n = 0;
    for (var i = 0; i < 64; i++) if (board[i] && colorOf(board[i]) === color) n++;
    return n;
  }
  function legalCount(chessLike, extra, variant) {
    if (extra && typeof extra.legalMoveCount === 'number') return extra.legalMoveCount;
    if (!chessLike || typeof chessLike.legalMoves !== 'function') return null;
    try {
      // Antichess has no king safety: pseudo-legal moves are the closer model.
      if (variant === 'antichess' && typeof chessLike.pseudoMoves === 'function') {
        return chessLike.pseudoMoves(chessLike.turn).length;
      }
      return chessLike.legalMoves().length;
    } catch (e) { return null; }
  }
  function checksOf(extra) {
    var c = { w: 0, b: 0 };
    if (!extra) return c;
    var src = extra.checks || extra.checksGiven || extra.checkCount || null;
    if (src) {
      c.w = src.w || src.white || 0;
      c.b = src.b || src.black || 0;
    }
    if (typeof extra.checksByWhite === 'number') c.w = extra.checksByWhite;
    if (typeof extra.checksByBlack === 'number') c.b = extra.checksByBlack;
    return c;
  }

  function result(variant, over, winner, reason, reasonAr, extraFields) {
    var r = {
      variant: variant,
      over: !!over,
      winner: winner || null, // 'w' | 'b' | 'draw' | null (still playing)
      result: winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : winner === 'draw' ? '1/2-1/2' : '*',
      reason: reason || 'playing',
      reasonAr: reasonAr || 'المباراة جارية'
    };
    if (extraFields) for (var k in extraFields) r[k] = extraFields[k];
    return r;
  }

  // variantStatus(variantId, chessLike, extra)
  //   chessLike: ChessLib Chess instance (preferred) or {board:[64], turn}
  //   extra (optional): { checks:{w,b}, legalMoveCount, lastMover,
  //                       blackHadChance (racing kings), turn }
  function variantStatus(variant, chessLike, extra) {
    extra = extra || {};
    var board = boardOf(chessLike);
    if (!board || board.length !== 64) {
      return result(variant, false, null, 'no-board', 'لا توجد رقعة صالحة للحكم على الحالة');
    }
    var turn = turnOf(chessLike, extra);
    var wk = kingIndex(board, 'w'), bk = kingIndex(board, 'b');
    var checks = checksOf(extra);
    var fields = { checks: checks };

    // --- variant-specific terminal conditions first ---
    if (variant === 'atomic') {
      if (wk < 0 && bk < 0) {
        var w = extra.lastMover === 'w' || extra.lastMover === 'b' ? extra.lastMover : 'draw';
        return result(variant, true, w, 'both-kings-exploded', 'انفجر الملكان معاً', fields);
      }
      if (bk < 0) return result(variant, true, 'w', 'king-exploded', 'انفجر ملك الأسود', fields);
      if (wk < 0) return result(variant, true, 'b', 'king-exploded', 'انفجر ملك الأبيض', fields);
    }

    if (variant === 'kingofthehill') {
      var centre = [27, 28, 35, 36]; // d5 e5 d4 e4
      if (centre.indexOf(wk) >= 0) return result(variant, true, 'w', 'king-on-hill', 'وصل ملك الأبيض إلى الوسط', fields);
      if (centre.indexOf(bk) >= 0) return result(variant, true, 'b', 'king-on-hill', 'وصل ملك الأسود إلى الوسط', fields);
    }

    if (variant === 'racingkings') {
      var wHome = wk >= 0 && rankOf(wk) === 0;
      var bHome = bk >= 0 && rankOf(bk) === 0;
      if (wHome && bHome) return result(variant, true, 'draw', 'both-reached', 'وصل الملكان إلى الصف الثامن', fields);
      if (bHome) return result(variant, true, 'b', 'king-reached', 'وصل ملك الأسود إلى الصف الثامن', fields);
      if (wHome) {
        // White reached first: Black gets exactly one reply move to draw.
        if (turn === 'b' && !extra.blackHadChance) {
          return result(variant, false, null, 'white-reached-black-chance',
            'وصل ملك الأبيض؛ للأسود نقلة أخيرة للتعادل بالوصول أيضاً', fields);
        }
        return result(variant, true, 'w', 'king-reached', 'وصل ملك الأبيض إلى الصف الثامن', fields);
      }
    }

    if (variant === 'threecheck') {
      if (checks.w >= 3) return result(variant, true, 'w', 'three-checks', 'أعطى الأبيض ثلاثة كشات', fields);
      if (checks.b >= 3) return result(variant, true, 'b', 'three-checks', 'أعطى الأسود ثلاثة كشات', fields);
    }

    if (variant === 'antichess') {
      var wp = countPieces(board, 'w'), bp = countPieces(board, 'b');
      if (wp === 0 && bp === 0) return result(variant, true, 'draw', 'no-pieces', 'خسر الطرفان كل قطعهما', fields);
      if (wp === 0) return result(variant, true, 'w', 'no-pieces', 'خسر الأبيض كل قطعه ففاز', fields);
      if (bp === 0) return result(variant, true, 'b', 'no-pieces', 'خسر الأسود كل قطعه ففاز', fields);
      var lcA = legalCount(chessLike, extra, variant);
      if (lcA === 0) {
        return result(variant, true, turn, 'no-moves',
          turn === 'w' ? 'الأبيض عاجز عن النقل فيفوز' : 'الأسود عاجز عن النقل فيفوز', fields);
      }
      return result(variant, false, null, 'playing', 'المباراة جارية', fields);
    }

    if (variant === 'horde') {
      if (countPieces(board, 'w') === 0) {
        return result(variant, true, 'b', 'horde-wiped-out', 'أُبيد حشد الأبيض بالكامل', fields);
      }
      if (bk < 0) return result(variant, true, 'w', 'king-gone', 'اختفى ملك الأسود', fields);
      // fall through to mate/stalemate below (white has no king to be mated;
      // ChessLib inCheck('w') is false without a king, so a white no-move
      // position reads as stalemate-draw — pass extra.legalMoveCount if the
      // app layer models horde stalemate differently).
    } else if (variant !== 'atomic') {
      if (wk < 0 && bk >= 0) return result(variant, true, 'b', 'king-gone', 'اختفى ملك الأبيض', fields);
      if (bk < 0 && wk >= 0) return result(variant, true, 'w', 'king-gone', 'اختفى ملك الأسود', fields);
    }

    // --- ordinary mate / stalemate / 50-move ---
    var lc = legalCount(chessLike, extra, variant);
    if (lc === 0) {
      var inCheck = false;
      if (chessLike && typeof chessLike.inCheck === 'function') {
        try { inCheck = chessLike.inCheck(turn); } catch (e) { inCheck = false; }
      }
      if (inCheck) {
        return result(variant, true, opp(turn), 'checkmate',
          turn === 'w' ? 'كش مات على الأبيض' : 'كش مات على الأسود', fields);
      }
      return result(variant, true, 'draw', 'stalemate', 'جمود (ستيلميت): تعادل', fields);
    }
    if (chessLike && typeof chessLike.halfmove === 'number' && chessLike.halfmove >= 100) {
      return result(variant, true, 'draw', 'draw50', 'تعادل بقاعدة الخمسين نقلة', fields);
    }
    var playing = chessLike && typeof chessLike.inCheck === 'function' && chessLike.inCheck(turn);
    return result(variant, false, null, playing ? 'check' : 'playing',
      playing ? 'كش' : 'المباراة جارية', fields);
  }

  // ---------- move side-effects (pure) ----------
  // applyVariantEffects(variant, boardArray, move)
  //   boardArray: position BEFORE the move (64 cells). Never mutated.
  //   move: {from,to} indices or square names, or UCI string 'e2e4'/'e7e8q',
  //         or crazyhouse drop {drop:'N', to:'e4', color:'w'} / 'N@e4'.
  //         Optional: promotion, ep (en-passant capture), castle ('K'|'Q'|'k'|'q'),
  //         capturedPromoted (crazyhouse: captured piece was promoted -> pawn),
  //         pocket / pockets: {w:[...], b:[...]} current crazyhouse pockets.
  //   Returns {board, captured:[pieces removed by capture/explosion],
  //            exploded:[square indices], pocket:{w,b}, pockets (alias),
  //            kingExploded:'w'|'b'|null, move:{from,to,...}}
  function normalizeMove(board, move) {
    var m = {};
    if (typeof move === 'string') {
      var drop = move.match(/^([PNBRQ])@([a-h][1-8])$/i);
      if (drop) { m.drop = drop[1]; m.to = parseSq(drop[2]); }
      else {
        m.from = parseSq(move.slice(0, 2));
        m.to = parseSq(move.slice(2, 4));
        if (move.length > 4) m.promotion = move[4];
      }
    } else if (move && typeof move === 'object') {
      m.from = move.from === undefined ? -1 : parseSq(move.from);
      m.to = parseSq(move.to);
      m.drop = move.drop || null;
      m.promotion = move.promotion || null;
      m.ep = !!move.ep;
      m.castle = move.castle || null;
      m.color = move.color || null;
      m.capturedPromoted = !!move.capturedPromoted;
      m.pocket = move.pocket || move.pockets || null;
    }
    if (m.from === undefined) m.from = -1;
    return m;
  }

  function clonePocket(pocket) {
    var p = { w: [], b: [] };
    if (pocket) {
      if (Array.isArray(pocket.w)) p.w = pocket.w.slice();
      if (Array.isArray(pocket.b)) p.b = pocket.b.slice();
    }
    return p;
  }

  function applyVariantEffects(variant, boardArray, move) {
    if (!Array.isArray(boardArray) || boardArray.length !== 64) {
      throw new Error('applyVariantEffects: boardArray يجب أن يكون مصفوفة من 64 مربعاً');
    }
    var board = boardArray.slice();
    var m = normalizeMove(board, move);
    var pocket = clonePocket(m.pocket);
    var captured = [], exploded = [];

    // --- crazyhouse drop ---
    if (m.drop) {
      var dColor = m.color || (m.drop === m.drop.toUpperCase() ? 'w' : 'b');
      var dPiece = dColor === 'w' ? m.drop.toUpperCase() : m.drop.toLowerCase();
      if (m.to < 0 || board[m.to]) throw new Error('إنزال غير صالح: المربع مشغول أو خارج الرقعة');
      board[m.to] = dPiece;
      var idx = pocket[dColor].indexOf(dPiece);
      if (idx < 0) idx = pocket[dColor].indexOf(dPiece.toUpperCase());
      if (idx < 0) idx = pocket[dColor].indexOf(dPiece.toLowerCase());
      if (idx >= 0) pocket[dColor].splice(idx, 1);
      return { board: board, captured: captured, exploded: exploded,
               pocket: pocket, pockets: pocket, kingExploded: null, move: m };
    }

    if (m.from < 0 || m.to < 0 || !board[m.from]) {
      throw new Error('نقلة غير صالحة: لا قطعة في مربع الانطلاق');
    }
    var piece = board[m.from];
    var color = colorOf(piece);
    var target = board[m.to];
    var epSquare = -1;
    if (m.ep && !target) {
      epSquare = rankOf(m.from) * 8 + fileOf(m.to);
      target = board[epSquare];
    }
    var isCapture = !!target;

    board[m.from] = null;
    if (epSquare >= 0) board[epSquare] = null;

    if (variant === 'atomic' && isCapture) {
      // Capturer, captured piece and every non-pawn neighbour of the
      // capture square are removed. Pawns next to the blast survive.
      captured.push(target);
      exploded.push(m.to);
      board[m.to] = null;
      var tf = fileOf(m.to), tr = rankOf(m.to);
      for (var df = -1; df <= 1; df++) for (var dr = -1; dr <= 1; dr++) {
        if (!df && !dr) continue;
        var nf = tf + df, nr = tr + dr;
        if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
        var ni = nr * 8 + nf, np = board[ni];
        if (np && np.toUpperCase() !== 'P') {
          captured.push(np);
          exploded.push(ni);
          board[ni] = null;
        }
      }
    } else {
      if (isCapture) captured.push(target);
      board[m.to] = m.promotion
        ? (color === 'w' ? String(m.promotion).toUpperCase() : String(m.promotion).toLowerCase())
        : piece;
      if (m.castle) {
        var rookMap = { K: [63, 61], Q: [56, 59], k: [7, 5], q: [0, 3] };
        var rf = rookMap[m.castle];
        if (rf) { board[rf[1]] = board[rf[0]]; board[rf[0]] = null; }
      }
      if (variant === 'crazyhouse' && isCapture) {
        var gained = m.capturedPromoted
          ? (color === 'w' ? 'P' : 'p')
          : (color === 'w' ? target.toUpperCase() : target.toLowerCase());
        pocket[color].push(gained);
      }
    }

    var kingExploded = null;
    if (variant === 'atomic' && isCapture) {
      if (kingIndex(board, 'w') < 0 && kingIndex(boardArray, 'w') >= 0) kingExploded = 'w';
      if (kingIndex(board, 'b') < 0 && kingIndex(boardArray, 'b') >= 0) kingExploded = 'b';
    }

    return { board: board, captured: captured, exploded: exploded,
             pocket: pocket, pockets: pocket, kingExploded: kingExploded, move: m };
  }

  // ---------- simple JS engine (minimax + alpha-beta) ----------
  var VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 };
  // Piece-square tables from White's side, rank 8 first (board index order).
  var PST = {
    P: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10,
        5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5,
        5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
    N: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40,
        -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30,
        -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30,
        -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
    B: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10,
        -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10,
        -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10,
        -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
    R: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5,
        -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5,
        -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
    Q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10,
        -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5,
        0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10,
        -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
    K: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
        -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
        -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10,
        20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20]
  };

  function evaluate(board) { // centipawns, positive = good for White
    var score = 0;
    for (var i = 0; i < 64; i++) {
      var p = board[i];
      if (!p) continue;
      var t = p.toUpperCase();
      if (colorOf(p) === 'w') score += VALUES[t] + PST[t][i];
      else score -= VALUES[t] + PST[t][(7 - rankOf(i)) * 8 + fileOf(i)];
    }
    return score;
  }

  function orderedMoves(chess) {
    var moves = chess.legalMoves();
    moves.sort(function (a, b) {
      var sa = a.captured ? 10 * VALUES[a.captured.toUpperCase()] - VALUES[a.piece.toUpperCase()] / 10 : 0;
      var sb = b.captured ? 10 * VALUES[b.captured.toUpperCase()] - VALUES[b.piece.toUpperCase()] / 10 : 0;
      if (a.promotion) sa += VALUES[a.promotion.toUpperCase()];
      if (b.promotion) sb += VALUES[b.promotion.toUpperCase()];
      return sb - sa;
    });
    return moves;
  }

  var MATE = 100000;
  function search(chess, depth, alpha, beta, ply) {
    if (depth === 0) {
      var e = evaluate(chess.board);
      return chess.turn === 'w' ? e : -e;
    }
    var moves = orderedMoves(chess);
    if (!moves.length) {
      return chess.inCheck(chess.turn) ? -MATE + ply : 0; // mate / stalemate
    }
    if (chess.halfmove >= 100) return 0;
    var best = -Infinity;
    for (var i = 0; i < moves.length; i++) {
      chess.makeMove(moves[i]);
      var score = -search(chess, depth - 1, -beta, -alpha, ply + 1);
      chess.undo();
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  // simpleEngineMove(chess, depth) -> UCI string of a legal move, or null.
  // chess: ChessLib Chess instance. depth clamped to 1..4 (JS speed).
  // The position is restored before returning.
  function simpleEngineMove(chess, depth) {
    if (!chess || typeof chess.legalMoves !== 'function') return null;
    depth = Math.max(1, Math.min(4, depth || 2));
    var moves = orderedMoves(chess);
    if (!moves.length) return null;
    var best = -Infinity, bestMove = moves[0], alpha = -Infinity;
    for (var i = 0; i < moves.length; i++) {
      chess.makeMove(moves[i]);
      var score = -search(chess, depth - 1, -Infinity, -alpha, 1);
      chess.undo();
      if (score > best) { best = score; bestMove = moves[i]; }
      if (score > alpha) alpha = score;
    }
    return sqName(bestMove.from) + sqName(bestMove.to) + (bestMove.promotion || '');
  }

  var api = {
    VARIANTS: VARIANTS,
    variantById: variantById,
    chess960Fen: chess960Fen,
    variantStatus: variantStatus,
    applyVariantEffects: applyVariantEffects,
    simpleEngineMove: simpleEngineMove,
    evaluate: evaluate
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Q2KVariants = api;
})(typeof window !== 'undefined' ? window : globalThis);
