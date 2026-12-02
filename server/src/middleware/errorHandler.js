import multer from 'multer';
import { ZodError } from 'zod';
import { config } from '../config/env.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route not found: ${req.method} ${req.originalUrl}`,
    },
  });
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: {
          code: 'FILE_TOO_LARGE',
          message: `File exceeds maximum allowed size of ${config.maxFileSizeMb} MB.`,
        },
      });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({
        error: {
          code: 'TOO_MANY_FILES',
          message: `Maximum ${config.maxFilesPerUpload} files allowed per upload request.`,
        },
      });
    }
    return res.status(400).json({
      error: {
        code: err.code || 'UPLOAD_ERROR',
        message: err.message,
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: err.errors.map((e) => `${e.path.join('.') || 'body'}: ${e.message}`).join('; '),
      },
    });
  }

  const status = err.status || 500;
  if (status >= 500) {
    console.error('[server:error]', err);
  }

  return res.status(status).json({
    error: {
      code: err.code || 'INTERNAL_ERROR',
      message: err.message || 'Internal server error',
    },
  });
}
