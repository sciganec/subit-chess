/**
 * Regression guard (ROADMAP R0): the engine must still solve the proved forced-mate suite.
 * 120 python-chess-proved positions (mate in 1/2/3); baseline 117/120 at depth <= 10. The bar is 95 %, i.e. a
 * pruning change that hides mates (as null-move can) fails here instead of in a match nobody runs.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const r = spawnSync(process.execPath, [path.join(root, 'bench', 'epd_check.mjs'), path.join(root, 'bench', 'fens', 'mates.epd'), '--max-depth', '10', '--min', '0.95'], { encoding: 'utf8' });
const line = (r.stdout.match(/epd_check .*solved.*/) || [''])[0];
console.log(`${r.status === 0 ? 'ok  ' : 'FAIL'}  mate suite solved >= 95 %  ${line}`);
console.log(r.status === 0 ? '\nMATES GUARD OK' : '\nMATES GUARD FAILED\n' + r.stdout.slice(-600));
process.exit(r.status === 0 ? 0 : 1);
