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
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : [config.corsOrigin, 'http://localhost:5173', 'http://127.0.0.1:5173'],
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

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
