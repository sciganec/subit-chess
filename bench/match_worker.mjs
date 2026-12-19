// Child process for `match.mjs --workers N`: plays the games it is told to, one index at a time.
import { makeGameRunner } from './match.mjs';
let run = null;
process.on('message', (m) => {
  try {
    if (m.init) { run = makeGameRunner(m.init); return; }
    const game = run(m.i);
    process.send({ i: m.i, game });
  } catch (e) { process.send({ error: String((e && e.stack) || e) }); }
});
