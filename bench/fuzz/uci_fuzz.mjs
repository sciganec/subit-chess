import { spawn } from 'node:child_process';
const ENGINE = new URL('../../src/engine/index.mjs', import.meta.url).pathname;
const cases = {
  basic: ['uci', 'isready', 'ucinewgame', 'position startpos moves e2e4 e7e5', 'go depth 4', 'quit'],
  illegal_move_in_list: ['position startpos moves e2e4 e2e4 zz99', 'go depth 2', 'isready', 'quit'],
  bad_fen: ['position fen not a fen at all', 'go depth 2', 'isready', 'quit'],
  fen_two_kings: ['position fen 4k3/8/8/8/8/8/8/3KK3 w - - 0 1', 'go depth 2', 'isready', 'quit'],
  fen_no_king: ['position fen 8/8/8/8/8/8/8/8 w - - 0 1', 'go depth 2', 'isready', 'quit'],
  fen_side_in_check_other: ['position fen 4k3/4R3/8/8/8/8/8/4K3 w - - 0 1', 'go depth 2', 'isready', 'quit'],
  go_no_position: ['go depth 3', 'isready', 'quit'],
  go_movetime_tiny: ['position startpos', 'go movetime 1', 'isready', 'quit'],
  go_negative: ['position startpos', 'go depth -5', 'go movetime -100', 'go nodes -1', 'isready', 'quit'],
  go_huge: ['position startpos', 'go depth 999999999', 'stop', 'isready', 'quit'],
  go_wtime_zero: ['position startpos', 'go wtime 0 btime 0', 'isready', 'quit'],
  go_wtime_nan: ['position startpos', 'go wtime abc btime xyz winc q', 'isready', 'quit'],
  setoption_unknown: ['setoption name Nonexistent value 5', 'setoption name Hash value abc', 'setoption name Hash value -1', 'setoption name Hash value 99999999', 'isready', 'quit'],
  setoption_threads: ['setoption name Threads value 64', 'isready', 'position startpos', 'go depth 3', 'quit'],
  garbage: ['', '   ', 'foo bar baz', 'position', 'go', 'setoption', 'setoption name', 'position startpos moves', 'isready', 'quit'],
  long_line: ['position startpos moves ' + 'e2e4 '.repeat(20000), 'isready', 'quit'],
  stop_while_idle: ['stop', 'ponderhit', 'isready', 'quit'],
  eof_no_quit: ['uci', 'isready'],
};
const run = (name, lines) => new Promise((res) => {
  const t0 = Date.now(); const p = spawn('node', [ENGINE, 'uci']); let out = '', err = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
  const to = setTimeout(() => { p.kill('SIGKILL'); res({ name, status: 'HANG', ms: Date.now() - t0, out, err }); }, 25000);
  p.on('exit', (code, sig) => { clearTimeout(to); res({ name, status: code === 0 ? 'exit0' : 'exit' + code + (sig || ''), ms: Date.now() - t0, out, err }); });
  p.stdin.write(lines.join('\n') + '\n'); if (name === 'eof_no_quit') p.stdin.end();
  if (name === 'go_huge') setTimeout(() => p.stdin.write('stop\nquit\n'), 1500);
});
for (const [name, lines] of Object.entries(cases)) {
  const r = await run(name, lines);
  const best = (r.out.match(/bestmove \S+/g) || []).join(','); const readyok = (r.out.match(/readyok/g) || []).length;
  const trace = /at .*\.mjs:\d+|TypeError|RangeError|ReferenceError|Unhandled/.test(r.err + r.out);
  console.log(`${r.status.padEnd(8)} ${String(r.ms).padStart(5)}ms  ${name.padEnd(24)} readyok×${readyok} ${best} ${trace ? 'STACKTRACE: ' + (r.err + r.out).split('\n').find((l) => /Error/.test(l)) : ''}`);
}
