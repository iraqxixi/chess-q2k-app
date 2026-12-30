// Chess rules engine written for Hadi's Chess Analyzer (original code).
// Board: array of 64, index 0 = a8 ... 63 = h1. Pieces: 'P','N','B','R','Q','K'
// uppercase = white, lowercase = black, null = empty.
(function (global) {
  'use strict';
  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  function fileOf(i) { return i % 8; }
  function rankOf(i) { return Math.floor(i / 8); } // 0 = rank8
  function sq(file, rank) { return rank * 8 + file; }
  function sqName(i) { return 'abcdefgh'[fileOf(i)] + (8 - rankOf(i)); }
  function parseSq(s) { return sq(s.charCodeAt(0) - 97, 8 - (s.charCodeAt(1) - 48)); }
  function colorOf(p) { return p === p.toUpperCase() ? 'w' : 'b'; }
  function opp(c) { return c === 'w' ? 'b' : 'w'; }

  function Chess(fen) { this.load(fen || START_FEN); }

  Chess.prototype.load = function (fen) {
    var parts = fen.trim().split(/\s+/);
    if (parts.length < 2) throw new Error('FEN غير صالح');
    var rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error('FEN غير صالح: عدد الصفوف');
    this.board = new Array(64).fill(null);
    for (var r = 0; r < 8; r++) {
      var f = 0;
      for (var k = 0; k < rows[r].length; k++) {
        var ch = rows[r][k];
        if (/\d/.test(ch)) f += parseInt(ch, 10);
        else if ('pnbrqkPNBRQK'.indexOf(ch) >= 0) { if (f > 7) throw new Error('FEN غير صالح'); this.board[sq(f, r)] = ch; f++; }
        else throw new Error('FEN غير صالح: رمز ' + ch);
      }
      if (f !== 8) throw new Error('FEN غير صالح: صف ناقص');
    }
    this.turn = parts[1] === 'b' ? 'b' : 'w';
    this.castling = parts[2] && parts[2] !== '-' ? parts[2] : '';
    this.ep = parts[3] && parts[3] !== '-' ? parseSq(parts[3]) : -1;
    this.halfmove = parseInt(parts[4] || '0', 10) || 0;
    this.fullmove = parseInt(parts[5] || '1', 10) || 1;
    this.history = [];
    return this;
  };

  Chess.prototype.fen = function () {
    var out = [];
    for (var r = 0; r < 8; r++) {
      var row = '', empty = 0;
      for (var f = 0; f < 8; f++) {
        var p = this.board[sq(f, r)];
        if (!p) empty++;
        else { if (empty) { row += empty; empty = 0; } row += p; }
      }
      if (empty) row += empty;
      out.push(row);
    }
    return out.join('/') + ' ' + this.turn + ' ' + (this.castling || '-') + ' ' +
      (this.ep >= 0 ? sqName(this.ep) : '-') + ' ' + this.halfmove + ' ' + this.fullmove;
  };

  Chess.prototype.kingSq = function (color) {
    var k = color === 'w' ? 'K' : 'k';
    for (var i = 0; i < 64; i++) if (this.board[i] === k) return i;
    return -1;
  };

  // Is square i attacked by color `by`?
  Chess.prototype.attacked = function (i, by) {
    var f = fileOf(i), r = rankOf(i), b = this.board, d, nf, nr, p;
    // pawns: a white pawn attacks upward (rank index decreases)
    var pr = by === 'w' ? r + 1 : r - 1;
    var pawn = by === 'w' ? 'P' : 'p';
    [-1, 1].forEach(function (df) {
      nf = f + df;
      if (nf >= 0 && nf < 8 && pr >= 0 && pr < 8 && b[sq(nf, pr)] === pawn) p = true;
    });
    if (p) return true;
    var knight = by === 'w' ? 'N' : 'n', king = by === 'w' ? 'K' : 'k';
    var kd = [[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]];
    for (d = 0; d < 8; d++) {
      nf = f + kd[d][0]; nr = r + kd[d][1];
      if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8 && b[sq(nf, nr)] === knight) return true;
    }
    for (var df = -1; df <= 1; df++) for (var dr = -1; dr <= 1; dr++) {
      if (!df && !dr) continue;
      nf = f + df; nr = r + dr;
      if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8 && b[sq(nf, nr)] === king) return true;
    }
    var dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
    for (d = 0; d < 8; d++) {
      nf = f; nr = r;
      while (true) {
        nf += dirs[d][0]; nr += dirs[d][1];
        if (nf < 0 || nf > 7 || nr < 0 || nr > 7) break;
        var pc = b[sq(nf, nr)];
        if (!pc) continue;
        if (colorOf(pc) === by) {
          var t = pc.toUpperCase();
          var diag = d >= 4;
          if (t === 'Q' || (diag && t === 'B') || (!diag && t === 'R')) return true;
        }
        break;
      }
    }
    return false;
  };

  Chess.prototype.inCheck = function (color) {
    var k = this.kingSq(color || this.turn);
    return k >= 0 && this.attacked(k, opp(color || this.turn));
  };

  // Pseudo-legal moves for side to move (or given color).
  Chess.prototype.pseudoMoves = function (color) {
    color = color || this.turn;
    var moves = [], b = this.board;
    function add(from, to, extra) {
      var m = { from: from, to: to, piece: b[from], captured: b[to] || null };
      if (extra) for (var key in extra) m[key] = extra[key];
      moves.push(m);
    }
    for (var i = 0; i < 64; i++) {
      var p = b[i];
      if (!p || colorOf(p) !== color) continue;
      var f = fileOf(i), r = rankOf(i), t = p.toUpperCase();
      if (t === 'P') {
        var dir = color === 'w' ? -1 : 1;
        var startRank = color === 'w' ? 6 : 1;
        var promoRank = color === 'w' ? 0 : 7;
        var one = sq(f, r + dir);
        if (r + dir >= 0 && r + dir < 8 && !b[one]) {
          if (r + dir === promoRank) ['q','r','b','n'].forEach(function (pr) { add(i, one, { promotion: pr }); });
          else {
            add(i, one);
            var two = sq(f, r + 2 * dir);
            if (r === startRank && !b[two]) add(i, two, { double: true });
          }
        }
        [-1, 1].forEach(function (df) {
          var nf = f + df, nr = r + dir;
          if (nf < 0 || nf > 7 || nr < 0 || nr > 7) return;
          var to = sq(nf, nr);
          if (b[to] && colorOf(b[to]) !== color) {
            if (nr === promoRank) ['q','r','b','n'].forEach(function (pr) { add(i, to, { promotion: pr }); });
            else add(i, to);
          } else if (to === this.ep) {
            add(i, to, { ep: true, captured: color === 'w' ? 'p' : 'P' });
          }
        }, this);
      } else if (t === 'N' || t === 'K') {
        var ds = t === 'N' ? [[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]]
                           : [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
        for (var d = 0; d < ds.length; d++) {
          var nf2 = f + ds[d][0], nr2 = r + ds[d][1];
          if (nf2 < 0 || nf2 > 7 || nr2 < 0 || nr2 > 7) continue;
          var to2 = sq(nf2, nr2);
          if (!b[to2] || colorOf(b[to2]) !== color) add(i, to2);
        }
        if (t === 'K') this.castlingMoves(i, color, add);
      } else {
        var sdirs = t === 'B' ? [[1,1],[1,-1],[-1,1],[-1,-1]]
                  : t === 'R' ? [[1,0],[-1,0],[0,1],[0,-1]]
                  : [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
        for (var s = 0; s < sdirs.length; s++) {
          var nf3 = f, nr3 = r;
          while (true) {
            nf3 += sdirs[s][0]; nr3 += sdirs[s][1];
            if (nf3 < 0 || nf3 > 7 || nr3 < 0 || nr3 > 7) break;
            var to3 = sq(nf3, nr3);
            if (!b[to3]) add(i, to3);
            else { if (colorOf(b[to3]) !== color) add(i, to3); break; }
          }
        }
      }
    }
    return moves;
  };

  Chess.prototype.castlingMoves = function (kingSq, color, add) {
    var home = color === 'w' ? 60 : 4; // e1 / e8
    if (kingSq !== home || this.inCheck(color)) return;
    var enemy = opp(color), b = this.board;
    var sides = color === 'w'
      ? [{ flag: 'K', rook: 63, empty: [61, 62], safe: [61, 62], to: 62 },
         { flag: 'Q', rook: 56, empty: [57, 58, 59], safe: [58, 59], to: 58 }]
      : [{ flag: 'k', rook: 7, empty: [5, 6], safe: [5, 6], to: 6 },
         { flag: 'q', rook: 0, empty: [1, 2, 3], safe: [2, 3], to: 2 }];
    for (var s = 0; s < 2; s++) {
      var side = sides[s];
      if (this.castling.indexOf(side.flag) < 0) continue;
      if (!b[side.rook] || b[side.rook].toUpperCase() !== 'R' || colorOf(b[side.rook]) !== color) continue;
      var ok = true;
      side.empty.forEach(function (x) { if (b[x]) ok = false; });
      side.safe.forEach(function (x) { if (this.attacked(x, enemy)) ok = false; }, this);
      if (ok) add(kingSq, side.to, { castle: side.flag });
    }
  };

  Chess.prototype.applyRaw = function (m) {
    var b = this.board, color = colorOf(m.piece);
    b[m.from] = null;
    if (m.ep) b[sq(fileOf(m.to), rankOf(m.from))] = null;
    b[m.to] = m.promotion ? (color === 'w' ? m.promotion.toUpperCase() : m.promotion) : m.piece;
    if (m.castle) {
      var map = { K: [63, 61], Q: [56, 59], k: [7, 5], q: [0, 3] };
      var rf = map[m.castle];
      b[rf[1]] = b[rf[0]]; b[rf[0]] = null;
    }
  };

  Chess.prototype.legalMoves = function (color) {
    color = color || this.turn;
    var self = this;
    return this.pseudoMoves(color).filter(function (m) {
      var saved = self.board.slice();
      self.applyRaw(m);
      var ok = !self.inCheck(color);
      self.board = saved;
      return ok;
    });
  };

  Chess.prototype.movesFrom = function (from) {
    return this.legalMoves().filter(function (m) { return m.from === from; });
  };

  Chess.prototype.makeMove = function (m) {
    var legal = this.legalMoves();
    var found = null;
    for (var i = 0; i < legal.length; i++) {
      if (legal[i].from === m.from && legal[i].to === m.to &&
          (legal[i].promotion || null) === (m.promotion || null)) { found = legal[i]; break; }
    }
    if (!found) return null;
    found.san = this.san(found, legal);
    found.prevFen = this.fen();
    var color = this.turn;
    this.applyRaw(found);
    // update castling rights
    var rights = this.castling;
    function drop(ch) { rights = rights.replace(ch, ''); }
    if (found.piece === 'K') { drop('K'); drop('Q'); }
    if (found.piece === 'k') { drop('k'); drop('q'); }
    [[63,'K'],[56,'Q'],[7,'k'],[0,'q']].forEach(function (pair) {
      if (found.from === pair[0] || found.to === pair[0]) drop(pair[1]);
    });
    this.castling = rights;
    this.ep = found.double ? sq(fileOf(found.from), (rankOf(found.from) + rankOf(found.to)) / 2) : -1;
    this.halfmove = (found.piece.toUpperCase() === 'P' || found.captured) ? 0 : this.halfmove + 1;
    if (color === 'b') this.fullmove++;
    this.turn = opp(color);
    // SAN suffix
    var replies = this.legalMoves();
    if (this.inCheck(this.turn)) found.san += replies.length ? '+' : '#';
    this.history.push(found);
    return found;
  };

  Chess.prototype.san = function (m, legal) {
    if (m.castle) return (m.castle === 'K' || m.castle === 'k') ? 'O-O' : 'O-O-O';
    var t = m.piece.toUpperCase(), s = '';
    if (t === 'P') {
      if (m.captured) s += 'abcdefgh'[fileOf(m.from)] + 'x';
      s += sqName(m.to);
      if (m.promotion) s += '=' + m.promotion.toUpperCase();
    } else {
      s += t;
      var others = legal.filter(function (x) {
        return x.to === m.to && x.from !== m.from && x.piece === m.piece;
      });
      if (others.length) {
        var sameFile = others.some(function (x) { return fileOf(x.from) === fileOf(m.from); });
        var sameRank = others.some(function (x) { return rankOf(x.from) === rankOf(m.from); });
        if (!sameFile) s += 'abcdefgh'[fileOf(m.from)];
        else if (!sameRank) s += (8 - rankOf(m.from));
        else s += sqName(m.from);
      }
      if (m.captured) s += 'x';
      s += sqName(m.to);
    }
    return s;
  };

  Chess.prototype.undo = function () {
    var last = this.history.pop();
    if (!last) return null;
    var keep = this.history;
    this.load(last.prevFen);
    this.history = keep;
    return last;
  };

  Chess.prototype.status = function () {
    var legal = this.legalMoves();
    var check = this.inCheck(this.turn);
    if (!legal.length) return check ? 'checkmate' : 'stalemate';
    if (this.halfmove >= 100) return 'draw50';
    return check ? 'check' : 'playing';
  };

  Chess.prototype.uciToMove = function (uci) {
    if (!uci || uci.length < 4) return null;
    return { from: parseSq(uci.slice(0, 2)), to: parseSq(uci.slice(2, 4)),
             promotion: uci.length > 4 ? uci[4] : null };
  };
  Chess.prototype.moveToUci = function (m) {
    return sqName(m.from) + sqName(m.to) + (m.promotion || '');
  };

  // SAN for a UCI move in current position without playing it (for engine lines).
  Chess.prototype.sanOfUci = function (uci) {
    var clone = new Chess(this.fen());
    var mv = clone.makeMove(clone.uciToMove(uci));
    return mv ? mv.san : uci;
  };
  Chess.prototype.lineToSan = function (ucis) {
    var clone = new Chess(this.fen()), out = [];
    for (var i = 0; i < ucis.length; i++) {
      var mv = clone.makeMove(clone.uciToMove(ucis[i]));
      if (!mv) break;
      out.push(mv.san);
    }
    return out;
  };

  function perft(chess, depth) {
    if (depth === 0) return 1;
    var moves = chess.legalMoves(), nodes = 0;
    for (var i = 0; i < moves.length; i++) {
      var fen = chess.fen(), hist = chess.history;
      chess.makeMove(moves[i]);
      nodes += perft(chess, depth - 1);
      chess.load(fen); chess.history = hist;
    }
    return nodes;
  }

  var api = { Chess: Chess, START_FEN: START_FEN, sqName: sqName, parseSq: parseSq,
              fileOf: fileOf, rankOf: rankOf, colorOf: colorOf, perft: perft };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ChessLib = api;
})(typeof window !== 'undefined' ? window : globalThis);
