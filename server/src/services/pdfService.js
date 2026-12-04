import path from 'node:path';
import { config } from '../config/env.js';
import { registerJobHandler } from './jobProcessor.js';
import { runPythonOperation, toPythonInputs } from './pythonRunner.js';

/**
 * Input requirements for each PDF operation (validated before spawning Python).
 * pdf/image = [min, max] number of files of that kind.
 */
export const PDF_OPERATIONS = {
  'jpg-to-pdf': { pdf: [0, 0], image: [1, 200] },
  'pdf-to-jpg': { pdf: [1, 1], image: [0, 0] },
  'merge-pdf': { pdf: [2, 100], image: [0, 0] },
  'split-pdf': { pdf: [1, 1], image: [0, 0] },
  'remove-pdf-pages': { pdf: [1, 1], image: [0, 0] },
  'reorder-pdf-pages': { pdf: [1, 1], image: [0, 0] },
  'rotate-pdf-pages': { pdf: [1, 1], image: [0, 0] },
  'add-images-to-pdf': { pdf: [1, 1], image: [1, 100] },
  'insert-images-into-pdf': { pdf: [0, 1], image: [1, 2] },
  'replace-pages-with-images': { pdf: [1, 1], image: [1, 200] },
  'compress-pdf': { pdf: [1, 1], image: [0, 0] },
  'pdf-metadata-inspector': { pdf: [1, 1], image: [0, 0] },
};

function validateInputs(operation, inputs) {
  const rule = PDF_OPERATIONS[operation];
  const counts = { pdf: 0, image: 0, other: 0 };
  for (const i of inputs) counts[i.role] += 1;

  if (counts.other > 0) {
    const bad = inputs.find((i) => i.role === 'other');
    const err = new Error(`"${bad.name}" is not a supported input type for this tool.`);
    err.code = 'UNSUPPORTED_INPUT';
    throw err;
  }
  for (const kind of ['pdf', 'image']) {
    const [min, max] = rule[kind];
    if (counts[kind] < min || counts[kind] > max) {
      const label = kind === 'pdf' ? 'PDF file' : 'image';
      const need = min === max ? `exactly ${min}` : max === 0 ? 'no' : `${min}–${max}`;
      const err = new Error(`This tool requires ${need} ${label}${max === 1 && min === 1 ? '' : 's'} (received ${counts[kind]}).`);
      err.code = 'INVALID_INPUT_COUNT';
      throw err;
    }
  }
}

export function registerPdfHandlers() {
  for (const operation of Object.keys(PDF_OPERATIONS)) {
    registerJobHandler(operation, async ({ jobId, inputFiles, options, reportProgress }) => {
      const inputs = toPythonInputs(inputFiles);
      validateInputs(operation, inputs);

      await reportProgress(5, 'Starting PDF engine');
      const result = await runPythonOperation({
        operation,
        jobId,
        inputs,
        options,
        onProgress: (pct, stage) => reportProgress(pct, stage),
      });

      const resolved = path.resolve(result.outputPath || '');
      if (!resolved.startsWith(path.resolve(config.paths.outputs))) {
        throw new Error('Processing engine returned an output outside temporary storage.');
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
