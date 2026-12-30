// Tests for assets/features.js — run: node tests/test_features.js
const F = require('../assets/features.js');
const { Chess } = require('../assets/chess.js');
let fails = 0, total = 0;
function eq(name, got, want) {
  total++;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + ' got=' + JSON.stringify(got) +
    (ok ? '' : ' want=' + JSON.stringify(want)));
  if (!ok) fails++;
}
function ok(name, cond, extra) {
  total++;
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (extra !== undefined ? ' ' + extra : ''));
  if (!cond) fails++;
}
function legalLine(moves) {
  const c = new Chess();
  for (const u of moves) if (!c.makeMove(c.uciToMove(u))) return false;
  return true;
}

// ---- PGN parsing: multiple games, comments, variations, NAGs ----
const pgn = `[Event "Test"]\n[White "Hadi"]\n[Black "ASHUR_Q2K"]\n[Result "1-0"]\n[ECO "C60"]\n\n` +
  `1. e4 {best by test} e5 2. Nf3 (2. Bc4 Nf6 (2... Bc5)) Nc6 $1 3. Bb5 a6 ; spanish\n` +
  `4. Ba4 Nf6 5. O-O Be7 1-0\n\n` +
  `[Event "Second"]\n[White "A"]\n[Black "B"]\n[Result "0-1"]\n\n1.f3 e5 2. g4?? Qh4# 0-1\n`;
const games = F.parsePGN(pgn);
eq('pgn game count', games.length, 2);
eq('pgn tags white', games[0].tags.White, 'Hadi');
eq('pgn moves ignore variation/comment', games[0].moves,
  ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7']);
eq('pgn result 1', games[0].result, '1-0');
eq('pgn glued move number + glyphs stripped', games[1].moves, ['f3', 'e5', 'g4', 'Qh4#']);
eq('pgn result 2', games[1].result, '0-1');
eq('pgn empty', F.parsePGN(''), []);
eq('pgn no tags', F.parsePGN('1. d4 d5 *')[0].moves, ['d4', 'd5']);

// ---- pgnToUci ----
const conv = F.pgnToUci(games[0]);
eq('pgnToUci ok', conv.ok, true);
eq('pgnToUci uci', conv.uci,
  ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4', 'g8f6', 'e1g1', 'f8e7']);
eq('pgnToUci fens count', conv.fens.length, 11);
eq('pgnToUci start fen', conv.fens[0],
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
const bad = F.pgnToUci({ tags: {}, moves: ['e4', 'Ke7'], result: '*' });
eq('pgnToUci illegal flagged', [bad.ok, bad.failedAt], [false, 1]);
const fenGame = F.pgnToUci(F.parsePGN(
  '[FEN "8/P7/8/8/8/8/k6K/8 w - - 0 1"]\n\n1. a8=Q+ Kb3 *')[0]);
eq('pgnToUci from FEN tag', fenGame.uci, ['a7a8q', 'a2b3']);

// ---- exportPGN round-trip + annotations ----
const exported = F.exportPGN(games[0], { 0: 'بداية قوية', 8: { comment: 'تبييت آمن' } });
ok('export has tags', exported.includes('[White "Hadi"]'));
ok('export has annotation', exported.includes('{بداية قوية}') && exported.includes('{تبييت آمن}'));
const reParsed = F.parsePGN(exported);
eq('export round-trip moves', reParsed[0].moves, games[0].moves);
eq('export round-trip result', reParsed[0].result, '1-0');

// ---- classifyMove thresholds ----
eq('classify best', F.classifyMove(0).key, 'best');
eq('classify isBest', F.classifyMove(4, { isBest: true }).key, 'best');
eq('classify excellent', F.classifyMove(10).key, 'excellent');
eq('classify good', F.classifyMove(30).key, 'good');
eq('classify inaccuracy', F.classifyMove(80).key, 'inaccuracy');
eq('classify mistake', F.classifyMove(200).key, 'mistake');
eq('classify blunder', F.classifyMove(201).key, 'blunder');
eq('classify brilliant sacrifice', F.classifyMove(5, { sacrifice: true }).key, 'brilliant');
eq('classify missed mate', F.classifyMove(50, { missedMate: true }).key, 'missedWin');
eq('classify threw win', F.classifyMove(400, { cpBefore: 500, cpAfter: 20 }).key, 'missedWin');
ok('classify arabic label+icon', !!F.classifyMove(500).labelAr && !!F.classifyMove(500).icon);

// ---- winPercent / accuracy / rating ----
eq('winPercent equal', Math.round(F.winPercent(0)), 50);
ok('winPercent +300 high', F.winPercent(300) > 74 && F.winPercent(300) < 78, F.winPercent(300).toFixed(1));
ok('winPercent symmetric', Math.abs(F.winPercent(200) + F.winPercent(-200) - 100) < 0.001);
eq('winPercent mate', F.winPercent({ mate: 3 }), 100);
eq('accuracy perfect', F.accuracyFromCplosses([0, 0, 0]), 100);
eq('accuracy empty null', F.accuracyFromCplosses([]), null);
const accGood = F.accuracyFromCplosses([10, 20, 0, 30]);
const accBad = F.accuracyFromCplosses([200, 300, 150, 400]);
ok('accuracy ordering', accGood > 85 && accBad < 60 && accGood > accBad, accGood + ' vs ' + accBad);
ok('accuracy from cp pairs', F.accuracyFromCplosses([{ cpBefore: 100, cpAfter: 90 }]) > 95);
ok('rating 90% ~2200', Math.abs(F.estimatedRating(90) - 2200) <= 10, F.estimatedRating(90));
ok('rating monotonic', F.estimatedRating(95) > F.estimatedRating(80) &&
  F.estimatedRating(80) > F.estimatedRating(60));
eq('rating null accuracy', F.estimatedRating(null), null);

// ---- explainMove ----
const exBest = F.explainMove({ san: 'Nf3', bestSan: 'Nf3', cpBefore: 30, cpAfter: 30, phase: 'opening' });
ok('explain best arabic', exBest.includes('Nf3') && /الأفضل/.test(exBest) && exBest.length > 40);
const exBlunder = F.explainMove({ san: 'Qxh7', bestSan: 'O-O', cpBefore: 50, cpAfter: -600,
  hanging: 'Q', phase: 'middlegame' });
ok('explain blunder+hanging+best', /خطأ فادح/.test(exBlunder) && exBlunder.includes('الوزير') &&
  exBlunder.includes('O-O'));
const exMissed = F.explainMove({ san: 'Kh1', bestSan: 'Qg7#', missedMate: true });
ok('explain missed mate', /كش مات/.test(exMissed) && exMissed.includes('Qg7#'));
const exMate = F.explainMove({ san: 'Qh4#', mate: true, check: true });
ok('explain mate', /كش مات/.test(exMate));
const exCapture = F.explainMove({ san: 'exd5', captured: 'p', check: false, cpBefore: 0, cpAfter: -10 });
ok('explain capture', exCapture.includes('البيدق'));

// ---- makePuzzles ----
const puzzles = F.makePuzzles([
  { fen: 'fen-a w - - 0 1', bestUci: 'e2e4', playedSan: 'a3', bestSan: 'e4', cpLoss: 180 },
  { fen: 'fen-b b - - 0 1', bestUci: 'e7e5', playedSan: 'a6', cpLoss: 450 },
  { fen: 'fen-c w - - 0 1', bestUci: 'd2d4', playedSan: 'h3', cpLoss: 40 },
  { fen: 'fen-a w - - 0 1', bestUci: 'e2e4', playedSan: 'a3', cpLoss: 999 },
  { playedSan: 'x', cpLoss: 500 }
]);
eq('puzzles filtered+deduped+sorted', puzzles.map(p => p.cpLoss), [450, 180]);
eq('puzzle fields', [puzzles[0].bestUci, puzzles[0].sideToMove, puzzles[0].classification],
  ['e7e5', 'b', 'blunder']);
ok('puzzle hint arabic', puzzles[0].hintAr.includes('الأسود'));

// ---- openings / traps / bots ----
ok('openings >= 100', F.OPENINGS.length >= 100, 'count=' + F.OPENINGS.length);
ok('openings shape', F.OPENINGS.every(o => o.eco && o.nameAr && o.nameEn &&
  Array.isArray(o.moves) && o.moves.length >= 1));
const badOpenings = F.OPENINGS.filter(o => !legalLine(o.moves));
eq('openings all legal lines', badOpenings.map(o => o.eco + ' ' + o.nameEn), []);
eq('detectOpening najdorf', F.detectOpening(
  ['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3', 'a7a6', 'f1e2']).eco, 'B92');
ok('traps >= 24', F.TRAPS.length >= 24, 'count=' + F.TRAPS.length);
ok('traps shape', F.TRAPS.every(t => t.nameAr && t.ideaAr && t.moves.length >= 2));
const badTraps = F.TRAPS.filter(t => !legalLine(t.moves));
eq('traps all legal lines', badTraps.map(t => t.nameAr), []);

eq('bots count 34', F.BOTS.length, 34);
eq('bots unique ids', new Set(F.BOTS.map(b => b.id)).size, 34);
eq('bots styles split', ['attacking', 'defensive', 'balanced', 'special']
  .map(s => F.BOTS.filter(b => b.style === s).length), [10, 10, 10, 4]);
ok('bots shape', F.BOTS.every(b => b.nameAr && b.elo > 0 && b.descAr));
ok('bots elo ladder', F.BOTS.filter(b => b.style === 'balanced')
  .every((b, i, arr) => i === 0 || b.elo > arr[i - 1].elo));

// ---- tournament: round-robin ----
const rr = F.Tournament.createTournament(['أ', 'ب', 'ج', 'د'], 'round-robin');
eq('rr rounds', rr.rounds.length, 3);
eq('rr matches per round', rr.rounds[0].length, 2);
const rrPairs = new Set();
rr.rounds.flat().forEach(m => rrPairs.add([m.white, m.black].sort().join('-')));
eq('rr everyone plays everyone', rrPairs.size, 6);
F.pairRound(rr).forEach((m, i) => F.recordResult(rr, 0, i, '1-0'));
F.pairRound(rr).forEach((m, i) => F.recordResult(rr, 1, i, '1-0'));
F.pairRound(rr).forEach((m, i) => F.recordResult(rr, 2, i, '1/2-1/2'));
eq('rr finished', rr.status, 'finished');
const rrTable = F.standings(rr);
eq('rr total points', rrTable.reduce((s, p) => s + p.score, 0), 6);
eq('rr ranks', rrTable.map(p => p.rank), [1, 2, 3, 4]);
ok('rr champion set', !!rr.champion);

// ---- tournament: knockout with byes + draw advancement ----
const ko = F.createTournament(
  [{ name: 'قوي', rating: 2400 }, { name: 'متوسط', rating: 1800 }, { name: 'ضعيف', rating: 1200 }],
  'knockout');
const koR1 = F.pairRound(ko);
eq('ko first round matches', koR1.length, 2);
ok('ko top seed bye', koR1.some(m => m.result === 'bye' && m.whiteName === 'قوي'));
koR1.forEach((m, i) => { if (!m.result) F.recordResult(ko, 0, i, '1/2-1/2'); });
const koR2 = F.pairRound(ko);
eq('ko final one match', koR2.length, 1);
F.recordResult(ko, 1, 0, '0-1');
eq('ko finished', ko.status, 'finished');
ok('ko champion is final winner', ko.champion === koR2[0].black);
const before = F.standings(ko).reduce((s, p) => s + p.score, 0);
F.recordResult(ko, 1, 0, '1-0'); // duplicate must not double-count
eq('recordResult idempotent', F.standings(ko).reduce((s, p) => s + p.score, 0), before);

// ---- tournament: swiss ----
const sw = F.createTournament(['1', '2', '3', '4', '5', '6', '7', '8'], 'swiss', { rounds: 3 });
for (let r = 0; r < 3; r++) {
  const matches = F.pairRound(sw);
  eq('swiss round ' + (r + 1) + ' matches', matches.length, 4);
  matches.forEach((m, i) => F.recordResult(sw, r, i, i % 2 ? '0-1' : '1-0'));
}
eq('swiss finished', sw.status, 'finished');
const swTable = F.standings(sw);
ok('swiss leader score', swTable[0].score >= 2, 'leader=' + swTable[0].score);
ok('swiss buchholz present', swTable.every(p => typeof p.buchholz === 'number'));
// no rematches in swiss
const seenPairs = new Set(); let rematch = false;
sw.rounds.flat().forEach(m => {
  const key = [m.white, m.black].sort().join('-');
  if (seenPairs.has(key)) rematch = true;
  seenPairs.add(key);
});
eq('swiss no rematches', rematch, false);

// ---- searchArchive ----
const archive = games.concat(F.parsePGN(
  '[White "Magnus"]\n[Black "Hikaru"]\n[Result "1/2-1/2"]\n[ECO "B90"]\n\n' +
  '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 1/2-1/2'));
eq('search by player', F.searchArchive(archive, { player: 'hadi' }).length, 1);
eq('search by text', F.searchArchive(archive, 'Magnus').length, 1);
eq('search by result', F.searchArchive(archive, { result: '0-1' }).length, 1);
eq('search by eco', F.searchArchive(archive, { eco: 'b90' }).length, 1);
eq('search by white+black', F.searchArchive(archive, { white: 'Magnus', black: 'Hikaru' }).length, 1);
const afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
eq('search by fen', F.searchArchive(archive, { fen: afterE4 }).length, 2);
eq('search fen as string', F.searchArchive(archive, afterE4).length, 2);
eq('search no match', F.searchArchive(archive, 'Kasparov').length, 0);

// ---- settings ----
ok('settings deep depth >= 30', F.DEFAULT_SETTINGS.engine.deepDepth >= 30);
ok('settings fast<deep<=max', F.DEFAULT_SETTINGS.engine.fastDepth <
  F.DEFAULT_SETTINGS.engine.deepDepth &&
  F.DEFAULT_SETTINGS.engine.deepDepth <= F.DEFAULT_SETTINGS.engine.maxDepth);
ok('settings multipv/sound/theme', F.DEFAULT_SETTINGS.engine.multiPv >= 1 &&
  F.DEFAULT_SETTINGS.sound.enabled === true && !!F.DEFAULT_SETTINGS.board.theme);
const merged = F.mergeSettings({ engine: { deepDepth: 24 }, language: 'en' });
eq('mergeSettings override+keep', [merged.engine.deepDepth, merged.engine.multiPv, merged.language],
  [24, F.DEFAULT_SETTINGS.engine.multiPv, 'en']);
eq('defaults untouched by merge', F.DEFAULT_SETTINGS.engine.deepDepth >= 30, true);

console.log(fails ? ('FAILURES: ' + fails + '/' + total) : ('ALL TESTS PASSED (' + total + ')'));
process.exit(fails ? 1 : 0);
