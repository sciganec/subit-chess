// stdin reader for the UCI loop, run in a worker thread (Node only; not part of the browser bundle).
// The search runs synchronously on the main thread, so it cannot read stdin itself: this thread reads lines
// with ordinary asynchronous I/O, forwards every line to the main thread in order, and counts `stop` in a shared
// Int32 so a running search sees it at its next checkStop() and returns its best move so far.
// (Asynchronous, not readSync: a thread blocked in a read cannot be terminated, which would hang process exit.)
import { parentPort, workerData } from 'node:worker_threads';
import { fstatSync, createReadStream } from 'node:fs';
import net from 'node:net';

const flag = new Int32Array(workerData.stopBuffer);
let pending = '';
const emit = (line) => {
  const cmd = line.trim().split(/\s+/)[0];
  // only `stop` interrupts: a piped script `go depth 8` + `quit` must still finish its search
  if (cmd === 'stop') Atomics.add(flag, 0, 1);
  parentPort.postMessage(line);
  if (cmd === 'quit') {
    try { if (input) input.destroy(); } catch {}
    try { parentPort.close(); } catch {}
  }
};
const end = () => {
  if (pending) { emit(pending); pending = ''; }
  parentPort.postMessage(null);
  try { if (input) input.destroy(); } catch {}
  try { parentPort.close(); } catch {}
};

let st = null;
try { st = fstatSync(0); } catch { /* no stdin */ }
let input;

// Graceful shutdown requested by the parent UCI process.
parentPort.on('message', (message) => {
  if (message !== 'shutdown') return;
  if (input) input.destroy();
  parentPort.close();
});
if (!st) { end(); }
else {
  input = (st.isFIFO() || st.isSocket()) ? new net.Socket({ fd: 0, readable: true, writable: false }) : createReadStream(null, { fd: 0, autoClose: false });
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    pending += chunk;
    let i;
    while ((i = pending.indexOf('\n')) >= 0) { emit(pending.slice(0, i).replace(/\r$/, '')); pending = pending.slice(i + 1); }
  });
  input.on('end', end);
  input.on('error', end);
}
