/**
 * Phase 6 Automated Integration Test Suite — Remaining Backend Utilities
 * Tests PDF Metadata Stripper (verifying real metadata removal), BibTeX Sanitizer
 * (duplicate key removal), Multi-Column Article De-hyphenator (TXT + PDF), and cleanup.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { closeDatabase } from '../src/db/repository.js';
import { closeJobQueue } from '../src/queue/jobQueue.js';
import { resolvePythonBin } from '../src/services/pythonRunner.js';

const execFileAsync = promisify(execFile);

async function runPyGenerate(script) {
  const { stdout } = await execFileAsync(resolvePythonBin(), ['-c', script], {
    encoding: 'buffer',
    maxBuffer: 10 * 1024 * 1024,
  });
  return Buffer.from(stdout);
}

async function runPyInspect(script, inputBuffer) {
  return new Promise((resolve, reject) => {
    const child = execFile(resolvePythonBin(), ['-c', script], (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve(JSON.parse(stdout.trim()));
    });
    child.stdin.end(inputBuffer);
  });
}

async function runJob(baseUrl, { operation, fileIds = [], options = {} }) {
  const createRes = await fetch(`${baseUrl}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation, fileIds, options }),
  });
  assert.equal(createRes.status, 202);
  const { job } = await createRes.json();

  let finalJob = job;
  for (let i = 0; i < 60; i++) {
    finalJob = (await (await fetch(`${baseUrl}/api/jobs/${job.id}`)).json()).job;
    if (finalJob.status === 'completed' || finalJob.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(finalJob.status, 'completed', `Job ${operation} failed: ${finalJob.errorMessage}`);
  const dl = await fetch(`${baseUrl}${finalJob.output.downloadUrl}`);
  assert.equal(dl.status, 200);
  return { job: finalJob, buffer: Buffer.from(await dl.arrayBuffer()) };
}

async function runTests() {
  const app = await createApp({ enableScheduler: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[test:phase6] Test server listening on ${baseUrl}`);

  const createdJobIds = [];
  let passed = 0;
  const test = async (name, fn) => {
    try {
      await fn();
      passed += 1;
      console.log(`  PASS  ${name}`);
    } catch (err) {
      console.error(`  FAIL  ${name}: ${err.message}`);
      throw err;
    }
  };

  try {
    // 1. PDF Metadata Stripper
    const pdfWithMeta = await runPyGenerate(`
import sys, pymupdf as fitz
doc = fitz.open()
doc.new_page().insert_text((72, 100), "Confidential doc")
doc.set_metadata({"title": "Secret Contract", "author": "Jane Doe", "creator": "InternalApp"})
sys.stdout.buffer.write(doc.tobytes())
`);

    const form = new FormData();
    form.append('files', new Blob([pdfWithMeta], { type: 'application/pdf' }), 'secret.pdf');
    const uploadRes = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
    assert.equal(uploadRes.status, 201);
    const pdfFile = (await uploadRes.json()).files[0];

    await test('1. PDF Metadata Stripper clears Title, Author, and Creator', async () => {
      const { job, buffer } = await runJob(baseUrl, {
        operation: 'pdf-metadata-inspector',
        fileIds: [pdfFile.id],
      });
      createdJobIds.push(job.id);
      const afterMeta = await runPyInspect(
        `
import sys, json, pymupdf as fitz
doc = fitz.open(stream=sys.stdin.buffer.read(), filetype="pdf")
print(json.dumps(doc.metadata or {}))
`,
        buffer
      );
      assert.equal(afterMeta.title || '', '');
      assert.equal(afterMeta.author || '', '');
      assert.equal(afterMeta.creator || '', '');
    });

    // 2. BibTeX Sanitizer
    await test('2. BibTeX Sanitizer deduplicates citation keys and normalizes syntax', async () => {
      const rawBib = `@Article{doe2025,\n  author = {Doe, Jane},\n  title = {File Pipelines},\n  year = {2025},\n}\n\n@article{doe2025,\n  author = {Doe, Jane},\n  title = {Duplicate},\n  year = {2025},\n}\n\n@INPROCEEDINGS{lee2024,\n  author = {Lee, Sam},\n  year = {2024},\n}`;
      const { job, buffer } = await runJob(baseUrl, {
        operation: 'bibtex-sanitizer',
        options: { text: rawBib, title: 'thesis-refs' },
      });
      createdJobIds.push(job.id);
      assert.equal(job.metadata.entryCount, 2);
      assert.equal(job.metadata.duplicatesRemoved, 1);
      const text = buffer.toString('utf8');
      assert.ok(text.includes('@article{doe2025'));
      assert.ok(text.includes('@inproceedings{lee2024'));
      assert.ok(!text.includes('Duplicate'));
    });

    // 3. Multi-Column Article De-hyphenator
    await test('3. Multi-Column Article De-hyphenator rejoins hyphenated line wraps', async () => {
      const broken = 'High-throughput docu-\nment pipelines preserve\nvisual fideli-\nty cleanly.\n\nSecond para-\ngraph stays separate.';
      const { job, buffer } = await runJob(baseUrl, {
        operation: 'article-dehyphenator',
        options: { text: broken, title: 'paper' },
      });
      createdJobIds.push(job.id);
      const out = buffer.toString('utf8');
      assert.ok(out.includes('document pipelines preserve visual fidelity cleanly.'));
      assert.ok(out.includes('Second paragraph stays separate.'));
    });

    // 4. Cleanup
    await test('4. Cleanup removes all Phase 6 uploads & outputs from disk', async () => {
      for (const jid of createdJobIds) {
        await fetch(`${baseUrl}/api/jobs/${jid}`, { method: 'DELETE' });
      }
      await fetch(`${baseUrl}/api/files`, { method: 'DELETE' });
      assert.equal(fs.readdirSync(config.paths.uploads).length, 0);
      assert.equal(fs.readdirSync(config.paths.outputs).length, 0);
    });

    console.log(`\n[test:phase6] ALL ${passed} TESTS PASSED.`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await closeJobQueue();
    await closeDatabase();
  }
}

runTests().catch((err) => {
  console.error('[test:phase6] FAILED:', err);
  process.exit(1);
});
