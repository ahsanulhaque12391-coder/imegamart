// One line per browser test, and the first lines of the reason for each that failed.
import { readFileSync } from 'node:fs';
const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const strip = (s) => String(s ?? '').replace(/\u001b\[[0-9;]*m/g, '');
const walk = (suite, path) => {
  for (const s of suite.suites ?? []) walk(s, [...path, s.title]);
  for (const spec of suite.specs ?? []) for (const t of spec.tests) {
    const r = t.results.at(-1);
    console.log(`${t.status === 'expected' ? 'ok  ' : t.status === 'skipped' ? 'skip' : 'FAIL'} ${spec.file}:${spec.line} ${[...path, spec.title].slice(1).join(' > ')}`);
    if (t.status === 'unexpected') console.log(strip(r?.error?.message).split('\n').filter(Boolean).slice(0, 14).map((l) => `       ${l.slice(0, 200)}`).join('\n') + `\n       at ${r?.error?.location ? `${r.error.location.file.split('/').pop()}:${r.error.location.line}` : '?'}`);
  }
};
console.log(JSON.stringify(report.stats));
for (const s of report.suites) walk(s, [s.title]);
