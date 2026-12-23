/**
 * Run every end-to-end suite one after another and print a summary.
 *
 *   node tests/e2e/run-all.mjs              # smoke (needs a build in dist/) + all QA suites
 *   node tests/e2e/run-all.mjs qa-d qa-l    # only suites whose file name contains one of these
 *
 * Each suite starts and stops its own server (see the qa-*-lib.mjs files for ports; set
 * QA_PORT to move one). The Claude API is mocked throughout, so no key is needed.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const filters = process.argv.slice(2);

const suites = readdirSync(HERE)
  .filter((f) => f.endsWith('.e2e.mjs') && !f.includes('explore'))
  .filter((f) => f !== 'smoke.e2e.mjs' || existsSync(join(ROOT, 'dist/index.html')))
  .filter((f) => f !== 'claude.e2e.mjs' || existsSync(join(ROOT, 'dist-claude/index.html')))
  .filter((f) => !filters.length || filters.some((s) => f.includes(s)))
  .sort((a, b) => (a === 'smoke.e2e.mjs' ? -1 : b === 'smoke.e2e.mjs' ? 1 : a.localeCompare(b)));

if (!existsSync(join(ROOT, 'dist/index.html')) && (!filters.length || filters.some((s) => 'smoke'.includes(s))))
  console.log('Skipping smoke.e2e.mjs: run `npm run build` first.\n');

const results = [];
for (const file of suites) {
  const started = Date.now();
  process.stdout.write(`\n▶ ${file}\n`);
  const code = await new Promise((done) => {
    const child = spawn(process.execPath, [join(HERE, file)], { cwd: ROOT, stdio: 'inherit', env: process.env });
    const timer = setTimeout(() => child.kill('SIGTERM'), 20 * 60_000);
    child.on('exit', (c) => {
      clearTimeout(timer);
      done(c ?? 1);
    });
  });
  results.push({ file, ok: code === 0, secs: Math.round((Date.now() - started) / 1000) });
}

console.log('\nSummary');
for (const r of results) console.log(`  ${r.ok ? '✓' : '✗'} ${r.file} (${r.secs}s)`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} suites passed`);
process.exit(failed ? 1 : 0);
