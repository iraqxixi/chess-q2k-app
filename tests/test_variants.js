// Tests for assets/variants.js + assets/books.js
const zlib = require('zlib');
const { Chess, parseSq } = require('../assets/chess.js');
const V = require('../assets/variants.js');
const B = require('../assets/books.js');

let fails = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + ' got=' + JSON.stringify(got) +
              (ok ? '' : ' want=' + JSON.stringify(want)));
  if (!ok) fails++;
}
function ok(name, cond, extra) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (extra !== undefined ? ' ' + extra : ''));
  if (!cond) fails++;
}
const at = (board, sq) => board[parseSq(sq)];

// ---------- VARIANTS list ----------
eq('variant ids', V.VARIANTS.map(v => v.id),
   ['standard', 'chess960', 'atomic', 'crazyhouse', 'horde', 'kingofthehill',
    'racingkings', 'threecheck', 'antichess']);
ok('every variant has Arabic name/desc and parseable startFen',
   V.VARIANTS.every(v => v.nameAr && v.descAr && new Chess(v.startFen).fen()));

// ---------- Chess960 ----------
function legal960(fen) {
  const rows = fen.split(' ')[0].split('/');
  if (rows.length !== 8 || rows[1] !== 'pppppppp' || rows[6] !== 'PPPPPPPP') return false;
  const back = rows[7];
  if (back.length !== 8) return false;
  if (back.split('').sort().join('') !== 'BBKNNQRR') return false;
  if (rows[0] !== back.toLowerCase()) return false;
  const bishops = [...back].map((p, i) => p === 'B' ? i : -1).filter(i => i >= 0);
  if (bishops[0] % 2 === bishops[1] % 2) return false; // opposite colours
  const rooks = [...back].map((p, i) => p === 'R' ? i : -1).filter(i => i >= 0);
  const king = back.indexOf('K');
  return rooks[0] < king && king < rooks[1]; // king between rooks
}
[0, 1, 42, 518, 959, 12345, 'hadi', 'بذرة عربية'].forEach(seed => {
  const fen = V.chess960Fen(seed);
  ok('960 legal for seed ' + JSON.stringify(seed), legal960(fen), fen);
});
eq('960 index 518 is standard', V.chess960Fen(518),
   'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
eq('960 string seed deterministic', V.chess960Fen('hadi'), V.chess960Fen('hadi'));
{
  const seen = new Set();
  let allLegal = true;
  for (let i = 0; i < 960; i++) {
    const fen = V.chess960Fen(i);
    if (!legal960(fen)) allLegal = false;
    seen.add(fen.split(' ')[0].split('/')[7]);
  }
  ok('all 960 indices legal', allLegal);
  eq('all 960 arrangements unique', seen.size, 960);
}

// ---------- Atomic explosion ----------
{
  const chess = new Chess('4k3/8/2Rb4/2Nqr3/2p1P3/8/8/4K3 w - - 0 1');
  const before = chess.board.slice();
  const r = V.applyVariantEffects('atomic', chess.board, 'e4d5'); // Pawn takes queen
  eq('atomic input board untouched (pure)', chess.board, before);
  eq('atomic capture square empty', at(r.board, 'd5'), null);
  eq('atomic neighbours removed', ['c6', 'd6', 'c5', 'e5'].map(s => at(r.board, s)),
     [null, null, null, null]);
  eq('atomic neighbouring pawn survives', at(r.board, 'c4'), 'p');
  eq('atomic origin empty', at(r.board, 'e4'), null);
  eq('atomic captured set', r.captured.slice().sort(), ['N', 'R', 'b', 'q', 'r']);
  eq('atomic no king exploded', r.kingExploded, null);

  const quiet = V.applyVariantEffects('atomic', new Chess().board, 'e2e4');
  eq('atomic quiet move just moves', [at(quiet.board, 'e4'), quiet.exploded], ['P', []]);

  const kc = new Chess('4k3/3q4/8/8/8/8/8/3RK3 w - - 0 1');
  const kr = V.applyVariantEffects('atomic', kc.board, 'd1d7'); // Rook takes queen next to king
  eq('atomic king exploded', kr.kingExploded, 'b');
  const st = V.variantStatus('atomic', { board: kr.board, turn: 'b' });
  eq('atomic status winner', [st.over, st.winner, st.result], [true, 'w', '1-0']);
}

// ---------- Crazyhouse pocket + drop ----------
{
  const chess = new Chess('4k3/8/8/3p4/4Q3/8/8/4K3 w - - 0 1');
  const before = chess.board.slice();
  const r = V.applyVariantEffects('crazyhouse', chess.board,
    { from: 'e4', to: 'd5', pocket: { w: ['N'], b: [] } });
  eq('crazyhouse input untouched', chess.board, before);
  eq('crazyhouse queen lands', at(r.board, 'd5'), 'Q');
  eq('crazyhouse captured pawn to pocket', r.pocket, { w: ['N', 'P'], b: [] });

  const promo = V.applyVariantEffects('crazyhouse',
    new Chess('4k3/8/8/3q4/4P3/8/8/4K3 w - - 0 1').board,
    { from: 'e4', to: 'd5', capturedPromoted: true });
  eq('crazyhouse promoted piece returns as pawn', promo.pocket.w, ['P']);

  const drop = V.applyVariantEffects('crazyhouse', r.board,
    { drop: 'N', to: 'f3', color: 'w', pocket: r.pocket });
  eq('crazyhouse drop lands', at(drop.board, 'f3'), 'N');
  eq('crazyhouse drop consumes pocket', drop.pocket, { w: ['P'], b: [] });
  const dropUci = V.applyVariantEffects('crazyhouse', r.board,
    { drop: 'p', to: 'a6', color: 'b', pocket: { w: [], b: ['p'] } });
  eq('crazyhouse black drop', [at(dropUci.board, 'a6'), dropUci.pocket.b], ['p', []]);
}

// ---------- variantStatus win conditions ----------
{
  let st = V.variantStatus('kingofthehill', new Chess('4k3/8/8/8/4K3/8/8/8 w - - 0 1'));
  eq('KOTH white king centre wins', [st.over, st.winner], [true, 'w']);
  st = V.variantStatus('kingofthehill', new Chess('8/8/8/3k4/8/8/8/4K3 b - - 0 1'));
  eq('KOTH black king centre wins', [st.over, st.winner], [true, 'b']);
  st = V.variantStatus('kingofthehill', new Chess());
  eq('KOTH start playing', [st.over, st.winner], [false, null]);

  // Racing Kings: white reached, black to move still has the drawing chance
  st = V.variantStatus('racingkings', new Chess('K7/8/8/8/8/8/7k/8 b - - 0 1'));
  eq('RK white reached, black chance', [st.over, st.reason], [false, 'white-reached-black-chance']);
  st = V.variantStatus('racingkings', new Chess('K7/8/8/8/8/8/7k/8 w - - 0 1'));
  eq('RK white reached, black failed', [st.over, st.winner], [true, 'w']);
  st = V.variantStatus('racingkings', new Chess('K6k/8/8/8/8/8/8/8 w - - 0 1'));
  eq('RK both reached draw', [st.over, st.winner, st.result], [true, 'draw', '1/2-1/2']);
  st = V.variantStatus('racingkings', new Chess('7k/8/8/8/8/8/8/K7 w - - 0 1'));
  eq('RK black reached wins', [st.over, st.winner], [true, 'b']);

  st = V.variantStatus('threecheck', new Chess(), { checks: { w: 3, b: 1 } });
  eq('three-check white wins', [st.over, st.winner, st.checks.w], [true, 'w', 3]);
  st = V.variantStatus('threecheck', new Chess(), { checks: { w: 2, b: 2 } });
  eq('three-check 2-2 playing', st.over, false);

  st = V.variantStatus('antichess', new Chess('4k3/8/8/8/8/8/8/8 b - - 0 1'));
  eq('antichess lost all pieces wins (white)', [st.over, st.winner], [true, 'w']);
  st = V.variantStatus('antichess', new Chess('8/8/8/8/8/p7/P7/8 w - - 0 1'));
  eq('antichess no moves wins', [st.over, st.winner, st.reason], [true, 'w', 'no-moves']);
  st = V.variantStatus('antichess', new Chess(V.variantById('antichess').startFen));
  eq('antichess start playing', st.over, false);

  st = V.variantStatus('horde', new Chess('4k3/8/8/8/8/8/8/8 b - - 0 1'));
  eq('horde wiped out, black wins', [st.over, st.winner, st.reason], [true, 'b', 'horde-wiped-out']);
  st = V.variantStatus('horde', new Chess(V.variantById('horde').startFen));
  eq('horde start playing', st.over, false);

  const mate = new Chess();
  ['f2f3', 'e7e5', 'g2g4', 'd8h4'].forEach(u => mate.makeMove(mate.uciToMove(u)));
  st = V.variantStatus('standard', mate);
  eq('standard checkmate', [st.over, st.winner, st.reason], [true, 'b', 'checkmate']);
}

// ---------- simple engine ----------
{
  const c = new Chess();
  const fenBefore = c.fen();
  const mv = V.simpleEngineMove(c, 2);
  const legalUcis = c.legalMoves().map(m => c.moveToUci(m));
  ok('engine startpos move legal', legalUcis.includes(mv), mv);
  eq('engine leaves position unchanged', c.fen(), fenBefore);

  const free = new Chess('4k3/8/8/3q4/4P3/8/8/4K3 w - - 0 1');
  eq('engine takes free queen', V.simpleEngineMove(free, 2), 'e4d5');

  const mate1 = new Chess('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
  eq('engine finds mate in 1', V.simpleEngineMove(mate1, 2), 'a1a8');

  const stale = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  eq('engine no legal move -> null', V.simpleEngineMove(stale, 2), null);
}

// ---------- books: FEN extraction ----------
{
  const text = [
    'Position after 12 moves: r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3 and White to play.',
    'Diagram 4: 8/8/4k3/8/8/3NK3/8/8 (board only, no side given)',
    'Duplicate: r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
    'Not a FEN (rank sums wrong): 9/9/9/9/9/9/9/9 and 3/3/3/3/3/3/3/3',
    'Arabic text حول الوضعية: 4k3/8/8/8/8/8/8/4K3 b - - 0 1 انتهى'
  ].join('\n');
  eq('findFensInText', B.findFensInText(text), [
    'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
    '8/8/4k3/8/8/3NK3/8/8 w - - 0 1',
    '4k3/8/8/8/8/8/8/4K3 b - - 0 1'
  ]);
  eq('findFensInText empty', B.findFensInText('no positions here'), []);
}

// ---------- books: EPUB (stored + deflate, spine order) ----------
function buildZip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const stored = e.method === 8 ? zlib.deflateRawSync(data) : data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(e.method || 0, 8);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, stored);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(e.method || 0, 10);
    central.writeUInt32LE(stored.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + stored.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

async function bookTests() {
  const epub = buildZip([
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml',
      data: '<?xml version="1.0"?><container><rootfiles>' +
            '<rootfile full-path="OEBPS/content.opf"/></rootfiles></container>' },
    { name: 'OEBPS/content.opf',
      data: '<package><manifest>' +
            '<item id="c2" href="ch2.xhtml"/><item id="c1" href="ch1.xhtml"/>' +
            '</manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>' },
    { name: 'OEBPS/ch2.xhtml', method: 8,
      data: '<html><head><title>x</title><style>p{}</style></head><body>' +
            '<p>Second &amp; last: 4k3/8/8/8/8/8/8/4K3 b - - 0 1</p></body></html>' },
    { name: 'OEBPS/ch1.xhtml',
      data: '<html><body><h1>Chapter One</h1><p>Hello &lt;chess&gt; world</p></body></html>' }
  ]);
  const r = await B.extractEpubText(
    epub.buffer.slice(epub.byteOffset, epub.byteOffset + epub.byteLength));
  eq('epub spine order', r.files, ['OEBPS/ch1.xhtml', 'OEBPS/ch2.xhtml']);
  ok('epub text chapter 1 first, entities decoded',
     r.text.indexOf('Chapter One') >= 0 &&
     r.text.indexOf('Hello <chess> world') > r.text.indexOf('Chapter One') &&
     r.text.indexOf('Second & last') > r.text.indexOf('Hello'), JSON.stringify(r.text));
  eq('epub FEN found in extracted text', B.findFensInText(r.text),
     ['4k3/8/8/8/8/8/8/4K3 b - - 0 1']);

  // ---------- books: PDF (plain + Flate streams) ----------
  const plain = 'BT /F1 12 Tf (Hello PDF) Tj T* (4k3/8/8/8/8/8/8/4K3 w - - 0 1) Tj ET';
  const flated = zlib.deflateSync(Buffer.from('BT [(Flate) -300 (works)] TJ ET'));
  const pdf = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj<</Length ' + plain.length + '>>stream\n' + plain +
                '\nendstream endobj\n2 0 obj<</Filter/FlateDecode/Length ' +
                flated.length + '>>stream\n'),
    flated,
    Buffer.from('\nendstream endobj\ntrailer<</Root 1 0 R>>\n%%EOF')
  ]);
  const pr = await B.extractPdfText(
    pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength));
  ok('pdf plain+flate text', pr.text.includes('Hello PDF') && pr.text.includes('Flate works'),
     JSON.stringify(pr.text));
  eq('pdf FEN found', B.findFensInText(pr.text), ['4k3/8/8/8/8/8/8/4K3 w - - 0 1']);
  eq('pdf no warning on success', pr.warning, null);

  const scanned = Buffer.from('%PDF-1.4\n1 0 obj<</Subtype/Image>>stream\n\x00\x01\x02\nendstream endobj\n%%EOF');
  const sr = await B.extractPdfText(
    scanned.buffer.slice(scanned.byteOffset, scanned.byteOffset + scanned.byteLength));
  eq('pdf scanned-like: empty text', sr.text, '');
  ok('pdf scanned-like: Arabic warning', /OCR|ممسوح/.test(sr.warning || ''), sr.warning);

  // ---------- books: OCR interface without Tesseract ----------
  const ocr = await B.ocrImage(new Uint8Array([1, 2, 3]));
  eq('ocr without Tesseract: empty text', ocr.text, '');
  ok('ocr without Tesseract: clear Arabic error',
     /غير مدمج/.test(ocr.error || '') && /Tesseract/.test(ocr.error || ''), ocr.error);
}

bookTests().then(() => {
  console.log(fails ? ('FAILURES: ' + fails) : 'ALL TESTS PASSED');
  process.exit(fails ? 1 : 0);
}).catch(e => {
  console.log('FAIL bookTests threw: ' + (e && e.stack || e));
  process.exit(1);
});
