import { config } from './config/env.js';
import { createApp } from './app.js';
import { closeDatabase, getDatabaseStatus } from './db/repository.js';
import { closeJobQueue, getQueueStatus } from './queue/jobQueue.js';
import { stopCleanupScheduler } from './services/cleanupService.js';

async function start() {
  const app = await createApp({ enableScheduler: true });
  const server = app.listen(config.port, () => {
    const db = getDatabaseStatus();
    const queue = getQueueStatus();
    console.log(`[toolora-server] listening on http://localhost:${config.port}`);
    console.log(`[toolora-server] db=${db.driver} queue=${queue.driver} ttl=${config.tempFileTtlMinutes}m maxFile=${config.maxFileSizeMb}MB`);
  });

  const shutdown = async (signal) => {
    console.log(`[toolora-server] received ${signal}, shutting down…`);
    stopCleanupScheduler();
    server.close(async () => {
      await closeJobQueue();
      await closeDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[toolora-server] fatal startup error:', err);
  process.exit(1);
});
