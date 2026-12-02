import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config } from '../config/env.js';

export function resolvePythonBin() {
  if (config.pythonBin) return config.pythonBin;
  if (fs.existsSync(config.paths.venvPythonWin)) return config.paths.venvPythonWin;
  if (fs.existsSync(config.paths.venvPythonUnix)) return config.paths.venvPythonUnix;
  return process.platform === 'win32' ? 'python' : 'python3';
}

const WORKER_SCRIPT = () => path.join(config.paths.pythonDir, 'worker.py');

/**
 * Runs a Python operation in an isolated child process.
 * Streams progress messages to onProgress and resolves with the worker's result payload.
 */
export function runPythonOperation({ operation, jobId, inputs, options, onProgress, timeoutMs = 10 * 60 * 1000 }) {
  return new Promise((resolve, reject) => {
    const child = spawn(resolvePythonBin(), ['-u', WORKER_SCRIPT()], {
      cwd: config.paths.pythonDir,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      windowsHide: true,
    });

    let stdoutBuffer = '';
    let stderrTail = '';
    let result = null;
    let workerError = null;
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        child.kill('SIGKILL');
        const err = new Error(`Processing exceeded the ${Math.round(timeoutMs / 1000)}s time limit.`);
        err.code = 'PROCESSING_TIMEOUT';
        settled = true;
        reject(err);
      }
    }, timeoutMs);

    const handleLine = (line) => {
      if (!line.trim()) return;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return; // ignore stray library output
      }
      if (msg.type === 'progress' && typeof onProgress === 'function') {
        Promise.resolve(onProgress(msg.progress, msg.stage)).catch(() => {});
      } else if (msg.type === 'result') {
        result = msg;
      } else if (msg.type === 'error') {
        workerError = msg;
      }
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdoutBuffer += chunk;
      let idx;
      while ((idx = stdoutBuffer.indexOf('\n')) !== -1) {
        handleLine(stdoutBuffer.slice(0, idx));
        stdoutBuffer = stdoutBuffer.slice(idx + 1);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk).slice(-4000);
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const e = new Error(`Python processing engine could not start (${err.message}).`);
      e.code = 'PYTHON_UNAVAILABLE';
      reject(e);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (stdoutBuffer) handleLine(stdoutBuffer);

      if (code === 0 && result) {
        delete result.type;
        resolve(result);
        return;
      }
      const err = new Error(
        workerError?.message || `Python worker exited with code ${code}. ${stderrTail.trim().split('\n').slice(-1)[0] || ''}`.trim()
      );
      err.code = workerError?.code || 'PROCESSING_ERROR';
      err.status = 422;
      reject(err);
    });

    child.stdin.end(
      JSON.stringify({
        operation,
        jobId,
        inputs,
        options: options || {},
        outputDir: config.paths.outputs,
      })
    );
  });
}

export function toPythonInputs(inputFiles) {
  return inputFiles.map((f) => ({
    path: f.filePath,
    name: f.originalName,
    role: f.detectedMime === 'application/pdf' ? 'pdf' : f.detectedMime?.startsWith('image/') ? 'image' : 'other',
  }));
}
