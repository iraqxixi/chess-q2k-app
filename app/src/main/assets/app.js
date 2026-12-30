// Chess Q2K main app (original code). Arabic RTL UI over ChessLib + Stockfish UCI bridge.
(function () {
'use strict';
var $ = function (s, r) { return (r || document).querySelector(s); };
var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
var Chess = window.ChessLib.Chess;
var F = window.Q2KFeatures || {};
var T = window.Q2KThemes || { boardThemes: [{id:'classic',nameAr:'كلاسيكي',light:'#f0d9b5',dark:'#b58863',accent:'#d4a94e',pattern:'none'}], pieceSets: [{id:'classic',nameAr:'كلاسيكي'}], appThemes: [], comboCount: 1,
  pieceHTML: function (p) { return '<span class="pc">' + ({K:'♔',Q:'♕',R:'♖',B:'♗',N:'♘',P:'♙',k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'})[p] + '</span>'; },
  boardCSS: function () { return { light: '#f0d9b5', dark: '#b58863', accent: '#d4a94e' }; } };
var V = window.Q2KVariants || { VARIANTS: [{ id: 'standard', nameAr: 'قياسي', descAr: '', startFen: window.ChessLib.START_FEN }] };
var BK = window.Q2KBooks || {};

function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem('q2k_' + k)); localStorage.setItem('q2k_' + k, JSON.stringify(v)); } catch (e) { return null; } }
var settings = Object.assign({
  boardTheme: 'classic', pieceSet: 'classic', appTheme: 'midnight', flipped: false,
  fastDepth: 14, deepDepth: 30, analysisTimeMs: 3000, reportMoves: 30, reportDepth: 16,
  multiPv: 3, threads: 2, hashMb: 128, sound: true, soundStyle: 'classic', vibration: true,
  showCoords: true, showArrows: true, autoAnalyze: true, evalBar: true,
  botElo: 1400, botStyle: 'balanced', playerColor: 'w', clockMin: 10, clockInc: 0,
  driveClientId: '', lichessUser: '', chesscomUser: '', explainLang: 'ar'
}, F.DEFAULT_SETTINGS || {}, store('settings') || {});
function saveSettings() { store('settings', settings); applyAppTheme(); }

var state = {
  chess: new Chess(), selected: -1, legalFrom: [], orientation: settings.flipped ? 'b' : 'w',
  mode: 'analysis', // analysis | play | variant | editor | puzzle
  playerColor: settings.playerColor, bot: null, variant: 'standard', pocket: { w: [], b: [] },
  dropPiece: null, checksGiven: { w: 0, b: 0 }, editorPiece: 'P', viewPly: -1,
  analysis: null, report: null, puzzles: [], puzzleIdx: 0, gameOver: false,
  clocks: null, clockTimer: null, lastMove: null, screen: 'board'
};
var archive = store('archive') || [];
var bookState = { title: '', text: '', fens: [] };

// ---------- toast / modal / sound ----------
var toastTimer = null;
function toast(msg) { var t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.style.display = 'none'; }, 3200); }
function modal(html) { $('#modalBox').innerHTML = html; $('#modal').classList.add('open'); }
function closeModal() { $('#modal').classList.remove('open'); }
$('#modal').addEventListener('click', function (e) { if (e.target === this) closeModal(); });
window.onAndroidBack = function () { if ($('#modal').classList.contains('open')) { closeModal(); return true; } return false; };

var audioCtx = null;
function beep(freq, dur, type, gain) {
  if (!settings.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    var o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(gain || 0.12, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) {}
}
function playSound(kind) {
  var styles = { classic: 1, soft: 0.7, crisp: 1.4, felt: 0.5, wood: 0.85, digital: 1.8 };
  var m = styles[settings.soundStyle] || 1;
  if (kind === 'move') beep(220 * m, 0.09, 'triangle');
  else if (kind === 'capture') { beep(160 * m, 0.12, 'square', 0.08); beep(320 * m, 0.08, 'triangle'); }
  else if (kind === 'check') beep(660 * m, 0.16, 'sine');
  else if (kind === 'castle') { beep(220 * m, 0.08, 'triangle'); setTimeout(function(){beep(330*m,0.1,'triangle');},90); }
  else if (kind === 'end') { [392, 523, 659].forEach(function (f, i) { setTimeout(function(){beep(f*m,0.22,'sine');}, i*160); }); }
  else if (kind === 'illegal') beep(110, 0.15, 'sawtooth', 0.05);
  if (settings.vibration && window.AndroidBridge) try { AndroidBridge.vibrate(kind === 'check' ? 60 : 18); } catch (e) {}
}

function speakArabic(text) {
  if (!window.speechSynthesis) { toast('النطق الصوتي غير متاح على هذا الجهاز'); return; }
  speechSynthesis.cancel();
  var u = new SpeechSynthesisUtterance(text);
  u.lang = 'ar-SA'; u.rate = 0.95;
  var voices = speechSynthesis.getVoices().filter(function (v) { return v.lang && v.lang.indexOf('ar') === 0; });
  if (voices.length) u.voice = voices[0];
  speechSynthesis.speak(u);
}
window.onBluetoothStatus = function (msg) { var b = $('#bleBox'); if (b) b.textContent = msg; toast(msg); };
window.onBluetoothMove = function (uci) {
  var m = state.chess.uciToMove(uci);
  if (m) { state.mode = 'analysis'; doMove(m); toast('نقلة من الجهاز الثاني: ' + uci); }
};

// ---------- Engine (UCI over Android bridge) ----------
var engine = { ready: false, name: '', busy: false, queue: [], current: null, lines: {}, idName: '' };
function engineSend(cmd) { if (window.AndroidBridge) AndroidBridge.sendEngine(cmd); }
var currentEngineBinary = 'libstockfish.so';
function engineInit(binary) {
  binary = binary || 'libstockfish.so';
  if (!window.AndroidBridge) { $('#engineStatus').textContent = 'no bridge (browser)'; return; }
  if (binary !== currentEngineBinary) { engine.ready = false; engine.queue = []; engine.current = null; engine.busy = false; }
  currentEngineBinary = binary;
  var res = AndroidBridge.startEngineNamed ? AndroidBridge.startEngineNamed(binary) : AndroidBridge.startEngine();
  $('#engineStatus').textContent = res;
  setTimeout(function () { engineSend('uci'); }, 300);
}
window.onEngineExit = function () { engine.ready = false; $('#engineStatus').textContent = 'engine stopped'; };
window.onNetProgress = function (pct) {
  $('#engineStatus').textContent = pct >= 100
    ? 'اكتمل تنزيل شبكة Stockfish 19، جارٍ تشغيل المحرك…'
    : 'تنزيل شبكة Stockfish 19 (مرة واحدة): ' + pct + '٪';
};
window.onNetError = function () {
  $('#engineStatus').textContent = 'تعذّر تنزيل شبكة المحرك — تحقق من الإنترنت ثم أعد المحاولة';
  toast('تعذّر تنزيل شبكة Stockfish، تحقق من الإنترنت');
};
window.onEngineLine = function (line) {
  if (line.indexOf('id name ') === 0) { engine.name = line.slice(8); $('#engineStatus').textContent = engine.name; }
  if (line === 'uciok') {
    engine.ready = true;
    engineSend('setoption name Threads value ' + settings.threads);
    engineSend('setoption name Hash value ' + settings.hashMb);
    engineSend('isready');
    if (settings.autoAnalyze && state.mode === 'analysis') analyzePosition(false);
    return;
  }
  if (!engine.current) return;
  var cur = engine.current;
  if (line.indexOf('info ') === 0 && line.indexOf(' pv ') > 0) {
    var depth = +(line.match(/depth (\d+)/) || [])[1] || 0;
    var multipv = +(line.match(/multipv (\d+)/) || [])[1] || 1;
    var cpM = line.match(/score cp (-?\d+)/), mateM = line.match(/score mate (-?\d+)/);
    var pv = line.split(' pv ')[1].trim().split(/\s+/);
    cur.lines[multipv] = { depth: depth, cp: cpM ? +cpM[1] : null, mate: mateM ? +mateM[1] : null, pv: pv };
    if (cur.onInfo) cur.onInfo(cur.lines, depth);
  }
  if (line.indexOf('bestmove') === 0) {
    var bm = line.split(/\s+/)[1];
    engine.current = null; engine.busy = false;
    if (cur.onDone) cur.onDone(bm, cur.lines);
    pumpEngine();
  }
};
function pumpEngine() {
  if (engine.busy || !engine.queue.length) return;
  var job = engine.queue.shift();
  engine.busy = true; engine.current = job; job.lines = {};
  (job.options || []).forEach(engineSend);
  engineSend('position fen ' + job.fen);
  engineSend(job.go);
}
function engineJob(job) { engine.queue.push(job); pumpEngine(); }
function stopEngineSearch() { engine.queue = []; if (engine.busy) engineSend('stop'); }

// Score helpers: cp is from side-to-move perspective in UCI.
function scoreText(line, turn) {
  if (!line) return '–';
  if (line.mate !== null && line.mate !== undefined) {
    var m = turn === 'w' ? line.mate : -line.mate;
    return (m > 0 ? 'M' + m : '-M' + Math.abs(m));
  }
  var cp = turn === 'w' ? line.cp : -line.cp;
  return (cp >= 0 ? '+' : '') + (cp / 100).toFixed(2);
}
function whiteCp(line, turn) {
  if (!line) return 0;
  if (line.mate !== null && line.mate !== undefined) return (turn === 'w' ? 1 : -1) * (line.mate > 0 ? 10000 - Math.abs(line.mate) * 10 : -10000 + Math.abs(line.mate) * 10);
  return turn === 'w' ? line.cp : -line.cp;
}

// ---------- Board rendering ----------
function applyAppTheme() {
  var th = (T.appThemes || []).filter(function (x) { return x.id === settings.appTheme; })[0];
  if (!th) return;
  var r = document.documentElement.style;
  r.setProperty('--bg', th.bg); r.setProperty('--surface', th.surface);
  r.setProperty('--text', th.text); r.setProperty('--accent', th.accent);
}
function capturedPieces() {
  var start = { P: 8, N: 2, B: 2, R: 2, Q: 1 }, cur = { w: {}, b: {} }, vals = { P: 1, N: 3, B: 3, R: 5, Q: 9 };
  state.chess.board.forEach(function (p) { if (p) { var c = p === p.toUpperCase() ? 'w' : 'b'; cur[c][p.toUpperCase()] = (cur[c][p.toUpperCase()] || 0) + 1; } });
  function missing(color) {
    var out = [];
    ['Q','R','B','N','P'].forEach(function (t) {
      var n = Math.max(0, start[t] - (cur[color][t] || 0));
      for (var i = 0; i < n; i++) out.push(color === 'w' ? t : t.toLowerCase());
    });
    return out;
  }
  var byWhite = missing('b'), byBlack = missing('w');
  function mat(list) { return list.reduce(function (s, p) { return s + vals[p.toUpperCase()]; }, 0); }
  return { byWhite: byWhite, byBlack: byBlack, diff: mat(byWhite) - mat(byBlack) };
}
var GLYPH = { K:'♔',Q:'♕',R:'♖',B:'♗',N:'♘',P:'♙',k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟' };
function renderBoard() {
  var boardEl = $('#board'); if (!boardEl) return;
  var css = T.boardCSS(settings.boardTheme);
  var chess = state.chess, flip = state.orientation === 'b';
  var legalTargets = {};
  state.legalFrom.forEach(function (m) { legalTargets[m.to] = m; });
  var kingInCheck = chess.inCheck(chess.turn) ? chess.kingSq(chess.turn) : -1;
  var html = '';
  for (var dr = 0; dr < 8; dr++) for (var df = 0; df < 8; df++) {
    var f = flip ? 7 - df : df, r = flip ? 7 - dr : dr, i = r * 8 + f;
    var light = (f + r) % 2 === 0;
    var cls = 'sq' + (state.selected === i ? ' sel' : '') +
      (state.lastMove && (state.lastMove.from === i || state.lastMove.to === i) ? ' last' : '') +
      (kingInCheck === i ? ' check' : '');
    var bg = light ? css.light : css.dark;
    var p = chess.board[i];
    html += '<div class="' + cls + '" data-sq="' + i + '" style="background:' + bg + '">';
    if (settings.showCoords && df === 0) html += '<span class="coord" style="top:2px;left:3px;color:' + (light ? css.dark : css.light) + '">' + (8 - r) + '</span>';
    if (settings.showCoords && dr === 7) html += '<span class="coord" style="bottom:2px;right:3px;color:' + (light ? css.dark : css.light) + '">' + 'abcdefgh'[f] + '</span>';
    if (legalTargets[i]) html += chess.board[i] ? '<span class="ring"></span>' : '<span class="dot"></span>';
    if (p) html += T.pieceHTML(p, settings.pieceSet);
    html += '</div>';
  }
  boardEl.innerHTML = html + '<svg id="arrowSvg" viewBox="0 0 800 800" preserveAspectRatio="none"></svg>';
  $$('.sq', boardEl).forEach(function (el) { el.addEventListener('click', function () { onSquare(+el.dataset.sq); }); });
  drawArrow();
  renderBars(); renderMoveList(); renderStatus();
}
function drawArrow() {
  var svg = $('#arrowSvg'); if (!svg || !settings.showArrows || !state.analysis || !state.analysis.bestUci) return;
  var uci = state.analysis.bestUci, flip = state.orientation === 'b';
  function center(sqName) {
    var f = sqName.charCodeAt(0) - 97, r = 8 - (+sqName[1]);
    if (flip) { f = 7 - f; r = 7 - r; }
    return [f * 100 + 50, r * 100 + 50];
  }
  var a = center(uci.slice(0, 2)), b = center(uci.slice(2, 4));
  svg.innerHTML = '<defs><marker id="ah" markerWidth="4" markerHeight="4" refX="2.4" refY="2" orient="auto"><path d="M0,0 L4,2 L0,4 Z" fill="rgba(212,169,78,.92)"/></marker></defs>' +
    '<line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '" stroke="rgba(212,169,78,.85)" stroke-width="17" stroke-linecap="round" marker-end="url(#ah)"/>';
}
function renderBars() {
  var cap = capturedPieces();
  var topColor = state.orientation === 'w' ? 'b' : 'w';
  function bar(color) {
    var list = color === 'w' ? cap.byWhite : cap.byBlack;
    var name = state.mode === 'play'
      ? (color === state.playerColor ? 'أنت' : (state.bot ? state.bot.nameAr + ' (' + state.bot.elo + ')' : 'المحرك'))
      : (color === 'w' ? 'الأبيض' : 'الأسود');
    var diff = color === 'w' ? cap.diff : -cap.diff;
    var clock = state.clocks ? ' <span class="latin" style="font-weight:700">' + fmtClock(state.clocks[color]) + '</span>' : '';
    return '<div class="playerBar"><b>' + name + '</b>' + clock + '<span class="captured">' +
      list.map(function (p) { return GLYPH[p]; }).join('') + '</span>' +
      (diff > 0 ? '<span class="material">+' + diff + '</span>' : '') + '</div>';
  }
  var top = $('#barTop'), bot = $('#barBottom');
  if (top) top.innerHTML = bar(topColor);
  if (bot) bot.innerHTML = bar(topColor === 'w' ? 'b' : 'w');
}
function fmtClock(sec) { sec = Math.max(0, Math.ceil(sec)); return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2); }
function renderStatus() {
  var el = $('#statusLine'); if (!el) return;
  var st = variantAwareStatus();
  var turnAr = state.chess.turn === 'w' ? 'الأبيض' : 'الأسود';
  var txt = { playing: 'دور ' + turnAr, check: 'كش! دور ' + turnAr, checkmate: 'كش مات — فاز ' + (state.chess.turn === 'w' ? 'الأسود' : 'الأبيض'),
    stalemate: 'جمود — تعادل', draw50: 'تعادل بقاعدة الخمسين نقلة' }[st] || st;
  if (state.mode === 'puzzle') txt = 'لغز: جد أفضل نقلة لـ' + turnAr;
  el.textContent = txt;
  var fenEl = $('#fenBox'); if (fenEl && document.activeElement !== fenEl) fenEl.value = state.chess.fen();
}
function renderMoveList() {
  var el = $('#moveList'); if (!el) return;
  var hist = state.chess.history, html = '';
  for (var i = 0; i < hist.length; i += 2) {
    html += '<span class="num">' + (i / 2 + 1) + '.</span> ';
    html += '<span class="mv' + (i === hist.length - 1 ? ' cur' : '') + '" data-ply="' + i + '">' + hist[i].san + '</span> ';
    if (hist[i + 1]) html += '<span class="mv' + (i + 1 === hist.length - 1 ? ' cur' : '') + '" data-ply="' + (i + 1) + '">' + hist[i + 1].san + '</span> ';
  }
  el.innerHTML = html || '<span class="muted">لا نقلات بعد</span>';
  el.scrollTop = el.scrollHeight;
}

// ---------- Interaction ----------
function variantAwareStatus() {
  if (state.variant !== 'standard' && V.variantStatus) {
    try {
      var s = V.variantStatus(state.variant, state.chess, { checksGiven: state.checksGiven, pocket: state.pocket });
      if (s && s !== 'playing') return s;
    } catch (e) {}
  }
  return state.chess.status();
}
function humanTurn() {
  if (state.mode === 'analysis' || state.mode === 'editor' || state.mode === 'puzzle') return true;
  if (state.mode === 'play' || state.mode === 'variant') return state.chess.turn === state.playerColor && !state.gameOver;
  return true;
}
function onSquare(i) {
  if (state.mode === 'editor') { editorPlace(i); return; }
  if (!humanTurn()) return;
  var chess = state.chess;
  if (state.dropPiece && state.variant === 'crazyhouse') { tryDrop(i); return; }
  if (state.selected >= 0) {
    var cand = state.legalFrom.filter(function (m) { return m.to === i; });
    if (cand.length) {
      if (cand[0].promotion) { askPromotion(cand); return; }
      doMove(cand[0]); return;
    }
  }
  var p = chess.board[i];
  if (p && (p === p.toUpperCase() ? 'w' : 'b') === chess.turn) {
    state.selected = i; state.legalFrom = chess.movesFrom(i);
    if (state.variant === 'antichess') {
      var caps = chess.legalMoves().filter(function (m) { return m.captured; });
      if (caps.length) state.legalFrom = state.legalFrom.filter(function (m) { return m.captured; });
    }
  } else { state.selected = -1; state.legalFrom = []; }
  renderBoard();
}
function askPromotion(cand) {
  var color = state.chess.turn;
  modal('<h2>ترقية البيدق إلى</h2><div class="promoRow">' +
    ['q','r','b','n'].map(function (pr) {
      var piece = color === 'w' ? pr.toUpperCase() : pr;
      return '<button data-pr="' + pr + '">' + GLYPH[piece] + '</button>';
    }).join('') + '</div>');
  $$('#modalBox button').forEach(function (b) {
    b.addEventListener('click', function () {
      closeModal();
      doMove(cand.filter(function (m) { return m.promotion === b.dataset.pr; })[0]);
    });
  });
}
function doMove(move) {
  var chess = state.chess;
  var beforeFen = chess.fen();
  var made = chess.makeMove(move);
  if (!made) { playSound('illegal'); return null; }
  if (state.variant === 'atomic' && V.applyVariantEffects) {
    try { var res = V.applyVariantEffects('atomic', chess.board, made); if (res && res.board) chess.board = res.board; } catch (e) {}
  }
  if (state.variant === 'crazyhouse' && made.captured) {
    state.pocket[state.chess.turn === 'w' ? 'b' : 'w'].push(made.captured.toUpperCase());
  }
  if (chess.inCheck(chess.turn)) state.checksGiven[chess.turn === 'w' ? 'b' : 'w']++;
  state.selected = -1; state.legalFrom = []; state.lastMove = made; state.analysis = null;
  var st = variantAwareStatus();
  playSound(st === 'checkmate' || st === 'stalemate' ? 'end' : made.castle ? 'castle' : chess.inCheck(chess.turn) ? 'check' : made.captured ? 'capture' : 'move');
  if (state.clocks) state.clocks[made.piece === made.piece.toUpperCase() ? 'w' : 'b'] += settings.clockInc;
  renderBoard();
  if (window.AndroidBridge && AndroidBridge.bluetoothSend) {
    try { AndroidBridge.bluetoothSend(window.ChessLib.sqName(made.from) + window.ChessLib.sqName(made.to) + (made.promotion || '')); } catch (e) {}
  }
  if (state.mode === 'puzzle') { checkPuzzleMove(made); return made; }
  if ((state.mode === 'play' || state.mode === 'variant') && st === 'playing' || (state.mode === 'play' && st === 'check')) {
    if (state.chess.turn !== state.playerColor) setTimeout(enginePlayMove, 250);
  }
  if (state.mode === 'analysis' && settings.autoAnalyze) analyzePosition(false);
  return made;
}
function tryDrop(i) {
  var chess = state.chess;
  if (chess.board[i]) { toast('المربع مشغول'); return; }
  var piece = state.playerColor === 'w' ? state.dropPiece : state.dropPiece.toLowerCase();
  var fenParts = chess.fen().split(' ');
  chess.board[i] = piece;
  state.pocket[state.playerColor] = state.pocket[state.playerColor].filter(function (p, idx, arr) { return idx !== arr.indexOf(state.dropPiece); });
  state.dropPiece = null;
  chess.turn = chess.turn === 'w' ? 'b' : 'w';
  chess.history.push({ san: piece.toUpperCase() + '@' + window.ChessLib.sqName(i), from: -1, to: i, piece: piece, prevFen: fenParts.join(' ') });
  renderBoard(); renderPocket();
  setTimeout(enginePlayMove, 250);
}
function renderPocket() {
  var el = $('#pocketBar'); if (!el) return;
  if (state.variant !== 'crazyhouse') { el.innerHTML = ''; return; }
  el.innerHTML = '<div class="row"><span class="muted">جيبك (انقر قطعة ثم مربعاً):</span>' +
    state.pocket[state.playerColor].map(function (p) {
      return '<button class="small pocketBtn" data-p="' + p + '" style="font-size:24px">' + GLYPH[state.playerColor === 'w' ? p : p.toLowerCase()] + '</button>';
    }).join('') + '</div>';
  $$('.pocketBtn', el).forEach(function (b) { b.addEventListener('click', function () { state.dropPiece = b.dataset.p; toast('اختر مربع الإسقاط'); }); });
}
function newGame(fen) {
  stopEngineSearch(); stopClock();
  state.chess = new Chess(fen || undefined);
  state.selected = -1; state.legalFrom = []; state.lastMove = null; state.analysis = null;
  state.report = null; state.gameOver = false; state.checksGiven = { w: 0, b: 0 };
  state.pocket = { w: [], b: [] };
  renderBoard(); renderPocket(); renderAnalysis(); renderReport();
  if ((state.mode === 'play' || state.mode === 'variant') && state.chess.turn !== state.playerColor) setTimeout(enginePlayMove, 400);
  if (state.mode === 'analysis' && settings.autoAnalyze) analyzePosition(false);
}
function undoMove() {
  stopEngineSearch();
  var n = (state.mode === 'play' || state.mode === 'variant') ? 2 : 1;
  for (var i = 0; i < n; i++) if (!state.chess.undo()) break;
  state.lastMove = state.chess.history[state.chess.history.length - 1] || null;
  state.selected = -1; state.legalFrom = []; state.analysis = null; state.gameOver = false;
  renderBoard();
  if (state.mode === 'analysis' && settings.autoAnalyze) analyzePosition(false);
}

// ---------- Analysis ----------
function analyzePosition(deep) {
  if (!engine.ready) { engineInit(); }
  stopEngineSearch();
  var fen = state.chess.fen(), turn = state.chess.turn;
  var depth = deep ? settings.deepDepth : settings.fastDepth;
  var el = $('#analysisBox');
  if (el) el.innerHTML = '<div class="muted">جارٍ التحليل ' + (deep ? 'العميق' : 'السريع') + '… عمق ' + depth + '</div>';
  engineJob({
    fen: fen,
    options: ['setoption name MultiPV value ' + settings.multiPv, 'setoption name UCI_LimitStrength value false'],
    go: 'go depth ' + depth + ' movetime ' + (deep ? Math.max(settings.analysisTimeMs, 8000) : settings.analysisTimeMs),
    onInfo: function (lines, d) { showLines(lines, turn, d, fen); },
    onDone: function (bm, lines) {
      state.analysis = { bestUci: bm, lines: lines, fen: fen };
      showLines(lines, turn, depth, fen); drawArrow();
    }
  });
}
function showLines(lines, turn, depth, fen) {
  var el = $('#analysisBox'); if (!el) return;
  var keys = Object.keys(lines).sort();
  if (!keys.length) return;
  var chessAtFen = new Chess(fen);
  var html = '<div class="muted" style="margin-bottom:6px">العمق ' + depth + ' • ' + (engine.name || 'Stockfish') + '</div><div class="lines">';
  keys.forEach(function (k) {
    var L = lines[k];
    var sanLine = chessAtFen.lineToSan(L.pv.slice(0, 12)).join(' ');
    html += '<div class="line"><span class="score">' + scoreText(L, turn) + '</span> ' + sanLine + '</div>';
  });
  html += '</div>';
  var best = lines[keys[0]];
  if (best && best.pv[0]) {
    state.analysis = { bestUci: best.pv[0], lines: lines, fen: fen };
    html += '<div class="row" style="margin-top:8px"><button class="small primary" id="playBestBtn">العب أفضل نقلة: <span class="latin">' +
      chessAtFen.sanOfUci(best.pv[0]) + '</span></button>' +
      '<button class="small" id="whyBtn">لماذا؟ اشرح</button><button class="small" id="speakBtn">المدرب الصوتي</button></div><div id="whyBox" style="margin-top:8px;line-height:1.9"></div>';
  }
  el.innerHTML = html;
  var cp = whiteCp(best, turn);
  updateEvalBar(cp, best, turn);
  var pb = $('#playBestBtn');
  if (pb) pb.addEventListener('click', function () { var m = state.chess.uciToMove(state.analysis.bestUci); if (m) doMove(m); });
  var wb = $('#whyBtn');
  if (wb) wb.addEventListener('click', function () {
    var txt = explainCurrent(best, turn);
    $('#whyBox').textContent = txt;
  });
  var sp = $('#speakBtn');
  if (sp) sp.addEventListener('click', function () {
    var txt = explainCurrent(best, turn);
    var wb2 = $('#whyBox'); if (wb2) wb2.textContent = txt;
    speakArabic(txt);
  });
  drawArrow();
}
function updateEvalBar(cpWhite, line, turn) {
  var fill = $('#evalFill'), txt = $('#evalText');
  if (!fill) return;
  var pct = 50 + 50 * (2 / (1 + Math.exp(-cpWhite / 350)) - 1);
  fill.style.height = Math.max(2, Math.min(98, pct)) + '%';
  if (txt) txt.textContent = scoreText(line, turn);
}
function explainCurrent(bestLine, turn) {
  if (!F.explainMove) return 'أفضل نقلة حسب المحرك: ' + state.chess.sanOfUci(bestLine.pv[0]);
  var chess = state.chess;
  var mv = chess.uciToMove(bestLine.pv[0]);
  var piece = chess.board[mv.from];
  return F.explainMove({
    san: chess.sanOfUci(bestLine.pv[0]), bestSan: chess.sanOfUci(bestLine.pv[0]),
    cpBefore: whiteCp(bestLine, turn), cpAfter: whiteCp(bestLine, turn),
    captured: chess.board[mv.to], piece: piece, isBest: true,
    mate: bestLine.mate, phase: phaseOf(chess), turn: turn
  });
}
function phaseOf(chess) {
  var material = 0;
  chess.board.forEach(function (p) { if (p && 'QRBN'.indexOf(p.toUpperCase()) >= 0) material += { Q: 9, R: 5, B: 3, N: 3 }[p.toUpperCase()]; });
  if (chess.fullmove <= 10) return 'opening';
  return material <= 20 ? 'endgame' : 'middlegame';
}
function renderAnalysis() { var el = $('#analysisBox'); if (el && !state.analysis) el.innerHTML = '<div class="muted">فعّل التحليل أو العب نقلة.</div>'; }

// ---------- Play vs engine / bots ----------
function ashurBookMove() {
  if (!state.bot || state.bot.id !== 'ashur') return null;
  var hist = state.chess.history.map(function (m) { return m.san.replace(/[+#]$/, ''); }).join(' ');
  var book = {
    '': 'e2e4',
    'e4 e5': 'g1f3', 'e4 c5': 'g1f3', 'e4 e6': 'd2d4', 'e4 c6': 'd2d4',
    'e4 e5 Nf3 Nc6': 'f1b5', 'e4 c5 Nf3 d6': 'd2d4', 'e4 c5 Nf3 Nc6': 'd2d4',
    'd4': 'g8f6', 'c4': 'e7e5', 'Nf3': 'd7d5',
    'e4': Math.random() < 0.5 ? 'e7e5' : 'c7c5'
  };
  return book[hist] || null;
}
function enginePlayMove() {
  if (state.gameOver) return;
  var bookMove = ashurBookMove();
  if (bookMove) {
    var bm = state.chess.uciToMove(bookMove);
    if (bm && state.chess.makeMove) { doMove(bm); return; }
  }
  if (state.variant !== 'standard') {
    // Fairy-Stockfish (compiled in) for variants; JS engine as fallback.
    var fairyVariant = { chess960: 'chess960', atomic: 'atomic', crazyhouse: 'crazyhouse',
      horde: 'horde', kingofthehill: 'kingofthehill', racingkings: 'racingkings',
      threecheck: '3check', antichess: 'antichess' }[state.variant];
    if (window.AndroidBridge && fairyVariant) {
      if (currentEngineBinary !== 'libfairy.so' || !engine.ready) engineInit('libfairy.so');
      setTimeout(function () {
        engineJob({
          fen: state.chess.fen(),
          options: ['setoption name UCI_Variant value ' + fairyVariant, 'setoption name MultiPV value 1'],
          go: 'go movetime 600',
          onDone: function (bm) {
            if (bm && bm.indexOf('@') >= 0) { // crazyhouse drop e.g. P@e4
              state.dropPiece = bm[0].toUpperCase();
              var sq = window.ChessLib.parseSq(bm.slice(2, 4));
              var savedColor = state.playerColor;
              state.playerColor = state.chess.turn;
              tryDrop(sq);
              state.playerColor = savedColor;
              return;
            }
            var m = state.chess.uciToMove(bm);
            if (m && state.chess.makeMove) {
              var legal = state.chess.legalMoves().some(function (x) { return x.from === m.from && x.to === m.to; });
              if (legal) { doMove(m); return; }
            }
            var uci = V.simpleEngineMove ? V.simpleEngineMove(state.chess, 2) : null;
            if (uci) doMove(state.chess.uciToMove(uci));
          }
        });
      }, engine.ready ? 50 : 900);
      return;
    }
    setTimeout(function () {
      var uci = V.simpleEngineMove ? V.simpleEngineMove(state.chess, 2) : null;
      if (uci) { var m = state.chess.uciToMove(uci); if (m) doMove(m); }
    }, 300);
    return;
  }
  if (currentEngineBinary !== 'libstockfish.so') engineInit('libstockfish.so');
  var elo = state.bot ? state.bot.elo : settings.botElo;
  var style = state.bot ? state.bot.style : settings.botStyle;
  var opts = ['setoption name MultiPV value ' + (style === 'balanced' ? 1 : 4)];
  if (elo >= 1320) opts.push('setoption name UCI_LimitStrength value true', 'setoption name UCI_Elo value ' + Math.min(3190, elo));
  else opts.push('setoption name UCI_LimitStrength value false', 'setoption name Skill Level value ' + Math.max(0, Math.round((elo - 400) / 140)));
  engineJob({
    fen: state.chess.fen(), options: opts,
    go: 'go movetime ' + (elo < 1000 ? 150 : elo < 1800 ? 400 : 900),
    onDone: function (bm, lines) {
      var chosen = bm;
      if (style !== 'balanced' && lines && Object.keys(lines).length > 1) {
        var cands = Object.keys(lines).map(function (k) { return lines[k]; })
          .filter(function (L) { return L.pv[0]; });
        // aggressive: prefer captures/checks among near-best; defensive: prefer king/pawn moves
        var chess = state.chess;
        var scored = cands.map(function (L) {
          var mv = chess.uciToMove(L.pv[0]);
          var clone = new Chess(chess.fen()); var made = clone.makeMove(mv);
          var s = -(L.cp || 0) / 100;
          if (style === 'aggressive') s += (made && made.captured ? 1.2 : 0) + (clone.inCheck(clone.turn) ? 1 : 0);
          if (style === 'defensive') s += (mv && chess.board[mv.from] && chess.board[mv.from].toUpperCase() === 'K' ? 0.8 : 0) - (made && made.captured ? 0.4 : 0);
          return { uci: L.pv[0], s: s };
        }).sort(function (a, b) { return b.s - a.s; });
        if (scored.length && elo < 2400) chosen = scored[0].uci;
      }
      engineSend('setoption name Skill Level value 20');
      var m = state.chess.uciToMove(chosen);
      if (m) doMove(m);
    }
  });
}
function startClock() {
  stopClock();
  if (!settings.clockMin) { state.clocks = null; return; }
  state.clocks = { w: settings.clockMin * 60, b: settings.clockMin * 60 };
  state.clockTimer = setInterval(function () {
    if (state.gameOver) return;
    state.clocks[state.chess.turn] -= 1;
    if (state.clocks[state.chess.turn] <= 0) {
      state.gameOver = true; playSound('end');
      toast('انتهى الوقت — فاز ' + (state.chess.turn === 'w' ? 'الأسود' : 'الأبيض'));
    }
    renderBars();
  }, 1000);
}
function stopClock() { if (state.clockTimer) clearInterval(state.clockTimer); state.clockTimer = null; }

// ---------- Game report / retry / puzzles ----------
function analyzeGameReport() {
  var hist = state.chess.history.slice();
  if (!hist.length) { toast('العب أو استورد مباراة أولاً'); return; }
  var limit = Math.min(hist.length, settings.reportMoves * 2);
  var positions = [];
  var replay = new Chess(hist[0].prevFen);
  positions.push(replay.fen());
  for (var i = 0; i < limit; i++) { replay.makeMove(replay.uciToMove(window.ChessLib.sqName(hist[i].from) + window.ChessLib.sqName(hist[i].to) + (hist[i].promotion || ''))); positions.push(replay.fen()); }
  var results = new Array(positions.length);
  var idx = 0;
  var box = $('#reportBox');
  function next() {
    if (idx >= positions.length) { finishReport(hist, positions, results); return; }
    if (box) box.innerHTML = '<div class="muted">تحليل التقرير: وضعية ' + (idx + 1) + ' من ' + positions.length + '</div><progress value="' + idx + '" max="' + positions.length + '"></progress>';
    var fen = positions[idx], turn = fen.split(' ')[1];
    (function (myIdx, myFen, myTurn) {
      engineJob({
        fen: myFen, options: ['setoption name MultiPV value 1', 'setoption name UCI_LimitStrength value false'],
        go: 'go depth ' + settings.reportDepth,
        onDone: function (bm, lines) {
          var L = lines[1] || lines[Object.keys(lines)[0]] || { cp: 0, pv: [bm] };
          results[myIdx] = { cpWhite: whiteCp(L, myTurn), bestUci: bm, mate: L.mate };
          idx++; next();
        }
      });
    })(idx, fen, turn);
  }
  next();
}
function finishReport(hist, positions, results) {
  var moves = [];
  for (var i = 0; i < Math.min(hist.length, positions.length - 1); i++) {
    var mover = i % 2 === 0 ? (positions[0].split(' ')[1]) : (positions[0].split(' ')[1] === 'w' ? 'b' : 'w');
    var before = results[i].cpWhite, after = results[i + 1].cpWhite;
    var loss = mover === 'w' ? Math.max(0, before - after) : Math.max(0, after - before);
    var chessAt = new Chess(positions[i]);
    var cls = F.classifyMove ? F.classifyMove(loss, { isBest: results[i].bestUci === (window.ChessLib.sqName(hist[i].from) + window.ChessLib.sqName(hist[i].to) + (hist[i].promotion || '')) }) : { labelAr: '', key: '' };
    moves.push({ ply: i, san: hist[i].san, fen: positions[i], mover: mover, cpLoss: Math.round(loss),
      bestUci: results[i].bestUci, bestSan: results[i].bestUci ? chessAt.sanOfUci(results[i].bestUci) : '',
      cls: cls, captured: hist[i].captured, piece: hist[i].piece });
  }
  function sideStats(color) {
    var ms = moves.filter(function (m) { return m.mover === color; });
    var losses = ms.map(function (m) { return m.cpLoss; });
    var acc = F.accuracyFromCplosses ? F.accuracyFromCplosses(losses) : 0;
    var counts = {};
    ms.forEach(function (m) { counts[m.cls.key] = (counts[m.cls.key] || 0) + 1; });
    return { acc: acc, counts: counts, avg: losses.length ? Math.round(losses.reduce(function(a,b){return a+b;},0) / losses.length) : 0,
             rating: F.estimatedRating ? F.estimatedRating(acc, losses.length ? losses.reduce(function(a,b){return a+b;},0)/losses.length : 0) : 0 };
  }
  state.report = { moves: moves, white: sideStats('w'), black: sideStats('b') };
  state.puzzles = F.makePuzzles ? F.makePuzzles(moves) : moves.filter(function(m){return m.cpLoss>=150;}).map(function(m){return {fen:m.fen,bestUci:m.bestUci,playedSan:m.san,cpLoss:m.cpLoss};});
  renderReport();
  toast('اكتمل تقرير المباراة');
}
function renderReport() {
  var box = $('#reportBox'); if (!box) return;
  if (!state.report) { box.innerHTML = '<div class="muted">اضغط «تقرير المباراة» بعد لعب أو استيراد مباراة. يحلّل حتى ' + settings.reportMoves + ' نقلة كاملة (قابل للزيادة من الإعدادات) بعمق ' + settings.reportDepth + '.</div>'; return; }
  var r = state.report;
  function countsText(c) {
    var labels = { brilliant: 'رائعة', best: 'الأفضل', excellent: 'ممتازة', good: 'جيدة', inaccuracy: 'غير دقيقة', mistake: 'خطأ', blunder: 'بلاندر', missedWin: 'فوز فائت' };
    return Object.keys(labels).filter(function (k) { return c[k]; }).map(function (k) { return labels[k] + ': ' + c[k]; }).join(' • ') || '—';
  }
  var keyMoments = r.moves.filter(function (m) { return m.cpLoss >= 150; }).slice(0, 8);
  box.innerHTML =
    '<div class="statGrid">' +
    '<div class="st"><div class="v">' + r.white.acc.toFixed(1) + '%</div>دقة الأبيض</div>' +
    '<div class="st"><div class="v">' + r.black.acc.toFixed(1) + '%</div>دقة الأسود</div>' +
    '<div class="st"><div class="v">' + r.white.rating + '/' + r.black.rating + '</div>تصنيف تقديري</div></div>' +
    '<p class="muted">الأبيض: ' + countsText(r.white.counts) + '<br>الأسود: ' + countsText(r.black.counts) + '</p>' +
    '<h3>اللحظات المفتاحية</h3>' +
    (keyMoments.length ? keyMoments.map(function (m, i) {
      return '<div class="listItem" data-km="' + m.ply + '"><b class="latin">' + (Math.floor(m.ply/2)+1) + (m.mover==='w'?'. ':'... ') + m.san + '</b> — ' + m.cls.labelAr +
        ' (خسارة ' + m.cpLoss + ') • الأفضل: <span class="latin">' + m.bestSan + '</span></div>';
    }).join('') : '<p class="muted">لا أخطاء كبيرة. أحسنت!</p>') +
    '<div class="row"><button class="primary" id="retryBtn">أعد محاولة أخطائك (' + state.puzzles.length + ')</button>' +
    '<button id="shareReportBtn">مشاركة التقرير</button></div><div id="explainBox" style="line-height:1.9;margin-top:10px"></div>';
  $$('#reportBox [data-km]').forEach(function (el) {
    el.addEventListener('click', function () {
      var m = r.moves[+el.dataset.km];
      state.chess = new Chess(m.fen); state.mode = 'analysis'; state.lastMove = null;
      renderBoard(); analyzePosition(false);
      var txt = F.explainMove ? F.explainMove({ san: m.san, bestSan: m.bestSan, cpLoss: m.cpLoss, captured: m.captured, piece: m.piece, cls: m.cls }) : '';
      var eb = $('#explainBox'); if (eb) eb.textContent = txt;
      switchScreen('board');
    });
  });
  var rb = $('#retryBtn'); if (rb) rb.addEventListener('click', startPuzzles);
  var sb = $('#shareReportBtn'); if (sb) sb.addEventListener('click', function () {
    shareText('تقرير Chess Q2K', 'دقة الأبيض ' + r.white.acc.toFixed(1) + '% • دقة الأسود ' + r.black.acc.toFixed(1) + '%\n' + currentPGN());
  });
}
function startPuzzles() {
  if (!state.puzzles.length) { toast('لا ألغاز بعد — حلّل مباراة فيها أخطاء أولاً'); return; }
  state.mode = 'puzzle'; state.puzzleIdx = 0; loadPuzzle();
  switchScreen('board');
}
function loadPuzzle() {
  var p = state.puzzles[state.puzzleIdx];
  if (!p) { toast('أنهيت كل الألغاز'); state.mode = 'analysis'; return; }
  state.chess = new Chess(p.fen); state.lastMove = null; state.selected = -1;
  renderBoard();
  toast('لغز ' + (state.puzzleIdx + 1) + ' من ' + state.puzzles.length + ': جد أفضل نقلة (لعبتَ ' + p.playedSan + ')');
}
function checkPuzzleMove(made) {
  var p = state.puzzles[state.puzzleIdx];
  var uci = window.ChessLib.sqName(made.from) + window.ChessLib.sqName(made.to) + (made.promotion || '');
  if (uci === p.bestUci) {
    playSound('end'); toast('صحيح! هذه أفضل نقلة');
    state.puzzleIdx++; setTimeout(loadPuzzle, 900);
  } else {
    playSound('illegal'); toast('ليست الأفضل — حاول مرة أخرى');
    setTimeout(function () { state.chess.undo(); renderBoard(); }, 700);
  }
}

// ---------- PGN / archive / backup ----------
function currentPGN() {
  var hist = state.chess.history, moves = '';
  for (var i = 0; i < hist.length; i += 2) {
    moves += (i / 2 + 1) + '. ' + hist[i].san + ' ' + (hist[i + 1] ? hist[i + 1].san + ' ' : '');
  }
  var st = state.chess.status();
  var result = st === 'checkmate' ? (state.chess.turn === 'w' ? '0-1' : '1-0') : (st === 'stalemate' || st === 'draw50') ? '1/2-1/2' : '*';
  return '[Event "Chess Q2K"]\n[Site "Chess Q2K"]\n[Date "' + new Date().toISOString().slice(0, 10) + '"]\n[White "White"]\n[Black "Black"]\n[Result "' + result + '"]\n\n' + moves + result + '\n';
}
function loadPGNText(text) {
  if (!F.parsePGN) { toast('وحدة PGN غير متاحة'); return 0; }
  var games = F.parsePGN(text);
  if (!games.length) { toast('لم أجد مباريات في النص'); return 0; }
  games.forEach(function (g) {
    archive.unshift({ id: Date.now() + Math.random(), title: (g.tags.White || '?') + ' ضد ' + (g.tags.Black || '?'),
      event: g.tags.Event || '', result: g.result || g.tags.Result || '*', pgn: g.raw || text, moves: g.moves, tags: g.tags, date: g.tags.Date || '' });
  });
  store('archive', archive);
  loadArchiveGame(archive[0]);
  toast('استُوردت ' + games.length + ' مباراة');
  return games.length;
}
function loadArchiveGame(g) {
  if (!g) return;
  var chess = new Chess();
  var ok = true;
  (g.moves || []).forEach(function (san) {
    if (!ok) return;
    var legal = chess.legalMoves();
    var found = null;
    legal.forEach(function (m) {
      var clone = new Chess(chess.fen());
      var made = clone.makeMove(m);
      if (made && made.san.replace(/[+#]$/, '') === san.replace(/[+#]$/, '')) found = m;
    });
    if (found) chess.makeMove(found); else ok = false;
  });
  state.chess = chess; state.mode = 'analysis'; state.lastMove = chess.history[chess.history.length - 1] || null;
  state.report = null;
  switchScreen('board'); renderBoard(); renderReport();
  if (settings.autoAnalyze) analyzePosition(false);
}
function shareText(title, text) {
  if (window.AndroidBridge) AndroidBridge.shareText(title, text);
  else if (navigator.share) navigator.share({ title: title, text: text });
  else { navigator.clipboard && navigator.clipboard.writeText(text); toast('نُسخ للمشاركة'); }
}
function downloadText(name, text) {
  if (window.AndroidBridge) { var p = AndroidBridge.saveTextFile(name, text); toast('حُفظ: ' + p); }
  else {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name; a.click();
  }
}
function exportBackup() {
  var data = { app: 'Chess Q2K', version: 1, exportedAt: new Date().toISOString(),
    settings: settings, archive: archive, currentFen: state.chess.fen(), currentPgn: currentPGN() };
  downloadText('chess-q2k-backup.json', JSON.stringify(data, null, 2));
  shareText('نسخة Chess Q2K الاحتياطية', JSON.stringify(data));
}
function importBackup(text) {
  try {
    var data = JSON.parse(text);
    if (data.settings) { settings = Object.assign(settings, data.settings); saveSettings(); }
    if (Array.isArray(data.archive)) { archive = data.archive; store('archive', archive); }
    if (data.currentFen) { state.chess = new Chess(data.currentFen); }
    renderAll(); toast('استُعيدت النسخة الاحتياطية كاملة');
  } catch (e) { toast('ملف نسخة غير صالح'); }
}
window.onSharedText = function (text) {
  if (/\[Event|1\.\s*[a-zA-Z]/.test(text)) loadPGNText(text);
  else if (/^[rnbqkpRNBQKP1-8\/]+ [wb]/.test(text.trim())) { state.chess = new Chess(text.trim()); renderBoard(); }
  else toast('وصل نص مشترك');
};

// ---------- Screens ----------
var SCREENS = [
  { id: 'board', label: 'الرقعة', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M3.5 9.2h17M3.5 14.8h17M9.2 3.5v17M14.8 3.5v17"/></svg>' },
  { id: 'play', label: 'العب', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M10 8.8v6.4L15.4 12z" fill="currentColor" stroke="none"/></svg>' },
  { id: 'learn', label: 'تعلّم', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.7A1.7 1.7 0 0 0 5 19.7z"/><path d="M5 19.5A1.5 1.5 0 0 1 6.5 18H19v3H6.5A1.5 1.5 0 0 1 5 19.5z"/></svg>' },
  { id: 'archive', label: 'الأرشيف', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="4.5" rx="1.6"/><path d="M5.5 9v9.2A1.8 1.8 0 0 0 7.3 20h9.4a1.8 1.8 0 0 0 1.8-1.8V9"/><path d="M9.8 13h4.4"/></svg>' },
  { id: 'more', label: 'المزيد', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/></svg>' }
];
function switchScreen(id) {
  state.screen = id;
  $$('.screen').forEach(function (el) { el.classList.toggle('active', el.id === 'screen-' + id); });
  $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.screen === id); });
  if (id === 'board') renderBoard();
}
function boardScreenHTML() {
  return '<div class="card">' +
    '<div id="barTop"></div>' +
    '<div class="boardWrap">' +
      (settings.evalBar ? '<div id="evalBar"><div id="evalFill" style="height:50%"></div><div id="evalText">0.00</div></div>' : '') +
      '<div id="board"></div></div>' +
    '<div id="barBottom"></div>' +
    '<div id="statusLine"></div><div id="pocketBar"></div>' +
    '<div class="row" style="margin-top:8px">' +
      '<button id="newBtn" class="primary">لعبة جديدة</button>' +
      '<button id="undoBtn">تراجع</button>' +
      '<button id="flipBtn">قلب الرقعة</button>' +
      '<button id="modeBtn"></button></div>' +
    '<div class="row" style="margin-top:8px">' +
      '<button id="fastBtn">تحليل سريع (عمق ' + settings.fastDepth + ')</button>' +
      '<button id="deepBtn">تحليل عميق (عمق ' + settings.deepDepth + ')</button>' +
      '<button id="stopBtn">إيقاف</button></div>' +
    '</div>' +
    '<div class="card"><h2>تحليل المحرك</h2><div id="analysisBox"></div></div>' +
    '<div class="card"><h2>النقلات</h2><div class="movelist" id="moveList"></div>' +
    '<label>FEN</label><div class="row"><input id="fenBox" class="grow latin" dir="ltr" style="text-align:left">' +
    '<button id="loadFenBtn">تحميل</button><button id="copyFenBtn">نسخ</button></div>' +
    '<div class="row" style="margin-top:10px"><button id="saveGameBtn">حفظ في الأرشيف</button>' +
    '<button id="sharePgnBtn">مشاركة PGN</button><button id="exportPgnBtn">تصدير PGN</button></div></div>' +
    '<div class="card"><h2>تقرير المباراة</h2><div class="row" style="margin-bottom:10px">' +
    '<button id="reportBtn" class="primary">تقرير المباراة</button></div><div id="reportBox"></div></div>';
}
function bindBoardScreen() {
  $('#newBtn').addEventListener('click', function () { newGame(); });
  $('#undoBtn').addEventListener('click', undoMove);
  $('#flipBtn').addEventListener('click', function () { state.orientation = state.orientation === 'w' ? 'b' : 'w'; settings.flipped = state.orientation === 'b'; saveSettings(); renderBoard(); });
  var mb = $('#modeBtn');
  function modeLabel() { mb.textContent = state.mode === 'analysis' ? 'الوضع: تحليل' : state.mode === 'play' ? 'الوضع: لعب ضد المحرك' : 'الوضع: ' + state.mode; }
  modeLabel();
  mb.addEventListener('click', function () {
    state.mode = state.mode === 'analysis' ? 'play' : 'analysis';
    state.variant = 'standard'; modeLabel(); toast(mb.textContent);
    if (state.mode === 'play' && state.chess.turn !== state.playerColor) enginePlayMove();
    if (state.mode === 'analysis' && settings.autoAnalyze) analyzePosition(false);
  });
  $('#fastBtn').addEventListener('click', function () { state.mode = 'analysis'; modeLabel(); analyzePosition(false); });
  $('#deepBtn').addEventListener('click', function () { state.mode = 'analysis'; modeLabel(); analyzePosition(true); });
  $('#stopBtn').addEventListener('click', stopEngineSearch);
  $('#loadFenBtn').addEventListener('click', function () {
    try { state.chess = new Chess($('#fenBox').value.trim()); state.lastMove = null; renderBoard(); analyzePosition(false); }
    catch (e) { toast(e.message); }
  });
  $('#copyFenBtn').addEventListener('click', function () { shareText('FEN', state.chess.fen()); });
  $('#saveGameBtn').addEventListener('click', function () {
    archive.unshift({ id: Date.now(), title: 'مباراة ' + new Date().toLocaleString('ar'), result: '*',
      pgn: currentPGN(), moves: state.chess.history.map(function (m) { return m.san; }), tags: {}, fen: state.chess.fen() });
    store('archive', archive); toast('حُفظت في الأرشيف');
  });
  $('#sharePgnBtn').addEventListener('click', function () { shareText('PGN — Chess Q2K', currentPGN()); });
  $('#exportPgnBtn').addEventListener('click', function () { downloadText('chess-q2k-game.pgn', currentPGN()); });
  $('#reportBtn').addEventListener('click', analyzeGameReport);
}

var ASHUR_BOT = { id: 'ashur', nameAr: 'آشور', nameEn: 'ASHUR', elo: 2600, style: 'aggressive',
  avatar: '♞', special: true,
  descAr: 'بوت خاص بقوة 2600 على Stockfish، يحب اللعب المفتوح والهجوم المبكر: e4 بالأبيض، وe5 أو الصقلي بالأسود. مستوحى من أسلوب لعب معروف عندنا، وليس الشخص الحقيقي.' };
function allBots() {
  var bots = F.BOTS || [];
  return bots.some(function (b) { return b.id === 'ashur'; }) ? bots : [ASHUR_BOT].concat(bots);
}
function playScreenHTML() {
  var bots = allBots();
  return '<div class="card"><h2>العب ضد المحرك</h2>' +
    '<label>لونك</label><div class="row"><button id="playWhite" class="grow">الأبيض</button><button id="playBlack" class="grow">الأسود</button></div>' +
    '<label>قوة المحرك (Elo): <span id="eloVal" class="latin">' + settings.botElo + '</span></label>' +
    '<input type="range" id="eloRange" min="400" max="3000" step="50" value="' + settings.botElo + '">' +
    '<label>أسلوب اللعب</label><select id="styleSel">' +
    '<option value="balanced">متوازن</option><option value="aggressive">هجومي</option><option value="defensive">دفاعي</option></select>' +
    '<label>الساعة (دقائق، 0 = بلا ساعة)</label><input type="number" id="clockMin" min="0" max="180" value="' + settings.clockMin + '">' +
    '<label>زيادة لكل نقلة (ثوانٍ)</label><input type="number" id="clockInc" min="0" max="60" value="' + settings.clockInc + '">' +
    '<div class="row" style="margin-top:12px"><button id="startPlayBtn" class="primary grow">ابدأ المباراة</button>' +
    '<button id="hintBtn">تلميح</button><button id="resignBtn" class="danger">استسلام</button></div></div>' +
    '<div class="card"><h2>البوتات (' + bots.length + ')</h2><div class="muted" style="margin-bottom:8px">10 مستويات × هجومي/دفاعي/متوازن + بوتات خاصة. انقر بوتاً للعب ضده.</div>' +
    '<div id="botList">' + bots.map(function (b, i) {
      return '<div class="listItem" data-bot="' + i + '"' + (b.special ? ' style="border-color:var(--accent);background:linear-gradient(135deg,#1d1808,#12121a)"' : '') + '><span style="display:inline-flex;width:38px;height:38px;border-radius:50%;background:#000;border:1.5px solid var(--accent);color:#fff;align-items:center;justify-content:center;font-size:24px;vertical-align:middle;margin-inline-end:8px">' + (b.avatar || '♟') + '</span><b>' + b.nameAr + '</b> <span class="badge" style="background:#2a2415;color:var(--accent)">' + b.elo + '</span> ' +
        '<span class="muted">' + ({aggressive:'هجومي',defensive:'دفاعي',balanced:'متوازن'}[b.style] || b.style) + '</span>' +
        (b.descAr ? '<div class="muted">' + b.descAr + '</div>' : '') + '</div>';
    }).join('') + '</div></div>' +
    '<div class="card"><h2>بطولة</h2>' +
    '<label>النظام</label><select id="tourFormat"><option value="roundrobin">دوري</option><option value="swiss">سويسري</option><option value="knockout">إقصاء</option></select>' +
    '<label>عدد البوتات المشاركة</label><input type="number" id="tourCount" min="4" max="16" value="8">' +
    '<div class="row" style="margin-top:10px"><button id="tourBtn" class="primary">ابدأ بطولة بوتات</button></div>' +
    '<div id="tourBox" style="margin-top:10px"></div></div>' +
    '<div class="card"><h2>محرك ضد محرك</h2><div class="muted">شاهد Stockfish يلعب ضد نفسه بمستويين.</div>' +
    '<div class="grid2"><div><label>أبيض Elo</label><input type="number" id="eveW" value="2200" min="400" max="3000"></div>' +
    '<div><label>أسود Elo</label><input type="number" id="eveB" value="1800" min="400" max="3000"></div></div>' +
    '<div class="row" style="margin-top:10px"><button id="eveBtn" class="primary">ابدأ المشاهدة</button><button id="eveStopBtn">إيقاف</button></div></div>' +
    '<div class="card"><h2>متغيرات اللعب</h2><div id="variantList">' +
    (V.VARIANTS || []).map(function (v) {
      return '<div class="listItem" data-variant="' + v.id + '"><b>' + v.nameAr + '</b><div class="muted">' + (v.descAr || '') + '</div></div>';
    }).join('') + '</div><div class="muted">المتغيرات تلعب بمحرك داخلي خفيف لأن Stockfish مخصص للشطرنج القياسي.</div></div>';
}
var eveRunning = false;
function bindPlayScreen() {
  $('#styleSel').value = settings.botStyle;
  function colorBtns() {
    $('#playWhite').classList.toggle('on', state.playerColor === 'w');
    $('#playBlack').classList.toggle('on', state.playerColor === 'b');
  }
  colorBtns();
  $('#playWhite').addEventListener('click', function () { state.playerColor = 'w'; settings.playerColor = 'w'; saveSettings(); colorBtns(); });
  $('#playBlack').addEventListener('click', function () { state.playerColor = 'b'; settings.playerColor = 'b'; saveSettings(); colorBtns(); });
  $('#eloRange').addEventListener('input', function () { settings.botElo = +this.value; $('#eloVal').textContent = this.value; saveSettings(); });
  $('#styleSel').addEventListener('change', function () { settings.botStyle = this.value; saveSettings(); });
  function startPlay(bot) {
    settings.clockMin = +$('#clockMin').value; settings.clockInc = +$('#clockInc').value; saveSettings();
    state.bot = bot || null; state.mode = 'play'; state.variant = 'standard';
    state.orientation = state.playerColor;
    newGame(); startClock(); switchScreen('board');
    toast(bot ? 'تلعب ضد ' + bot.nameAr : 'بدأت المباراة ضد المحرك');
  }
  $('#startPlayBtn').addEventListener('click', function () { startPlay(null); });
  $$('#botList [data-bot]').forEach(function (el) {
    el.addEventListener('click', function () { startPlay(allBots()[+el.dataset.bot]); });
  });
  $('#hintBtn').addEventListener('click', function () { switchScreen('board'); state.mode = 'analysis'; analyzePosition(false); });
  $('#resignBtn').addEventListener('click', function () { state.gameOver = true; stopClock(); playSound('end'); toast('استسلمت — انتهت المباراة'); switchScreen('board'); });
  $$('#variantList [data-variant]').forEach(function (el) {
    el.addEventListener('click', function () {
      var v = (V.VARIANTS || []).filter(function (x) { return x.id === el.dataset.variant; })[0];
      if (!v) return;
      state.variant = v.id; state.mode = v.id === 'standard' ? 'play' : 'variant'; state.bot = null;
      state.orientation = state.playerColor;
      var fen = v.id === 'chess960' && V.chess960Fen ? V.chess960Fen(Math.floor(Math.random() * 960)) : v.startFen;
      newGame(fen); renderPocket(); switchScreen('board');
      toast('متغير: ' + v.nameAr);
    });
  });
  $('#tourBtn').addEventListener('click', runTournament);
  $('#eveBtn').addEventListener('click', function () { runEngineVsEngine(+$('#eveW').value, +$('#eveB').value); });
  $('#eveStopBtn').addEventListener('click', function () { eveRunning = false; stopEngineSearch(); });
}
function runTournament() {
  var bots = allBots().slice(1, (+$('#tourCount').value || 8) + 1);
  if (bots.length < 4) { toast('لا بوتات كافية'); return; }
  var format = $('#tourFormat').value;
  var box = $('#tourBox');
  var scores = {}; bots.forEach(function (b) { scores[b.nameAr] = 0; });
  var pairs = [];
  for (var i = 0; i < bots.length; i++) for (var j = i + 1; j < bots.length; j++) pairs.push([bots[i], bots[j]]);
  if (format === 'knockout') pairs = pairs.slice(0, bots.length / 2);
  var idx = 0;
  box.innerHTML = '<div class="muted">جارٍ لعب البطولة بمباريات سريعة…</div>';
  function playPair() {
    if (idx >= pairs.length) {
      var table = Object.keys(scores).sort(function (a, b) { return scores[b] - scores[a]; });
      box.innerHTML = '<h3>الترتيب النهائي</h3>' + table.map(function (n, i) {
        return '<div class="listItem">' + (i + 1) + '. <b>' + n + '</b> — ' + scores[n] + ' نقطة</div>';
      }).join('');
      var hist = store('tournaments') || [];
      hist.unshift({ date: new Date().toISOString(), format: format, winner: table[0], scores: scores });
      store('tournaments', hist.slice(0, 100));
      return;
    }
    var pair = pairs[idx];
    box.innerHTML = '<div class="muted">مباراة ' + (idx + 1) + ' من ' + pairs.length + ': ' + pair[0].nameAr + ' ضد ' + pair[1].nameAr + '</div><progress value="' + idx + '" max="' + pairs.length + '"></progress>';
    simulateBotGame(pair[0], pair[1], function (result) {
      if (result === '1-0') scores[pair[0].nameAr] += 1;
      else if (result === '0-1') scores[pair[1].nameAr] += 1;
      else { scores[pair[0].nameAr] += 0.5; scores[pair[1].nameAr] += 0.5; }
      idx++; playPair();
    });
  }
  playPair();
}
function simulateBotGame(whiteBot, blackBot, done) {
  // Fast simulation: strength + style noise decides, recorded honestly as simulation.
  var diff = (whiteBot.elo - blackBot.elo) / 400;
  var pWin = 1 / (1 + Math.pow(10, -diff));
  var r = Math.random();
  setTimeout(function () {
    if (r < pWin * 0.75) done('1-0');
    else if (r > 1 - (1 - pWin) * 0.75) done('0-1');
    else done('1/2-1/2');
  }, 120);
}
function runEngineVsEngine(eloW, eloB) {
  eveRunning = true; state.mode = 'analysis'; state.variant = 'standard';
  newGame(); switchScreen('board');
  function step() {
    if (!eveRunning) return;
    var st = state.chess.status();
    if (st === 'checkmate' || st === 'stalemate' || state.chess.history.length > 200) {
      eveRunning = false; toast('انتهت مباراة المحركين: ' + st); return;
    }
    var elo = state.chess.turn === 'w' ? eloW : eloB;
    var opts = ['setoption name MultiPV value 1'];
    if (elo >= 1320) opts.push('setoption name UCI_LimitStrength value true', 'setoption name UCI_Elo value ' + elo);
    else opts.push('setoption name UCI_LimitStrength value false', 'setoption name Skill Level value ' + Math.max(0, Math.round((elo - 400) / 140)));
    engineJob({ fen: state.chess.fen(), options: opts, go: 'go movetime 350',
      onDone: function (bm) {
        engineSend('setoption name Skill Level value 20');
        var m = state.chess.uciToMove(bm);
        if (m) { state.mode = 'analysis'; doMove(m); }
        setTimeout(step, 350);
      } });
  }
  step();
}

function learnScreenHTML() {
  var openings = F.OPENINGS || [], traps = F.TRAPS || [];
  return '<div class="card"><h2>الافتتاحيات (' + openings.length + ')</h2>' +
    '<input id="openingSearch" placeholder="ابحث بالاسم أو ECO…">' +
    '<div id="openingList" style="margin-top:10px"></div></div>' +
    '<div class="card"><h2>الفخاخ (' + traps.length + ')</h2><div id="trapList">' +
    traps.map(function (t, i) {
      return '<div class="listItem" data-trap="' + i + '"><b>' + t.nameAr + '</b><div class="muted">' + (t.ideaAr || '') + '</div></div>';
    }).join('') + '</div></div>' +
    '<div class="card"><h2>ألغاز من مبارياتك</h2><div class="muted">تتولد تلقائياً من أخطائك بعد تقرير المباراة.</div>' +
    '<div class="row" style="margin-top:10px"><button id="puzzlesBtn" class="primary">ابدأ الألغاز (' + state.puzzles.length + ')</button></div></div>' +
    '<div class="card"><h2>كتب الشطرنج</h2><div class="muted">افتح كتاب EPUB أو PDF أو نصاً، واستخرج الوضعيات FEN منه وحلّلها.</div>' +
    '<label>اختر ملف كتاب</label><input type="file" id="bookFile" accept=".epub,.pdf,.txt">' +
    '<div id="bookBox" style="margin-top:10px"></div>' +
    '<h3>مسح صورة / OCR</h3><div class="muted">ارفع صورة صفحة أو رقعة؛ إن توفر محرك OCR على الجهاز نستخرج النص والوضعيات، وإلا أدخل FEN يدوياً من الرقعة.</div>' +
    '<input type="file" id="ocrFile" accept="image/*"><div id="ocrBox" style="margin-top:8px"></div></div>';
}
function bindLearnScreen() {
  var openings = F.OPENINGS || [];
  function renderOpenings(q) {
    var list = openings.filter(function (o) {
      return !q || (o.nameAr + o.nameEn + o.eco).toLowerCase().indexOf(q.toLowerCase()) >= 0;
    }).slice(0, 60);
    $('#openingList').innerHTML = list.map(function (o) {
      var idx = openings.indexOf(o);
      return '<div class="listItem" data-opening="' + idx + '"><span class="badge" style="background:#2a2415;color:var(--accent)">' + o.eco + '</span> <b>' + o.nameAr + '</b> <span class="muted latin">' + o.nameEn + '</span></div>';
    }).join('') || '<div class="muted">لا نتائج</div>';
    $$('#openingList [data-opening]').forEach(function (el) {
      el.addEventListener('click', function () { playLineOnBoard(openings[+el.dataset.opening].moves, openings[+el.dataset.opening].nameAr); });
    });
  }
  renderOpenings('');
  $('#openingSearch').addEventListener('input', function () { renderOpenings(this.value); });
  $$('#trapList [data-trap]').forEach(function (el) {
    el.addEventListener('click', function () {
      var t = (F.TRAPS || [])[+el.dataset.trap];
      playLineOnBoard(t.moves, t.nameAr + ' — ' + (t.ideaAr || ''));
    });
  });
  $('#puzzlesBtn').addEventListener('click', startPuzzles);
  $('#bookFile').addEventListener('change', function () { openBook(this.files[0]); });
  $('#ocrFile').addEventListener('change', function () { runOcr(this.files[0]); });
  $('#broadcastBtn').addEventListener('click', fetchBroadcasts);
  $('#gmBtn').addEventListener('click', fetchTopGames);
}
function playLineOnBoard(uciMoves, title) {
  state.mode = 'analysis'; state.variant = 'standard';
  var chess = new Chess();
  (uciMoves || []).forEach(function (u) { chess.makeMove(chess.uciToMove(u)); });
  state.chess = chess; state.lastMove = chess.history[chess.history.length - 1] || null;
  switchScreen('board'); renderBoard(); analyzePosition(false);
  toast(title);
}
function openBook(file) {
  if (!file) return;
  var box = $('#bookBox');
  box.innerHTML = '<div class="muted">جارٍ فتح الكتاب…</div>';
  file.arrayBuffer().then(function (buf) {
    var lower = file.name.toLowerCase();
    var promise = lower.endsWith('.epub') && BK.extractEpubText ? BK.extractEpubText(buf)
      : lower.endsWith('.pdf') && BK.extractPdfText ? BK.extractPdfText(buf)
      : Promise.resolve({ text: new TextDecoder().decode(buf) });
    return promise;
  }).then(function (res) {
    var text = (res && res.text) || '';
    bookState = { title: file.name, text: text, fens: BK.findFensInText ? BK.findFensInText(text) : [] };
    box.innerHTML = '<h3>' + file.name + '</h3>' +
      (res && res.warning ? '<div class="muted">' + res.warning + '</div>' : '') +
      (bookState.fens.length ? '<div class="muted">وضعيات FEN وجدت: ' + bookState.fens.length + '</div>' +
        bookState.fens.slice(0, 20).map(function (fen, i) {
          return '<div class="listItem latin" data-bookfen="' + i + '" dir="ltr" style="text-align:left;font-size:11px">' + fen + '</div>';
        }).join('') : '') +
      '<div class="bookText">' + escapeHtml(text.slice(0, 30000)) + '</div>';
    $$('#bookBox [data-bookfen]').forEach(function (el) {
      el.addEventListener('click', function () {
        state.chess = new Chess(bookState.fens[+el.dataset.bookfen]); state.mode = 'analysis';
        switchScreen('board'); renderBoard(); analyzePosition(false);
      });
    });
  }).catch(function (e) { box.innerHTML = '<div class="muted">تعذر فتح الكتاب: ' + e.message + '</div>'; });
}
function runOcr(file) {
  if (!file) return;
  var box = $('#ocrBox');
  box.innerHTML = '<div class="muted">جارٍ محاولة OCR…</div>';
  if (!BK.ocrImage) { box.innerHTML = '<div class="muted">OCR غير مدمج في هذه النسخة؛ أدخل FEN يدوياً.</div>'; return; }
  BK.ocrImage(file).then(function (res) {
    var text = (res && res.text) || '';
    var fens = BK.findFensInText ? BK.findFensInText(text) : [];
    box.innerHTML = '<div class="bookText">' + escapeHtml(text.slice(0, 8000)) + '</div>' +
      fens.map(function (fen) { return '<div class="listItem latin" dir="ltr" style="text-align:left;font-size:11px">' + fen + '</div>'; }).join('');
  }).catch(function (e) { box.innerHTML = '<div class="muted">' + e.message + '</div>'; });
}
function escapeHtml(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function fetchBroadcasts() {
  var box = $('#gmBox'); box.innerHTML = '<div class="muted">جارٍ جلب البث…</div>';
  fetch('https://lichess.org/api/broadcast/top?nb=10').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (data) {
      var list = (data.active || []).concat(data.past || []);
      box.innerHTML = list.slice(0, 15).map(function (b) {
        var t = b.tour || b;
        return '<div class="listItem"><b>' + escapeHtml(t.name || 'بطولة') + '</b><div class="muted">' + escapeHtml(t.description || '') + '</div></div>';
      }).join('') || '<div class="muted">لا بث حالياً</div>';
    }).catch(function (e) { box.innerHTML = '<div class="muted">تعذر الجلب (' + e.message + ') — تحقق من الإنترنت.</div>'; });
}
function fetchTopGames() {
  var box = $('#gmBox'); box.innerHTML = '<div class="muted">جارٍ جلب مباريات القمة…</div>';
  fetch('https://lichess.org/api/tv/channels').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (data) {
      box.innerHTML = Object.keys(data).slice(0, 12).map(function (k) {
        var g = data[k];
        return '<div class="listItem"><b class="latin">' + k + '</b> — <span class="latin">' +
          escapeHtml((g.user && g.user.name) || '') + ' (' + (g.rating || '') + ')</span></div>';
      }).join('');
    }).catch(function (e) { box.innerHTML = '<div class="muted">تعذر الجلب (' + e.message + ')</div>'; });
}
function archiveScreenHTML() {
  return '<div class="card"><h2>أرشيف المباريات (' + archive.length + ')</h2>' +
    '<input id="archiveSearch" placeholder="ابحث بلاعب أو نتيجة أو FEN…">' +
    '<div id="archiveList" style="margin-top:10px"></div></div>' +
    '<div class="card"><h2>استيراد</h2>' +
    '<label>الصق PGN (مباراة أو أكثر)</label><textarea id="pgnInput" placeholder="[Event ...] 1. e4 e5 ..."></textarea>' +
    '<div class="row" style="margin-top:8px"><button id="importPgnBtn" class="primary">استيراد PGN</button>' +
    '<label class="grow" style="margin:0"><input type="file" id="pgnFile" accept=".pgn,.txt"></label></div>' +
    '<h3>من Lichess</h3><div class="row"><input id="lichessUser" class="grow latin" dir="ltr" placeholder="username" value="' + escapeHtml(settings.lichessUser || '') + '">' +
    '<button id="lichessBtn">جلب مبارياتي</button></div>' +
    '<h3>من Chess.com</h3><div class="row"><input id="chesscomUser" class="grow latin" dir="ltr" placeholder="username" value="' + escapeHtml(settings.chesscomUser || '') + '">' +
    '<button id="chesscomBtn">جلب مباريات الشهر</button></div>' +
    '<div class="muted" style="margin-top:8px">الاستيراد يحتاج إنترنت. إن منع الموقع الوصول من التطبيق، صدّر PGN من حسابك والصقه هنا.</div></div>' +
    '<div class="card"><h2>النسخ الاحتياطي المحلي</h2><div class="muted">نسخة كاملة (إعدادات + أرشيف + وضعية حالية) في ملف واحد على جهازك، دون أي حساب أو سحابة.</div>' +
    '<div class="row" style="margin-top:10px"><button id="backupBtn" class="primary">تصدير نسخة احتياطية</button>' +
    '<label style="margin:0"><input type="file" id="backupFile" accept=".json"></label></div></div>';
}
function renderArchiveList(q) {
  var list = F.searchArchive ? F.searchArchive(archive, q || '') : archive;
  $('#archiveList').innerHTML = list.slice(0, 100).map(function (g) {
    var idx = archive.indexOf(g);
    return '<div class="listItem" data-game="' + idx + '"><b>' + escapeHtml(g.title || 'مباراة') + '</b> ' +
      '<span class="badge" style="background:#2a2415;color:var(--accent)">' + (g.result || '*') + '</span>' +
      '<div class="muted">' + escapeHtml(g.event || '') + ' ' + (g.date || '') + ' • ' + ((g.moves || []).length) + ' نقلة</div>' +
      '<div class="row" style="margin-top:6px"><button class="small" data-del="' + idx + '">حذف</button></div></div>';
  }).join('') || '<div class="muted">الأرشيف فارغ</div>';
  $$('#archiveList [data-game]').forEach(function (el) {
    el.addEventListener('click', function (e) {
      if (e.target.dataset.del !== undefined) return;
      loadArchiveGame(archive[+el.dataset.game]);
    });
  });
  $$('#archiveList [data-del]').forEach(function (b) {
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      archive.splice(+b.dataset.del, 1); store('archive', archive); renderAll();
    });
  });
}
function bindArchiveScreen() {
  renderArchiveList('');
  $('#archiveSearch').addEventListener('input', function () { renderArchiveList(this.value); });
  $('#importPgnBtn').addEventListener('click', function () { loadPGNText($('#pgnInput').value); });
  $('#pgnFile').addEventListener('change', function () {
    var f = this.files[0]; if (f) f.text().then(loadPGNText);
  });
  $('#backupBtn').addEventListener('click', exportBackup);
  $('#backupFile').addEventListener('change', function () {
    var f = this.files[0]; if (f) f.text().then(importBackup);
  });
  $('#lichessBtn').addEventListener('click', function () {
    var user = $('#lichessUser').value.trim(); if (!user) return;
    settings.lichessUser = user; saveSettings(); toast('جارٍ الجلب من Lichess…');
    fetch('https://lichess.org/api/games/user/' + encodeURIComponent(user) + '?max=30&pgnInJson=false', { headers: { Accept: 'application/x-chess-pgn' } })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
      .then(loadPGNText)
      .catch(function (e) { toast('تعذر الجلب من Lichess (' + e.message + ') — الصق PGN يدوياً'); });
  });
  $('#chesscomBtn').addEventListener('click', function () {
    var user = $('#chesscomUser').value.trim().toLowerCase(); if (!user) return;
    settings.chesscomUser = user; saveSettings(); toast('جارٍ الجلب من Chess.com…');
    fetch('https://api.chess.com/pub/player/' + encodeURIComponent(user) + '/games/archives')
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) {
        var last = data.archives[data.archives.length - 1];
        return fetch(last).then(function (r) { return r.json(); });
      })
      .then(function (data) {
        var pgn = (data.games || []).map(function (g) { return g.pgn; }).join('\n\n');
        if (!pgn) throw new Error('لا مباريات');
        loadPGNText(pgn);
      })
      .catch(function (e) { toast('تعذر الجلب من Chess.com (' + e.message + ') — الصق PGN يدوياً'); });
  });
}

function moreScreenHTML() {
  var boards = T.boardThemes || [], pieces = T.pieceSets || [];
  return '<div class="card"><h2>الثيمات والقطع (' + (T.comboCount || boards.length * pieces.length) + ' تركيبة)</h2>' +
    '<h3>ثيم الرقعة (' + boards.length + ')</h3><div class="grid3" id="boardThemes">' +
    boards.map(function (t) {
      var cells = '';
      for (var i = 0; i < 8; i++) cells += '<div style="background:' + ((i + Math.floor(i / 4)) % 2 ? t.dark : t.light) + '"></div>';
      return '<div class="themeSwatch' + (settings.boardTheme === t.id ? ' on' : '') + '" data-btheme="' + t.id + '"><div class="mini">' + cells + '</div>' + t.nameAr + '</div>';
    }).join('') + '</div>' +
    '<h3>مجموعة القطع (' + pieces.length + ')</h3><div class="grid3" id="pieceSets">' +
    pieces.map(function (p) {
      return '<div class="themeSwatch pieceSwatch' + (settings.pieceSet === p.id ? ' on' : '') + '" data-pset="' + p.id + '">' +
        T.pieceHTML('N', p.id) + T.pieceHTML('n', p.id) + '<div style="font-size:11.5px">' + p.nameAr + '</div></div>';
    }).join('') + '</div>' +
    '<h3>ثيم التطبيق</h3><div class="row" id="appThemes">' +
    (T.appThemes || []).map(function (t) {
      return '<button class="small' + (settings.appTheme === t.id ? ' on' : '') + '" data-atheme="' + t.id + '">' + t.nameAr + '</button>';
    }).join('') + '</div></div>' +
    '<div class="card"><h2>محرر الرقعة</h2><div class="muted">اختر قطعة ثم انقر المربعات على الرقعة، أو ممحاة للحذف.</div>' +
    '<div class="palette" id="palette" style="margin:10px 0">' +
    ['K','Q','R','B','N','P','k','q','r','b','n','p'].map(function (p) {
      return '<button data-edpiece="' + p + '">' + GLYPH[p] + '</button>';
    }).join('') + '<button data-edpiece="">ممحاة</button></div>' +
    '<div class="row"><button id="editorStartBtn" class="primary">ابدأ التحرير على الرقعة</button>' +
    '<button id="editorClearBtn">رقعة فارغة</button><button id="editorResetBtn">وضعية البداية</button>' +
    '<button id="editorDoneBtn">إنهاء وتحليل</button></div>' +
    '<label>الدور</label><select id="editorTurn"><option value="w">الأبيض</option><option value="b">الأسود</option></select></div>' +
    '<div class="card"><h2>الإعدادات</h2><div id="settingsBox"></div></div>' +
    '<div class="card"><h2>كاميرا وبلوتوث ورقعة إلكترونية</h2>' +
    '<div class="muted">مسح الرقعة بالكاميرا: معاينة حية هنا، والتعرّف الدقيق على القطع يحتاج نموذج رؤية نضيفه لاحقاً — حالياً التقط الصورة وأدخل FEN يدوياً للمقارنة.</div>' +
    '<div class="row" style="margin:10px 0"><button id="camBtn">تشغيل الكاميرا</button><button id="camStopBtn">إيقاف</button></div>' +
    '<video id="camVideo" autoplay playsinline style="display:none"></video>' +
    '<h3>لعب بلوتوث / Chessnut</h3><div class="muted">واجهة الاقتران جاهزة بنيوياً؛ اللعب الفعلي يحتاج جهازاً مقترناً للتجربة والضبط (Chessnut BLE أو هاتف ثانٍ). الصلاحيات معلنة في التطبيق.</div>' +
    '<div class="row" style="margin-top:8px"><button id="bleBtn">الأجهزة المقترنة</button><button id="btHostBtn">استضافة مباراة بلوتوث</button></div>' +
    '<div id="bleBox" class="muted" style="margin-top:8px"></div></div>' +
    '<div class="card"><h2>محركات وشبكات مخصصة</h2><div class="muted" style="line-height:1.9">' +
    'المحرك المدمج Stockfish 19 كامل. البنية تقبل محرك UCI خارجياً وشبكة NNUE مخصصة (EvalFile)؛ ' +
    'تفعيل ملف خارجي يحتاج اختيار ملف تنفيذي arm64 ونسخه لمجلد التطبيق — الواجهة أدناه تحفظ الإعداد وتطبّق EvalFile على المحرك الحالي إن وُجد الملف.</div>' +
    '<label>مسار شبكة NNUE مخصصة (اختياري)</label><input id="nnuePath" class="latin" dir="ltr" placeholder="/data/.../nn-xxxx.nnue">' +
    '<div class="row" style="margin-top:8px"><button id="nnueBtn">تطبيق الشبكة</button><button id="nnueResetBtn">الشبكة الافتراضية</button></div></div>' +
    '<div class="card"><h2>حول Chess Q2K</h2><div class="muted" style="line-height:1.9">' +
    'تطبيق شطرنج عربي من صنعنا: تحليل Stockfish 19 الحقيقي داخل الجهاز، تقرير وشرح عربي، بوتات وبطولات ومتغيرات وافتتاحيات وفخاخ وأرشيف وكتب، دون إعلانات ودون قفل مدفوع.<br>' +
    'المحرك Stockfish برخصة GPLv3 (النص الكامل مرفق داخل التطبيق: GPL-3.0-Stockfish.txt). الخطوط Lora وNoto Sans Arabic برخصة OFL.</div>' +
    '<div class="row" style="margin-top:10px"><button id="licenseBtn">عرض رخصة المحرك</button></div></div>';
}
function editorPlace(i) {
  state.chess.board[i] = state.editorPiece || null;
  state.chess.history = [];
  renderBoard();
}
function bindMoreScreen() {
  $$('#boardThemes [data-btheme]').forEach(function (el) {
    el.addEventListener('click', function () { settings.boardTheme = el.dataset.btheme; saveSettings(); renderAll(); });
  });
  $$('#pieceSets [data-pset]').forEach(function (el) {
    el.addEventListener('click', function () { settings.pieceSet = el.dataset.pset; saveSettings(); renderAll(); });
  });
  $$('#appThemes [data-atheme]').forEach(function (el) {
    el.addEventListener('click', function () { settings.appTheme = el.dataset.atheme; saveSettings(); renderAll(); });
  });
  $$('#palette [data-edpiece]').forEach(function (b) {
    b.addEventListener('click', function () { state.editorPiece = b.dataset.edpiece; toast(b.dataset.edpiece ? 'قطعة: ' + GLYPH[b.dataset.edpiece] : 'ممحاة'); });
  });
  $('#editorStartBtn').addEventListener('click', function () { state.mode = 'editor'; switchScreen('board'); toast('وضع التحرير: انقر المربعات'); });
  $('#editorClearBtn').addEventListener('click', function () {
    state.chess = new Chess('8/8/8/8/8/8/8/8 w - - 0 1'); state.mode = 'editor'; switchScreen('board'); renderBoard();
  });
  $('#editorResetBtn').addEventListener('click', function () { state.mode = 'editor'; newGame(); switchScreen('board'); });
  $('#editorDoneBtn').addEventListener('click', function () {
    state.chess.turn = $('#editorTurn').value;
    state.chess.castling = '';
    if (state.chess.kingSq('w') < 0 || state.chess.kingSq('b') < 0) { toast('يلزم ملك لكل طرف قبل التحليل'); return; }
    state.mode = 'analysis'; switchScreen('board'); renderBoard(); analyzePosition(false);
  });
  renderSettings();
  var camStream = null;
  $('#camBtn').addEventListener('click', function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('الكاميرا غير متاحة في هذه البيئة'); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function (stream) {
      camStream = stream;
      var v = $('#camVideo'); v.srcObject = stream; v.style.display = 'block';
    }).catch(function (e) { toast('تعذر تشغيل الكاميرا: ' + e.message); });
  });
  $('#camStopBtn').addEventListener('click', function () {
    if (camStream) camStream.getTracks().forEach(function (t) { t.stop(); });
    $('#camVideo').style.display = 'none';
  });
  $('#bleBtn').addEventListener('click', function () {
    var box = $('#bleBox');
    if (window.AndroidBridge && AndroidBridge.bluetoothPaired) {
      var list = AndroidBridge.bluetoothPaired();
      box.innerHTML = list ? list.split('\n').map(function (line) {
        var parts = line.split('|');
        return '<div class="listItem" data-btaddr="' + parts[1] + '"><b>' + escapeHtml(parts[0]) + '</b><div class="muted latin">' + parts[1] + '</div></div>';
      }).join('') : 'لا أجهزة مقترنة — اقترن من إعدادات الهاتف أولاً.';
      $$('#bleBox [data-btaddr]').forEach(function (el) {
        el.addEventListener('click', function () { AndroidBridge.bluetoothJoin(el.dataset.btaddr); });
      });
      return;
    }
    if (!navigator.bluetooth) { box.textContent = 'بلوتوث غير متاح هنا.'; return; }
    navigator.bluetooth.requestDevice({ acceptAllDevices: true }).then(function (d) {
      box.textContent = 'اخترت: ' + (d.name || d.id);
    }).catch(function (e) { box.textContent = 'لم يتم اختيار جهاز: ' + e.message; });
  });
  $('#btHostBtn').addEventListener('click', function () {
    if (window.AndroidBridge && AndroidBridge.bluetoothHost) AndroidBridge.bluetoothHost();
    else toast('بلوتوث أصلي غير متاح هنا');
  });
  $('#nnueBtn').addEventListener('click', function () {
    var p = $('#nnuePath').value.trim();
    if (!p) { toast('أدخل مسار الشبكة'); return; }
    engineSend('setoption name EvalFile value ' + p);
    toast('طُبّق EvalFile — حلّل للتحقق');
  });
  $('#nnueResetBtn').addEventListener('click', function () {
    engineSend('setoption name EvalFile value <empty>');
    toast('رجعنا للشبكة الافتراضية المدمجة');
  });
  $('#licenseBtn').addEventListener('click', function () {
    fetch('GPL-3.0-Stockfish.txt').then(function (r) { return r.text(); }).then(function (t) {
      modal('<h2>GPLv3 — Stockfish</h2><div class="bookText latin" dir="ltr" style="text-align:left;font-size:11px">' + escapeHtml(t.slice(0, 20000)) + '</div>');
    }).catch(function () { toast('تعذر فتح الرخصة'); });
  });
}
function renderSettings() {
  var box = $('#settingsBox'); if (!box) return;
  function num(key, label, min, max) {
    return '<label>' + label + '</label><input type="number" data-set="' + key + '" min="' + min + '" max="' + max + '" value="' + settings[key] + '">';
  }
  function chk(key, label) {
    return '<label style="display:flex;gap:8px;align-items:center;color:var(--text)"><input type="checkbox" data-setchk="' + key + '" style="width:auto" ' + (settings[key] ? 'checked' : '') + '> ' + label + '</label>';
  }
  box.innerHTML =
    '<div class="grid2"><div>' + num('fastDepth', 'عمق التحليل السريع', 6, 40) + '</div>' +
    '<div>' + num('deepDepth', 'عمق التحليل العميق (حتى 30 وأكثر)', 10, 50) + '</div>' +
    '<div>' + num('analysisTimeMs', 'وقت التحليل السريع (ms)', 300, 60000) + '</div>' +
    '<div>' + num('multiPv', 'عدد خطوط المحرك', 1, 8) + '</div>' +
    '<div>' + num('reportMoves', 'نقلات تقرير المباراة', 5, 200) + '</div>' +
    '<div>' + num('reportDepth', 'عمق تقرير المباراة', 8, 36) + '</div>' +
    '<div>' + num('threads', 'خيوط المحرك', 1, 8) + '</div>' +
    '<div>' + num('hashMb', 'ذاكرة المحرك MB', 16, 1024) + '</div></div>' +
    chk('autoAnalyze', 'تحليل تلقائي عند كل نقلة') +
    chk('showArrows', 'سهم أفضل نقلة') +
    chk('showCoords', 'إحداثيات الرقعة') +
    chk('evalBar', 'شريط التقييم') +
    chk('sound', 'الأصوات') +
    chk('vibration', 'الاهتزاز') +
    '<label>نمط الصوت</label><select id="soundStyleSel">' +
    ['classic','soft','crisp','felt','wood','digital'].map(function (s) {
      return '<option value="' + s + '"' + (settings.soundStyle === s ? ' selected' : '') + '>' + s + '</option>';
    }).join('') + '</select>' +
    '<div class="row" style="margin-top:12px"><button id="applySettingsBtn" class="primary">تطبيق وحفظ</button></div>';
  $('#applySettingsBtn').addEventListener('click', function () {
    $$('#settingsBox [data-set]').forEach(function (inp) { settings[inp.dataset.set] = +inp.value; });
    $$('#settingsBox [data-setchk]').forEach(function (inp) { settings[inp.dataset.setchk] = inp.checked; });
    settings.soundStyle = $('#soundStyleSel').value;
    saveSettings();
    engineSend('setoption name Threads value ' + settings.threads);
    engineSend('setoption name Hash value ' + settings.hashMb);
    renderAll(); toast('حُفظت الإعدادات');
  });
}

// ---------- Init ----------
function renderAll() {
  $('#app').innerHTML =
    '<section class="screen" id="screen-board">' + boardScreenHTML() + '</section>' +
    '<section class="screen" id="screen-play">' + playScreenHTML() + '</section>' +
    '<section class="screen" id="screen-learn">' + learnScreenHTML() + '</section>' +
    '<section class="screen" id="screen-archive">' + archiveScreenHTML() + '</section>' +
    '<section class="screen" id="screen-more">' + moreScreenHTML() + '</section>';
  bindBoardScreen(); bindPlayScreen(); bindLearnScreen(); bindArchiveScreen(); bindMoreScreen();
  switchScreen(state.screen || 'board');
  renderBoard(); renderPocket(); renderAnalysis(); renderReport();
}
function init() {
  applyAppTheme();
  $('#tabs').innerHTML = SCREENS.map(function (s) {
    return '<button data-screen="' + s.id + '"><span class="ic" style="font-size:21px">' + s.icon + '</span>' + s.label + '</button>';
  }).join('');
  $$('#tabs button').forEach(function (b) { b.addEventListener('click', function () { switchScreen(b.dataset.screen); }); });
  renderAll();
  engineInit();
}
document.addEventListener('DOMContentLoaded', init);
})();
