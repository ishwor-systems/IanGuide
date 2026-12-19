import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { arch, cpus, platform, totalmem } from 'node:os';
import { manuals } from '../assistant.mjs';

const root = new URL('../public/', import.meta.url);
const tests = JSON.parse(await readFile(new URL('cases.json', root), 'utf8'));
const base = 'http://127.0.0.1:' + (process.env.PORT || 4173);
const answerFields = ['cause', 'remedy', 'next_action', 'safety_warnings'];
const reports = [];
for (const item of tests) {
  const start = performance.now();
  let data;
  let pass;
  try {
    const image = await readFile(new URL(item.photo.slice(1), root));
    const response = await fetch(base + '/api/v1/assist', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inquiry: item.inquiry, image_base64: image.toString('base64') }),
      signal: AbortSignal.timeout(900_000)
    });
    data = await response.json();
    const responseKeys = Object.keys(data).sort().join(',') === 'answer,sources,status';
    const manual = manuals.find(entry => entry.id === item.manual);
    const page = manual?.sections.find(entry => entry.page === item.page);
    const source = data.sources?.[0];
    if (item.manual) {
      pass = response.ok && responseKeys && data.status === 'ok' &&
        data.sources?.length === 1 && source.manual_id === item.manual &&
        source.page === item.page && source.section === page?.section &&
        typeof data.answer === 'string' && answerFields.every(field => data.answer.includes(page[field] + ' [1]') &&
          source.excerpt?.includes(page[field]));
    } else {
      pass = response.ok && responseKeys && data.status === 'needs_clarification' &&
        data.sources?.length === 0 && typeof data.answer === 'string' && Boolean(data.answer.trim());
    }
  } catch (error) {
    data = { status: 'error', message: error.message };
    pass = false;
  }
  reports.push({ case_id: item.id, expected_manual: item.manual, expected_page: item.page, pass,
    elapsed_ms: Math.round(performance.now() - start), response: data });
  const outcome = data.sources?.[0]
    ? data.sources[0].manual_id + ' p.' + data.sources[0].page
    : data.message || data.status;
  console.log((pass ? 'PASS ' : 'FAIL ') + item.id + ' — ' + outcome);
}
const passed = reports.filter(report => report.pass).length;
const environment = {
  os: platform(),
  architecture: arch(),
  cpu: cpus()[0]?.model,
  ram_gib: Math.round(totalmem() / 2 ** 30),
  node: process.version
};
await writeFile(new URL('../evaluation.json', import.meta.url),
  JSON.stringify({ ran_at: new Date().toISOString(), environment, passed, total: tests.length, reports }, null, 2) + '\n');
console.log(passed + '/' + tests.length + ' passed. Results written to evaluation.json.');
process.exitCode = passed !== tests.length ? 1 : 0;

