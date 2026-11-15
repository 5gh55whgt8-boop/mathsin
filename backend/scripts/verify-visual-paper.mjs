import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PDFDocument } from 'pdf-lib';
import { sourcePdf, sourceDocx, twoPageResult } from '../test/fixtures/mathPaper.js';
import { extractVisualAssets } from '../src/services/visualDocuments.js';
import { reconstructPdf } from '../src/services/reconstructedPdf.js';
import { createAiService } from '../src/services/openai.js';
import { env } from '../src/config/env.js';
const exec = promisify(execFile);
const out = path.resolve('.verification');
await fs.mkdir(out, { recursive: true });
let ppm = process.env.PDFTOPPM_BIN || 'pdftoppm';
if (process.platform === 'win32' && !process.env.PDFTOPPM_BIN) {
  const dir = path.resolve('node_modules/node-poppler-win32/src/lib');
  const [version] = await fs.readdir(dir);
  ppm = path.join(dir, version, 'Library/bin/pdftoppm.exe');
}
const source = path.join(out, 'source.pdf');
await fs.writeFile(source, await sourcePdf());
await fs.writeFile(path.join(out, 'inline-venn.docx'), await sourceDocx());
await fs.writeFile(path.join(out, 'word-shapes.docx'), await sourceDocx({ shapes: true }));
await exec(ppm, ['-scale-to', '2000', '-png', source, path.join(out, 'source')], { timeout: 120000 });
let parsed = twoPageResult();
const recorded = process.argv.includes('--recorded-ocr');
if (recorded) parsed = JSON.parse(await fs.readFile(path.join(out, 'ocr.json'), 'utf8'));
const live = process.argv.includes('--live-ocr');
if (live) {
  const service = createAiService({ config: { ...env, ocrMaxRetries: 0, ocrTotalTimeoutMs: 150000 } });
  parsed = (await service.scanFile(source, 'application/pdf', 'math-paper.pdf')).parsed;
}
await fs.writeFile(path.join(out, 'ocr.json'), JSON.stringify(parsed, null, 2));
for (const [field, ext] of [['plainText', 'txt'], ['markdown', 'md'], ['latex', 'tex']]) await fs.writeFile(path.join(out, `ocr.${ext}`), parsed[field]);
const previews = [1, 2].map(n => path.join(out, `source-${n}.png`));
const visual = await extractVisualAssets(previews, parsed, async (data, name) => {
  const asset = path.join(out, name); await fs.writeFile(asset, data); return asset;
});
visual.version = 2; visual.pdfFileId = source; visual.pageFileIds = previews;
const scan = { ...parsed, visual, exportRepresentation: 'plainText' };
await fs.writeFile(path.join(out, 'stored-document.json'), JSON.stringify(scan, null, 2));
const restored = JSON.parse(await fs.readFile(path.join(out, 'stored-document.json'), 'utf8'));
const pdf = await reconstructPdf(restored, id => fs.readFile(id));
await fs.writeFile(path.join(out, 'reconstructed.pdf'), pdf);
await exec(ppm, ['-scale-to', '1400', '-png', path.join(out, 'reconstructed.pdf'), path.join(out, 'reconstructed')], { timeout: 120000 });
console.log(JSON.stringify({ provider: live ? 'live Gemini' : recorded ? 'recorded live OCR' : 'fixture OCR (no live accuracy claim)', sourcePages: 2, exportedPages: (await PDFDocument.load(pdf)).getPageCount(), detectedVisuals: visual.assets.length, fallbackPages: visual.pages.filter(p => p.fallback).map(p => p.number), warnings: visual.warnings, output: out }, null, 2));
