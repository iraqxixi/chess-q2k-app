// UCI protocol test against the Linux Stockfish 19 binary (same protocol the
// Android bridge speaks to the arm64 build).
const { spawn } = require('child_process');
const path = process.env.HOME + '/workspace/chess-analysis/stockfish/stockfish-linux-x86-64-universal';
const engine = spawn(path);
let buf = '', name = '', best = null, lines = {};
const timer = setTimeout(() => { console.log('FAIL timeout'); engine.kill(); process.exit(1); }, 60000);
engine.stdout.on('data', d => {
  buf += d;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1);
    if (line.startsWith('id name ')) name = line.slice(8);
    if (line === 'uciok') {
      engine.stdin.write('setoption name MultiPV value 3\n');
      engine.stdin.write('position fen rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2\n');
      engine.stdin.write('go depth 14\n');
    }
    if (line.startsWith('info ') && line.includes(' pv ')) {
      const depth = +(line.match(/depth (\d+)/) || [])[1] || 0;
      const multipv = +(line.match(/multipv (\d+)/) || [])[1] || 1;
      const cp = line.match(/score cp (-?\d+)/);
      lines[multipv] = { depth, cp: cp ? +cp[1] : null, pv: line.split(' pv ')[1].trim().split(/\s+/) };
    }
    if (line.startsWith('bestmove')) {
      best = line.split(/\s+/)[1];
      clearTimeout(timer);
      console.log('engine name:', name);
      console.log('bestmove:', best);
      console.log('multipv lines:', Object.keys(lines).length, 'depth:', lines[1] && lines[1].depth, 'cp:', lines[1] && lines[1].cp);
      const ok = /Stockfish 19/.test(name) && /^[a-h][1-8][a-h][1-8]/.test(best) && Object.keys(lines).length === 3;
      console.log(ok ? 'UCI TEST PASSED' : 'UCI TEST FAILED');
      engine.stdin.write('quit\n');
      process.exit(ok ? 0 : 1);
    }
  }
});
engine.stdin.write('uci\n');
