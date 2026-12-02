/**
 * Phase 5 Automated Integration Test Suite — Document Converters
 * Generates real PDF, DOCX (with heading + table), multi-sheet XLSX, CSV, JSON, and Markdown
 * files, executes every document converter through Express + Python, inspects every output
 * structurally, and verifies zero leftover temp files on disk.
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
    maxBuffer: 20 * 1024 * 1024,
  });
  return Buffer.from(stdout);
}

async function runPyInspect(script, inputBuffer) {
  return new Promise((resolve, reject) => {
    const child = execFile(resolvePythonBin(), ['-c', script], { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve(JSON.parse(stdout.trim()));
    });
    child.stdin.end(inputBuffer);
  });
}

async function uploadFiles(baseUrl, items) {
  const form = new FormData();
  for (const item of items) {
    form.append('files', new Blob([item.buffer], { type: item.mime }), item.name);
  }
  const res = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
  assert.equal(res.status, 201, `Upload failed: ${await res.clone().text()}`);
  return (await res.json()).files;
}

async function runJob(baseUrl, { operation, fileIds = [], options = {} }) {
  const createRes = await fetch(`${baseUrl}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation, fileIds, options }),
  });
  assert.equal(createRes.status, 202, `Create failed: ${await createRes.clone().text()}`);
  const { job } = await createRes.json();

  let finalJob = job;
  for (let i = 0; i < 120; i++) {
    const poll = await fetch(`${baseUrl}/api/jobs/${job.id}`);
    finalJob = (await poll.json()).job;
    if (finalJob.status === 'completed' || finalJob.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 120));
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
  console.log(`[test:phase5] Test server listening on ${baseUrl}`);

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
    // Generate real fixtures via Python
    const samplePdf = await runPyGenerate(`
import sys, pymupdf as fitz
doc = fitz.open()
p = doc.new_page()
p.insert_text((72, 100), "Toolora Quarterly Summary", fontsize=20)
p.insert_text((72, 140), "Verified PDF to Word conversion paragraph.", fontsize=12)
sys.stdout.buffer.write(doc.tobytes())
`);

    const sampleDocx = await runPyGenerate(`
import sys, io, docx
d = docx.Document()
d.add_heading("Toolora Word Report", level=1)
d.add_paragraph("This paragraph was authored in DOCX and converted to PDF.")
t = d.add_table(rows=2, cols=2)
t.cell(0, 0).text = "Metric"
t.cell(0, 1).text = "Value"
t.cell(1, 0).text = "Latency"
t.cell(1, 1).text = "140ms"
buf = io.BytesIO()
d.save(buf)
sys.stdout.buffer.write(buf.getvalue())
`);

    const sampleXlsx = await runPyGenerate(`
import sys, io, openpyxl
wb = openpyxl.Workbook()
ws1 = wb.active
ws1.title = "Metrics"
ws1.append(["Tool", "Engine", "Status"])
ws1.append(["Merge PDF", "PyMuPDF", "Active"])
ws1.append(["Image Resizer", "Sharp", "Active"])
ws2 = wb.create_sheet("Summary")
ws2.append(["Total", 2])
buf = io.BytesIO()
wb.save(buf)
sys.stdout.buffer.write(buf.getvalue())
`);

    const sampleCsv = Buffer.from('tool,latency\nMerge PDF,120\nCompress PDF,250\n', 'utf8');
    const sampleMd = Buffer.from('# Toolora Notes\n\n- Fast conversions\n- Zero watermarks\n\nAll tests verified.', 'utf8');

    const [pdfFile, docxFile, xlsxFile, csvFile, mdFile] = await uploadFiles(baseUrl, [
      { buffer: samplePdf, mime: 'application/pdf', name: 'summary.pdf' },
      {
        buffer: sampleDocx,
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        name: 'report.docx',
      },
      {
        buffer: sampleXlsx,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        name: 'workbook.xlsx',
      },
      { buffer: sampleCsv, mime: 'text/csv', name: 'data.csv' },
      { buffer: sampleMd, mime: 'text/markdown', name: 'notes.md' },
    ]);

    // 1. PDF to Word (.docx)
    await test('1. PDF to Word (pdf2docx produces readable DOCX with extracted text)', async () => {
      const { job, buffer } = await runJob(baseUrl, {
        operation: 'pdf-to-word',
        fileIds: [pdfFile.id],
      });
      createdJobIds.push(job.id);
      const parsed = await runPyInspect(
        `
import sys, io, json, docx
d = docx.Document(io.BytesIO(sys.stdin.buffer.read()))
txt = "\\n".join(p.text for p in d.paragraphs if p.text.strip())
print(json.dumps({"text": txt}))
`,
        buffer
      );
      assert.ok(parsed.text.includes('Toolora Quarterly Summary'));
    });

    // 2. Word to PDF (.pdf)
    await test('2. Word to PDF (preserves heading, paragraph & table cells in PDF)', async () => {
      const { job, buffer } = await runJob(baseUrl, {
        operation: 'word-to-pdf',
        fileIds: [docxFile.id],
      });
      createdJobIds.push(job.id);
      const parsed = await runPyInspect(
        `
import sys, json, pymupdf as fitz
doc = fitz.open(stream=sys.stdin.buffer.read(), filetype="pdf")
txt = "\\n".join(p.get_text() for p in doc)
print(json.dumps({"pages": doc.page_count, "text": txt}))
`,
        buffer
      );
      assert.ok(parsed.pages >= 1);
      assert.ok(parsed.text.includes('Toolora Word Report'));
      assert.ok(parsed.text.includes('140ms'));
    });

    // 3. Excel to CSV (2 sheets -> ZIP) & Excel to PDF
    await test('3. Excel (XLSX) to CSV ZIP + Excel to PDF', async () => {
      const csvZip = await runJob(baseUrl, {
        operation: 'excel-to-csv-pdf',
        fileIds: [xlsxFile.id],
        options: { format: 'csv' },
      });
      createdJobIds.push(csvZip.job.id);
      assert.equal(csvZip.job.output.mimeType, 'application/zip');
      const zipInfo = await runPyInspect(
        `
import sys, io, json, zipfile
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as zf:
    names = zf.namelist()
    first = zf.read(names[0]).decode("utf-8")
print(json.dumps({"count": len(names), "first": first}))
`,
        csvZip.buffer
      );
      assert.equal(zipInfo.count, 2);
      assert.ok(zipInfo.first.includes('Merge PDF'));

      const pdfRes = await runJob(baseUrl, {
        operation: 'excel-to-csv-pdf',
        fileIds: [xlsxFile.id],
        options: { format: 'pdf' },
      });
      createdJobIds.push(pdfRes.job.id);
      const pdfInfo = await runPyInspect(
        `
import sys, json, pymupdf as fitz
doc = fitz.open(stream=sys.stdin.buffer.read(), filetype="pdf")
print(json.dumps({"pages": doc.page_count, "text": "\\n".join(p.get_text() for p in doc)}))
`,
        pdfRes.buffer
      );
      assert.ok(pdfInfo.pages >= 1);
      assert.ok(pdfInfo.text.includes('Image Resizer'));
    });

    // 4. Text / Markdown to PDF
    await test('4. Text & Markdown to PDF', async () => {
      const { job, buffer } = await runJob(baseUrl, {
        operation: 'text-to-pdf',
        fileIds: [mdFile.id],
        options: { title: 'Toolora Architecture Notes' },
      });
      createdJobIds.push(job.id);
      const info = await runPyInspect(
        `
import sys, json, pymupdf as fitz
doc = fitz.open(stream=sys.stdin.buffer.read(), filetype="pdf")
print(json.dumps({"pages": doc.page_count, "text": doc[0].get_text()}))
`,
        buffer
      );
      assert.ok(info.pages >= 1);
      assert.ok(info.text.includes('Zero watermarks'));
    });

    // 5. CSV <-> JSON converter
    await test('5. CSV -> JSON and JSON -> CSV round-trip', async () => {
      const toJson = await runJob(baseUrl, {
        operation: 'csv-json-converter',
        fileIds: [csvFile.id],
        options: { mode: 'csv-to-json' },
      });
      createdJobIds.push(toJson.job.id);
      const arr = JSON.parse(toJson.buffer.toString('utf8'));
      assert.equal(arr.length, 2);
      assert.equal(arr[0].tool, 'Merge PDF');
      assert.equal(arr[0].latency, 120);

      const backToCsv = await runJob(baseUrl, {
        operation: 'csv-json-converter',
        fileIds: [],
        options: { mode: 'json-to-csv', text: toJson.buffer.toString('utf8'), title: 'roundtrip' },
      });
      createdJobIds.push(backToCsv.job.id);
      const csvOut = backToCsv.buffer.toString('utf8');
      assert.ok(csvOut.includes('Merge PDF,120'));
    });

    // 6. Cleanup
    await test('6. Cleanup removes all Phase 5 temp uploads & outputs', async () => {
      for (const jid of createdJobIds) {
        await fetch(`${baseUrl}/api/jobs/${jid}`, { method: 'DELETE' });
      }
      await fetch(`${baseUrl}/api/files`, { method: 'DELETE' });
      assert.equal(fs.readdirSync(config.paths.uploads).length, 0);
      assert.equal(fs.readdirSync(config.paths.outputs).length, 0);
    });

    console.log(`\n[test:phase5] ALL ${passed} TESTS PASSED.`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await closeJobQueue();
    await closeDatabase();
  }
}

runTests().catch((err) => {
  console.error('[test:phase5] FAILED:', err);
  process.exit(1);
});
