import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../config/env.js';

const QUEUE_NAME = 'toolora-file-jobs';

let redisConnection = null;
let bullQueue = null;
let bullWorker = null;
let driver = 'local-inprocess';
let driverError = null;
let processorFn = null;

// In-process async concurrency-bounded runner used only when Redis is unavailable
const pendingLocalQueue = [];
let activeLocalWorkers = 0;
const MAX_LOCAL_CONCURRENCY = 2;

function pumpLocalQueue() {
  if (!processorFn) return;
  while (activeLocalWorkers < MAX_LOCAL_CONCURRENCY && pendingLocalQueue.length > 0) {
    const payload = pendingLocalQueue.shift();
    activeLocalWorkers += 1;
    Promise.resolve()
      .then(() => processorFn(payload))
      .catch((err) => {
        console.error(`[queue:local] Job ${payload.jobId} failed:`, err.message);
      })
      .finally(() => {
        activeLocalWorkers -= 1;
        pumpLocalQueue();
      });
  }
}

export async function initJobQueue(handler) {
  processorFn = handler;

  if (config.redisUrl) {
    try {
      const conn = new IORedis(config.redisUrl, {
        maxRetriesPerRequest: null,
        connectTimeout: 3500,
        retryStrategy: () => null,
      });

      await new Promise((resolve, reject) => {
        conn.once('ready', resolve);
        conn.once('error', reject);
      });

      redisConnection = conn;
      bullQueue = new Queue(QUEUE_NAME, { connection: redisConnection });
      bullWorker = new Worker(
        QUEUE_NAME,
        async (job) => {
          await processorFn(job.data);
        },
        {
          connection: redisConnection.duplicate({ maxRetriesPerRequest: null }),
          concurrency: 4,
        }
      );

      driver = 'bullmq-redis';
      driverError = null;
      return getQueueStatus();
    } catch (err) {
      driverError = err.message;
      console.warn(`[queue] Redis/BullMQ unavailable (${err.message}); using local in-process worker.`);
    }
  }

  driver = 'local-inprocess';
  return getQueueStatus();
}

export async function enqueueJob(payload) {
  if (bullQueue && driver === 'bullmq-redis') {
    await bullQueue.add(payload.operation, payload, {
      jobId: payload.jobId,
      removeOnComplete: 100,
      removeOnFail: 100,
    });
    return;
  }

  pendingLocalQueue.push(payload);
  setImmediate(pumpLocalQueue);
}

export async function closeJobQueue() {
  if (bullWorker) {
    await bullWorker.close();
    bullWorker = null;
  }
  if (bullQueue) {
    await bullQueue.close();
    bullQueue = null;
  }
  if (redisConnection) {
    await redisConnection.quit().catch(() => {});
    redisConnection = null;
  }
}

export function getQueueStatus() {
  return {
    driver,
    connected: driver === 'bullmq-redis',
    fallbackActive: driver !== 'bullmq-redis',
    error: driverError,
    activeLocalWorkers,
    pendingLocalJobs: pendingLocalQueue.length,
  };
}
