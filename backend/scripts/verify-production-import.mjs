import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createAiService } from '../src/services/openai.js';
import { env } from '../src/config/env.js';
import { productionPaper } from '../test/fixtures/productionPaper.js';
import { reconstructPdf } from '../src/services/reconstructedPdf.js';
import { reconstructDocx } from '../src/services/reconstructedDocx.js';
import { saveVisualPdf, visualAssetBytes, visualPdfBytes, docxToVisualPdf, deleteVisualFiles } from '../src/services/visualDocuments.js';
import Scan from '../src/models/Scan.js';

const recorded = process.argv.includes('--recorded-ocr');
if (!recorded && !process.argv.includes('--live-ocr')) throw new Error('Pass --live-ocr or --recorded-ocr to verify the synthetic paper.');
const output = path.resolve('.verification/production/live');
await fs.mkdir(output, { recursive: true });
if (process.platform === 'win32' && !process.env.PDFTOPPM_BIN) {
  const root = path.resolve('node_modules/node-poppler-win32/src/lib');
  process.env.PDFTOPPM_BIN = path.join(root, (await fs.readdir(root))[0], 'Library/bin/pdftoppm.exe');
}
const paper = await productionPaper();
const pdfFile = path.join(output, 'source.pdf'), docxFile = path.join(output, 'source.docx');
if (!recorded) {
  await fs.writeFile(pdfFile, paper.source);
  await fs.writeFile(docxFile, await reconstructDocx(paper.scan, id => paper.images.get(id)));
}
const service = createAiService({ config: { ...env, ocrMaxRetries: 0, ocrTotalTimeoutMs: 180000 } });
const mongo = await MongoMemoryServer.create({ binary: { version: '8.2.6', downloadDir: fileURLToPath(new URL('../node_modules/.cache/mongodb-memory-server/', import.meta.url)) } });
const report = [];
try {
  await mongoose.connect(mongo.getUri());
  for (const kind of ['pdf', 'docx']) {
    const converted = kind === 'docx' ? await docxToVisualPdf(docxFile) : null;
    const input = converted?.pdfPath || pdfFile;
    const start = performance.now();
    try {
      const result = recorded ? { parsed: JSON.parse(await fs.readFile(path.join(output, kind + '-ocr.json'), 'utf8')), provider: 'recorded Gemini', model: 'recorded' }
        : await service.scanFile(input, 'application/pdf', 'production-' + kind + '.pdf');
      await fs.writeFile(path.join(output, kind + '-ocr.json'), JSON.stringify(result.parsed, null, 2));
      for (const symbol of ['∩', '∪', '√', 'α', 'β', '∫', '∑']) assert.ok(result.parsed.plainText.includes(symbol), 'OCR lost symbol ' + symbol);
      const owner = new mongoose.Types.ObjectId(), scanId = new mongoose.Types.ObjectId();
      const visual = await saveVisualPdf({ pdfPath: input, parsed: result.parsed, name: 'production.' + kind, owner, scanId });
      await Scan.create({ ...result.parsed, _id: scanId, user: owner, sourceType: 'document', visual });
      // Re-read from durable BSON/GridFS after reconnect; no in-memory image substitution.
      await mongoose.disconnect(); await mongoose.connect(mongo.getUri());
      const saved = await Scan.findById(scanId);
      assert.deepEqual(await visualPdfBytes(saved.visual), await fs.readFile(input));
      assert.equal(saved.visual.pageCount, 3);
      assert.ok(saved.visual.assets.length + saved.visual.pages.filter(p => p.fallback).length >= 3);
      await fs.writeFile(path.join(output, kind + '-reconstructed.pdf'), await reconstructPdf(saved, visualAssetBytes));
      await fs.writeFile(path.join(output, kind + '-reconstructed.docx'), await reconstructDocx(saved, visualAssetBytes));
      const textBinary = (process.env.PDFTOPPM_BIN || 'pdftoppm').replace(/pdftoppm/i, 'pdftotext');
      const textFile = path.join(output, kind + '-reconstructed.txt');
      await promisify(execFile)(textBinary, ['-layout', path.join(output, kind + '-reconstructed.pdf'), textFile]);
      const exportedText = await fs.readFile(textFile, 'utf8');
      assert.doesNotMatch(exportedText, /\\frac|\\sqrt|\\alpha|\\beta|\\begin|\$\$|\*\*/);
      for (const symbol of ['∩', '∪', '√', 'α', 'β', '∫', '∑']) assert.ok(exportedText.includes(symbol), 'Export lost symbol ' + symbol);
      await promisify(execFile)(process.env.PDFTOPPM_BIN || 'pdftoppm', ['-scale-to', '1000', '-png', path.join(output, kind + '-reconstructed.pdf'), path.join(output, kind + '-page')]);
      report.push({ input: kind, provider: result.provider, model: result.model, sourcePages: 3, storedAssets: saved.visual.assets.length,
        fallbackPages: saved.visual.pages.filter(p => p.fallback).map(p => p.number), milliseconds: Math.round(performance.now() - start), preservedSymbols: '∩ ∪ √ α β ∫ ∑', persistedAfterReconnect: true });
      await deleteVisualFiles(saved.visual); await saved.deleteOne();
      console.log(JSON.stringify(report.at(-1)));
    } finally { await converted?.cleanup(); }
  }
} finally {
  await fs.writeFile(path.join(output, recorded ? 'replay-verification.json' : 'verification.json'), JSON.stringify(report, null, 2));
  await mongoose.disconnect(); await mongo.stop();
}
