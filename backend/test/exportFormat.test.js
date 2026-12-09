import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { PDFDocument, PDFRawStream, PDFName } from 'pdf-lib';
import { exportDocument, readableText, readableMath } from '../src/services/exportFormat.js';
import { reconstructPdf } from '../src/services/reconstructedPdf.js';
import { reconstructDocx } from '../src/services/reconstructedDocx.js';
import { productionPaper } from './fixtures/productionPaper.js';

test('nested fractions, radicals, scripts, matrices, Greek and relations preserve meaning', () => {
  assert.equal(readableMath('\\frac{1+\\sqrt{x_1}}{\\frac{\\alpha^2}{\\beta}}'), '(1+√(x₁))/((α²)/(β))');
  assert.match(readableMath('\\begin{pmatrix}a&\\frac{b}{c}\\\\d&e\\end{pmatrix}'), /\[a, \(b\)\/\(c\)\]; \[d, e\]/);
  const result = readableText('A \\cap B, A \\cup B, \\sum_{i=1}^{n} i^2 \\leq \\int_0^1 x\\,dx \\neq \\pi \\times \\beta');
  for (const symbol of ['∩', '∪', '∑', '∫', '≤', '≠', 'π', '×', 'β', '²']) assert.ok(result.includes(symbol), symbol);
  assert.doesNotMatch(result, /\\[a-z]+|\{|\}/);
});

test('Markdown AST keeps headings, emphasis, numbered lists, tables and currency', () => {
  const tree = exportDocument('# **Worksheet**\n\n3. Find $x^{2}$.\n4. Pay $5 and $10.\n\n| Expression | Value |\n| --- | --- |\n| $\\sqrt{4}$ | 2 |');
  assert.equal(tree[0].type, 'heading');
  assert.equal(tree[0].runs[0].bold, true);
  assert.equal(tree.at(-1).type, 'table');
  const text = readableText('3. Find **x** with \\frac{a}{\\sqrt{b}}.\n\nPay $5 and $10.');
  assert.match(text, /3\. Find x with \(a\)\/\(√\(b\)\)/);
  assert.match(text, /Pay \$5 and \$10/);
});

test('invalid/unsupported equations fail explicitly instead of emitting raw or damaged source', () => {
  for (const value of ['\\frac{a}{', '$\\unknowncommand{x}$', '\\begin{matrix}a&b']) {
    assert.throws(() => readableText(value), { code: 'EXPORT_MATH_UNSUPPORTED' });
  }
});

test('blackboard sets and binomials retain semantics, while edited LaTeX retains question prose', async () => {
  assert.equal(readableMath('\\mathbb{R}'), 'ℝ');
  assert.equal(readableMath('\\binom{n}{k}'), '(binom(n, k))');
  const scan = { plainText: 'Find x².', latex: 'x^3', exportRepresentation: 'latex',
    blocks: [{ id: 'p1-b0', page: 1, text: 'Find x².', latex: 'x^2' }] };
  const zip = await JSZip.loadAsync(await reconstructDocx(scan));
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /Find x³/);
  assert.doesNotMatch(xml, /x²/);
});

test('three-page production paper embeds intersection, union and graph beside cleaned questions in PDF and Word', async () => {
  const { scan, images } = await productionPaper();
  const before = JSON.stringify(scan);
  const reader = id => images.get(id);
  const pdf = await PDFDocument.load(await reconstructPdf(scan, reader));
  assert.equal(pdf.getPageCount(), 2, 'three source pages should flow onto two printed pages');
  const count = pdf.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype'))?.toString() === '/Image').length;
  assert.equal(count, 3);
  const zip = await JSZip.loadAsync(await reconstructDocx(scan, reader));
  const xml = await zip.file('word/document.xml').async('string');
  assert.equal(Object.keys(zip.files).filter(n => n.startsWith('word/media/') && !zip.files[n].dir).length, 3);
  assert.equal((xml.match(/<w:drawing>/g) || []).length, 3);
  assert.match(xml, /<w:tbl>/);
  assert.match(xml, /α²/);
  assert.doesNotMatch(xml, /\\frac|\\sqrt|\\alpha|\\begin|\$\$|\*\*/);
  const first = xml.indexOf('Intersection question'), second = xml.indexOf('Union question'), third = xml.indexOf('Graph question');
  assert.ok(first < xml.indexOf('<w:drawing>') && xml.indexOf('<w:drawing>') < second);
  assert.ok(second < xml.indexOf('<w:drawing>', second) && xml.indexOf('<w:drawing>', second) < third);
  assert.equal(JSON.stringify(scan), before, 'exports must never mutate saved LaTeX or OCR');
});

test('DOCX missing assets and ambiguous edits fail before a partial file is returned', async () => {
  const { scan } = await productionPaper();
  await assert.rejects(reconstructDocx(scan, () => { throw new Error('Missing bytes'); }), /Missing bytes/);
  await assert.rejects(reconstructDocx({ ...scan, exportRepresentation: 'plainText', plainText: 'Merged questions' }, () => {}), { code: 'VISUAL_RECONSTRUCTION' });
});

test('editing a question containing a separate table paragraph preserves its diagram and table', async () => {
  const { scan, images } = await productionPaper();
  scan.exportRepresentation = 'plainText';
  scan.plainText = scan.plainText.replace('sketch', 'draw');
  const zip = await JSZip.loadAsync(await reconstructDocx(scan, id => images.get(id)));
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /draw y=x²/);
  assert.match(xml, /<w:tbl>/);
  assert.equal((xml.match(/<w:drawing>/g) || []).length, 3);
});

test('short questions flow across source boundaries without empty exported sheets', async () => {
  const pages = Array.from({ length: 6 }, (_, i) => ({ number: i + 1 }));
  const blocks = pages.filter(page => page.number !== 3).map(({ number }) => ({
    id: 'q' + number, page: number, text: 'Question ' + number + '\nA Yes\nB No',
  }));
  const scan = { title: 'Worksheet', blocks, visual: { pages } };
  const pdf = await PDFDocument.load(await reconstructPdf(scan));
  assert.equal(pdf.getPageCount(), 1);
});

test('four diagram options fit on the question page and Word keeps option line breaks', async () => {
  const { scan, images } = await productionPaper();
  const text = 'Choose a region.\n(A) Intersection\n(B) Union\n(C) Difference\n(D) Complement';
  scan.blocks = [{ ...scan.blocks[0], text }];
  scan.plainText = text;
  scan.visual.pages = [{ number: 1 }];
  scan.visual.assets = Array.from({ length: 4 }, (_, i) => ({
    id: 'option-' + i, fileId: 'intersection', kind: 'diagram', page: 1, blockId: scan.blocks[0].id
  }));
  const read = id => images.get(id);
  const pdf = await PDFDocument.load(await reconstructPdf(scan, read));
  assert.equal(pdf.getPageCount(), 1);
  const zip = await JSZip.loadAsync(await reconstructDocx(scan, read));
  const xml = await zip.file('word/document.xml').async('string');
  assert.equal((xml.match(/<w:br\b/g) || []).length, 4);
  assert.equal((xml.match(/<w:drawing>/g) || []).length, 4);
});
