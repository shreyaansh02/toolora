import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { fileTypeFromFile } from 'file-type';
import { config } from '../config/env.js';

export const ALLOWED_EXTENSIONS = new Set([
  // PDF
  'pdf',
  // Images
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'avif', 'heic', 'heif', 'ico',
  // Documents & structured text
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf',
  'txt', 'md', 'csv', 'tsv', 'json', 'xml', 'html', 'htm', 'bib', 'tex',
  // Audio / Video
  'mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'mp4', 'mov', 'webm', 'mkv', 'avi',
  // Archives
  'zip',
]);

// Explicitly blocked dangerous executable / script formats (even if renamed)
const BLOCKED_EXTENSIONS = new Set([
  'exe', 'dll', 'msi', 'bat', 'cmd', 'com', 'scr', 'ps1', 'vbs', 'js', 'mjs', 'cjs', 'sh', 'php', 'jar', 'app', 'dmg',
]);

const BLOCKED_MAGIC_MIMES = new Set([
  'application/x-msdownload',
  'application/x-dosexec',
  'application/x-elf',
  'application/x-mach-binary',
  'application/x-msi',
  'application/x-sh',
  'application/x-bat',
]);

const TEXT_SAFE_EXTENSIONS = new Set([
  'txt', 'md', 'csv', 'tsv', 'json', 'xml', 'html', 'htm', 'bib', 'tex', 'rtf',
]);

const PDF_MAGIC = Buffer.from('%PDF-');

export function sanitizeOriginalName(rawName = 'file') {
  const base = path.basename(String(rawName || 'file'));
  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 200) || 'unnamed_file';
}

export function extractExtension(filename = '') {
  const ext = path.extname(filename).replace(/^\./, '').toLowerCase();
  return ext;
}

export async function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function readHeaderBytes(filePath, length = 512) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

function looksLikeExecutable(headerBuf) {
  if (headerBuf.length >= 2 && headerBuf[0] === 0x4d && headerBuf[1] === 0x5a) return true; // MZ (Windows PE/EXE/DLL)
  if (headerBuf.length >= 4 && headerBuf[0] === 0x7f && headerBuf[1] === 0x45 && headerBuf[2] === 0x4c && headerBuf[3] === 0x46) return true; // ELF
  if (headerBuf.length >= 4 && headerBuf[0] === 0xca && headerBuf[1] === 0xfe && headerBuf[2] === 0xba && headerBuf[3] === 0xbe) return true; // Mach-O / Java class
  return false;
}

function containsNullByte(buf) {
  return buf.includes(0x00);
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(config.paths.uploads, { recursive: true });
    cb(null, config.paths.uploads);
  },
  filename: (_req, file, cb) => {
    const id = uuidv4();
    const ext = extractExtension(sanitizeOriginalName(file.originalname));
    const safeExt = ext && /^[a-z0-9]{1,10}$/.test(ext) ? `.${ext}` : '';
    cb(null, `${id}${safeExt}`);
  },
});

export const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: config.maxFileSizeBytes,
    files: config.maxFilesPerUpload,
  },
});

export function safeUnlink(filePath) {
  if (!filePath) return false;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
  } catch {
    // ignore unlink race
  }
  return false;
}

/**
 * Validates a multer-uploaded file on disk using size, extension, and real magic-byte checks.
 * Throws a structured HTTP error if invalid (caller cleans up disk files).
 */
export async function validateUploadedFile(multerFile) {
  const originalName = sanitizeOriginalName(multerFile.originalname);
  const ext = extractExtension(originalName);

  if (!ext || BLOCKED_EXTENSIONS.has(ext) || !ALLOWED_EXTENSIONS.has(ext)) {
    const err = new Error(`Unsupported or restricted file format: ".${ext || 'unknown'}".`);
    err.status = 415;
    err.code = 'UNSUPPORTED_FORMAT';
    throw err;
  }

  const stat = fs.statSync(multerFile.path);
  if (stat.size === 0) {
    const err = new Error(`File "${originalName}" is empty (0 bytes).`);
    err.status = 400;
    err.code = 'EMPTY_FILE';
    throw err;
  }

  const header = readHeaderBytes(multerFile.path, 512);
  if (looksLikeExecutable(header)) {
    const err = new Error(`Security rejection: "${originalName}" contains executable binary headers.`);
    err.status = 415;
    err.code = 'EXECUTABLE_REJECTED';
    throw err;
  }

  const detected = await fileTypeFromFile(multerFile.path);
  if (detected && BLOCKED_MAGIC_MIMES.has(detected.mime)) {
    const err = new Error(`Security rejection: "${originalName}" detected as blocked type (${detected.mime}).`);
    err.status = 415;
    err.code = 'BLOCKED_MIME';
    throw err;
  }

  // Strict header check for PDF files (must contain %PDF- signature near start)
  if (ext === 'pdf') {
    const hasPdfMagic = header.indexOf(PDF_MAGIC) !== -1;
    if (!hasPdfMagic) {
      const err = new Error(`Corrupted or invalid PDF file "${originalName}": missing %PDF header.`);
      err.status = 422;
      err.code = 'CORRUPTED_PDF';
      throw err;
    }
  }

  // Strict magic check for common raster image formats
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) {
    if (!detected || !detected.mime.startsWith('image/')) {
      const err = new Error(`Corrupted or invalid image file "${originalName}": unrecognized binary image header.`);
      err.status = 422;
      err.code = 'CORRUPTED_IMAGE';
      throw err;
    }
  }

  // Plain-text files must not contain raw binary null bytes
  if (TEXT_SAFE_EXTENSIONS.has(ext) && !detected && containsNullByte(header)) {
    const err = new Error(`Invalid text file "${originalName}": binary data detected.`);
    err.status = 422;
    err.code = 'CORRUPTED_TEXT';
    throw err;
  }

  const sha256 = await computeFileSha256(multerFile.path);
  const detectedMime =
    detected?.mime ||
    (ext === 'pdf'
      ? 'application/pdf'
      : ext === 'csv'
      ? 'text/csv'
      : ext === 'json'
      ? 'application/json'
      : ext === 'md' || ext === 'txt' || ext === 'bib'
      ? 'text/plain'
      : multerFile.mimetype || 'application/octet-stream');

  return {
    id: path.basename(multerFile.filename, path.extname(multerFile.filename)),
    originalName,
    storedName: multerFile.filename,
    filePath: multerFile.path,
    declaredMime: multerFile.mimetype || 'application/octet-stream',
    detectedMime,
    ext: ext.toUpperCase(),
    sizeBytes: stat.size,
    sha256,
  };
}
