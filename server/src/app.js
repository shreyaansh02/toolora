import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config/env.js';
import { initDatabase } from './db/repository.js';
import { initJobQueue } from './queue/jobQueue.js';
import { processQueuedJob } from './services/jobProcessor.js';
import { registerPdfHandlers } from './services/pdfService.js';
import { registerImageHandlers } from './services/imageService.js';
import { registerDocumentHandlers } from './services/documentService.js';
import { registerMediaHandlers } from './services/mediaService.js';
import { startCleanupScheduler } from './services/cleanupService.js';
import healthRouter from './routes/health.js';
import filesRouter from './routes/files.js';
import jobsRouter from './routes/jobs.js';
import pdfRouter from './routes/pdf.js';
import imageRouter from './routes/image.js';
import mediaRouter from './routes/media.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

export async function createApp({ enableScheduler = true } = {}) {
  registerPdfHandlers();
  registerImageHandlers();
  registerDocumentHandlers();
  registerMediaHandlers();
  await initDatabase();
  await initJobQueue(processQueuedJob);
  if (enableScheduler) {
    startCleanupScheduler();
  }

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: true,
      credentials: true,
    })
  );

  app.use(express.json({ limit: '5mb' }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.use('/api', apiLimiter);
  app.use('/api/health', healthRouter);
  app.use('/api/files', filesRouter);
  app.use('/api/jobs', jobsRouter);
  app.use('/api/pdf', pdfRouter);
  app.use('/api/image', imageRouter);
  app.use('/api', mediaRouter);

  // Google Search Console ownership verification file
  app.get('/google3712b538aa10d2d8.html', (_req, res) => {
    res.type('text/html').send('google-site-verification: google3712b538aa10d2d8.html');
  });

  // Serve built frontend bundle (dist/) in production (e.g. on Render)
  const distDir = path.resolve(config.serverRoot, '..', 'dist');
  const distIndex = path.join(distDir, 'index.html');
  if (fs.existsSync(distIndex)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      return res.sendFile(distIndex);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
