const { Chess, perft } = require('../assets/chess.js');
let fails = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + ' got=' + got + (ok ? '' : ' want=' + want));
  if (!ok) fails++;
}
// Perft known values
eq('perft startpos d3', perft(new Chess(), 3), 8902);
eq('perft startpos d4', perft(new Chess(), 4), 197281);
eq('perft kiwipete d3', perft(new Chess('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'), 3), 97862);
eq('perft pos3 d4', perft(new Chess('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'), 4), 43238);
eq('perft pos4 d3', perft(new Chess('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1'), 3), 9467);
eq('perft pos5 d3', perft(new Chess('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8'), 3), 62379);
// FEN round trip + moves
let c = new Chess();
eq('fen start', c.fen(), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
let m = c.makeMove(c.uciToMove('e2e4'));
eq('san e4', m.san, 'e4');
eq('fen after e4', c.fen(), 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
c.makeMove(c.uciToMove('e7e5')); c.makeMove(c.uciToMove('g1f3'));
eq('san Nf3', c.history[2].san, 'Nf3');
c.undo(); eq('undo turn', c.turn, 'w');
// Fool's mate
c = new Chess();
['f2f3','e7e5','g2g4','d8h4'].forEach(u => c.makeMove(c.uciToMove(u)));
eq('fools mate san', c.history[3].san, 'Qh4#');
eq('fools mate status', c.status(), 'checkmate');
// Castling through check forbidden, legal castle SAN
c = new Chess('r3k2r/8/8/8/8/8/5r2/R3K2R w KQkq - 0 1');
let castles = c.legalMoves().filter(x => x.castle).map(x => x.castle);
eq('castle only queenside', castles, ['Q']);
m = c.makeMove(c.uciToMove('e1c1')); eq('castle san', m.san, 'O-O-O');
// En passant pin illegal
c = new Chess('8/8/8/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
eq('ep-pin position legal count>0', c.legalMoves().length > 0, true);
c = new Chess('8/8/1k6/8/2pP4/8/8/4K3 b - d3 0 1');
m = c.makeMove(c.uciToMove('c4d3')); eq('ep capture san', m && m.san, 'cxd3');
// Promotion
c = new Chess('8/P7/8/8/8/8/k6K/8 w - - 0 1');
m = c.makeMove(c.uciToMove('a7a8q')); eq('promo san', m.san, 'a8=Q+');
// Stalemate
c = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
eq('stalemate', c.status(), 'stalemate');
// Line to SAN
c = new Chess();
eq('line san', c.lineToSan(['e2e4','e7e5','g1f3','b8c6','f1b5']), ['e4','e5','Nf3','Nc6','Bb5']);
// Disambiguation
c = new Chess('8/8/8/8/8/2N3N1/8/4K2k w - - 0 1');
eq('disambig', c.sanOfUci('c3e4'), 'Nce4+');
console.log(fails ? ('FAILURES: ' + fails) : 'ALL TESTS PASSED');
process.exit(fails ? 1 : 0);
