import path from 'node:path';
import { config } from '../config/env.js';
import { registerJobHandler } from './jobProcessor.js';
import { runPythonOperation, toPythonInputs } from './pythonRunner.js';

export const DOCUMENT_OPERATIONS = [
  'pdf-to-word',
  'word-to-pdf',
  'excel-to-csv-pdf',
  'text-to-pdf',
  'csv-json-converter',
  'bibtex-sanitizer',
  'article-dehyphenator',
];

export function registerDocumentHandlers() {
  for (const operation of DOCUMENT_OPERATIONS) {
    registerJobHandler(operation, async ({ jobId, inputFiles, options, reportProgress }) => {
      const inputs = toPythonInputs(inputFiles);

      await reportProgress(5, 'Starting document conversion engine');
      const result = await runPythonOperation({
        operation,
        jobId,
        inputs,
        options: {
          ...options,
          sofficeBin: config.sofficeBin || undefined,
        },
        onProgress: (pct, stage) => reportProgress(pct, stage),
      });

      const resolved = path.resolve(result.outputPath || '');
      if (!resolved.startsWith(path.resolve(config.paths.outputs))) {
        throw new Error('Document engine returned an output outside temporary storage.');
      }

      return {
        outputName: result.outputName,
        outputPath: resolved,
        outputMime: result.outputMime,
        summary: result.summary,
        metadata: result.metadata || {},
      };
    });
  }
}
