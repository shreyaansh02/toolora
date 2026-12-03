import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SERVER_DIR = path.join(ROOT, 'server');

function run(cmd, cwd = ROOT) {
  console.log(`[build] Running: ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}

// 1. Always build the Vite React frontend into dist/
run('node ./node_modules/vite/bin/vite.js build');

// 2. On Render (or whenever server/node_modules is missing), install backend Node + Python deps
const isRender = Boolean(process.env.RENDER);
const hasServerModules = fs.existsSync(path.join(SERVER_DIR, 'node_modules', 'express'));

if (isRender || !hasServerModules) {
  run('npm --prefix server install --no-audit --no-fund');
}

// 3. On Render / Linux, set up server/.venv and install Python PDF/Document packages
const hasVenvWin = fs.existsSync(path.join(SERVER_DIR, '.venv', 'Scripts', 'python.exe'));
const hasVenvUnix = fs.existsSync(path.join(SERVER_DIR, '.venv', 'bin', 'python'));

if (isRender || (!hasVenvWin && !hasVenvUnix)) {
  try {
    run('python3 -m venv server/.venv');
    run('server/.venv/bin/pip install --no-cache-dir -r server/requirements.txt');
  } catch {
    try {
      run('pip3 install --user -r server/requirements.txt');
    } catch (err) {
      console.warn('[build] Could not auto-install Python requirements:', err.message);
    }
  }
}
