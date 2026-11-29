import fs from 'fs';
import { execFileSync } from 'child_process';
import path from 'path';

const cwd = path.resolve(process.cwd());
const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
const node = process.version;
const date = new Date().toISOString();
const scripts = ['results/scfa_prospect_check.mjs', 'results/scfa_prospect_proxy1.mjs', 'results/scfa_prospect_proxy2.mjs'];

function run(script) {
  const out = execFileSync(process.execPath, [script], { cwd, encoding: 'utf8', timeout: 120000 });
  const lines = out.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const jsonLines = [];
  for (const l of lines) { try { jsonLines.push(JSON.parse(l)); } catch {} }
  return { script, exitCode: 0, lines, json: jsonLines };
}

const results = {};
for (const s of scripts) results[s] = run(s);

const check = results['results/scfa_prospect_check.mjs'].json;
const proxy1 = results['results/scfa_prospect_proxy1.mjs'].json;
const proxy1Summary = proxy1.find(x => x && typeof x.n === 'number');
const proxy1Details = proxy1.filter(x => x && x.id);
const proxy2 = results['results/scfa_prospect_proxy2.mjs'].json;
const proxy2Summary = proxy2.find(x => x && x.summary)?.summary;
const proxy2Details = proxy2.filter(x => x && x.name);

const report = {
  kind: 'scfa_prospect_readonly_report',
  nonBinding: true,
  noEngineBehaviorChange: true,
  noStrengthClaim: true,
  provenance: {
    head,
    date,
    node,
    cwd,
    scripts,
    command: 'node results/scfa_prospect_report.mjs',
  },
  datasets: {
    check: {
      script: 'results/scfa_prospect_check.mjs',
      fenCount: check.length,
      fens: check.map(x => x.name),
    },
    proxy1: {
      script: 'results/scfa_prospect_proxy1.mjs',
      fenSource: 'bench/fens/openings.epd',
      fenCount: proxy1Summary?.n ?? proxy1Details.length,
      summary: proxy1Summary || null,
    },
    proxy2: {
      script: 'results/scfa_prospect_proxy2.mjs',
      fenCount: proxy2Summary?.n ?? proxy2Details.length,
      summary: proxy2Summary || null,
      cases: proxy2Details.map(x => x.name),
    },
  },
  results,
  notes: [
    'Read-only prospect instrumentation; not a strength claim.',
    'SCFA docs/specs remain research-only and non-binding.',
    'Any behavior-changing SCFA step requires narrow ADR, default-off, budget fairness, pre-registered A/B, and ADR 0016/0019/0020/0021/0022/0023 compliance.',
  ],
};

fs.writeFileSync('results/scfa_prospect_report.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ok: true, out: 'results/scfa_prospect_report.json', head, date, node }));
