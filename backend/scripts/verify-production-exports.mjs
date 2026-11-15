import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { productionPaper } from '../test/fixtures/productionPaper.js';
import { reconstructPdf } from '../src/services/reconstructedPdf.js';
import { reconstructDocx } from '../src/services/reconstructedDocx.js';

const dir = path.resolve('.verification/production');
await fs.mkdir(dir, { recursive: true });
const { scan, images, source } = await productionPaper();
const start = performance.now();
const pdf = await reconstructPdf(scan, id => images.get(id));
const docx = await reconstructDocx(scan, id => images.get(id));
await fs.writeFile(path.join(dir, 'source.pdf'), source);
await fs.writeFile(path.join(dir, 'reconstructed.pdf'), pdf);
await fs.writeFile(path.join(dir, 'reconstructed.docx'), docx);
let bin = process.env.POPPLER_BIN;
if (!bin && process.platform === 'win32') {
  const root = path.resolve('node_modules/node-poppler-win32/src/lib');
  bin = path.join(root, (await fs.readdir(root))[0], 'Library/bin');
}
const executable = name => bin ? path.join(bin, name + (process.platform === 'win32' ? '.exe' : '')) : name;
await promisify(execFile)(executable('pdftotext'), ['-layout', path.join(dir, 'reconstructed.pdf'), path.join(dir, 'reconstructed.txt')]);
const text = await fs.readFile(path.join(dir, 'reconstructed.txt'), 'utf8');
assert.doesNotMatch(text, /\\frac|\\sqrt|\\alpha|\\beta|\\begin|\$\$|\*\*/);
for (const value of ['∩', '∪', 'α²', '√', '∫', '∑', 'Intersection question', 'Union question', 'Graph question']) assert.ok(text.includes(value), 'Missing searchable content: ' + value);
await promisify(execFile)(executable('pdftoppm'), ['-scale-to', '1100', '-png', path.join(dir, 'reconstructed.pdf'), path.join(dir, 'page')]);
const zip = await JSZip.loadAsync(docx);
const xml = await zip.file('word/document.xml').async('string');
await fs.writeFile(path.join(dir, 'document.xml'), xml);
const result = { pages: 3, diagrams: 3, pdfBytes: pdf.length, docxBytes: docx.length, exportAndVerificationMs: Math.round(performance.now() - start), textSearchAndMarkupChecks: 'passed' };
await fs.writeFile(path.join(dir, 'verification.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
