import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import PDFKit from 'pdfkit';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { extractVisualAssets, validRegion, imageToVisualPdf, validatePdf, docxToVisualPdf, cropTouchesInk } from '../src/services/visualDocuments.js';
import { reconstructPdf, exportBlocks, pdfFont } from '../src/services/reconstructedPdf.js';
import { reconstructDocx } from '../src/services/reconstructedDocx.js';
import { formatTranscript, mergePageResults, transcriptionRules } from '../src/services/ocrFormat.js';

import { symbols, transcript, twoPageResult, pagePng, sourceDocx } from './fixtures/mathPaper.js';
function imageCount(pdf) {
  const objects = pdf.context.enumerateIndirectObjects();
  const masks = new Set(objects.map(([, obj]) => obj instanceof PDFRawStream ? obj.dict.get(PDFName.of('SMask'))?.toString() : null).filter(Boolean));
  return objects.filter(([ref, obj]) => obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Subtype'))?.toString() === '/Image' && !masks.has(ref.toString())).length;
}

test('two-page math paper crops actual Venn/graph pixels, persists links and embeds both images', async () => {
  const parsed = twoPageResult();
  const storage = new Map();
  const previews = await Promise.all([pagePng(1), pagePng(2)]);
  const visual = { ...(await extractVisualAssets(previews, parsed, async (data, name) => { storage.set(name, data); return name; })), version: 2, pdfFileId: 'source', pageFileIds: ['page1', 'page2'] };
  assert.equal(visual.hasVisualContent, true);
  assert.deepEqual(visual.assets.map(a => a.blockId), ['p1-b0', 'p2-b0']);
  assert.ok(visual.pages.every(p => !p.fallback));
  const persisted = JSON.parse(JSON.stringify({ ...parsed, visual, exportRepresentation: 'plainText' }));
  const output = await reconstructPdf(persisted, async id => storage.get(id));
  const pdf = await PDFDocument.load(output);
  assert.equal(pdf.getPageCount(), 2);
  assert.equal(imageCount(pdf), 2);
  for (const asset of visual.assets) {
    const stats = await sharp(storage.get(asset.fileId)).stats();
    assert.ok(stats.channels[0].min < 50, 'crop includes the actual drawn content');
  }
});

test('Unicode math, descriptions and page/block order survive formatting and storage', () => {
  const parsed = twoPageResult();
  assert.ok(parsed.plainText.includes(symbols));
  assert.ok(parsed.markdown.includes(symbols));
  assert.ok(parsed.latex.includes(String.raw`\cap`));
  assert.ok(parsed.plainText.includes('[Diagram description:'));
  assert.deepEqual(parsed.blocks.map(b => [b.page, b.order, b.id]), [[1, 0, 'p1-b0'], [2, 0, 'p2-b0'], [2, 1, 'p2-b1']]);
  assert.ok(transcriptionRules.includes('\u2229'));
});

test('text-only detection does not classify every PDF as visual', async () => {
  const parsed = twoPageResult();
  parsed.pages.forEach(p => { p.visualRegions = []; });
  parsed.blocks.forEach(b => { b.text = 'Ordinary text with x? = 4.'; });
  const result = await extractVisualAssets([await pagePng(), await pagePng()], parsed, () => assert.fail('no crop expected'));
  assert.equal(result.hasVisualContent, false);
  assert.ok(result.pages.every(p => !p.fallback));
});

test('low-confidence/unlocated diagrams retain full page with explicit warning', async () => {
  const parsed = twoPageResult();
  parsed.pages[0].visualRegions[0].confidence = 0.4;
  const preview = await pagePng();
  const result = await extractVisualAssets([preview], parsed, () => assert.fail('uncertain crop must not be trusted'));
  assert.equal(result.hasVisualContent, true);
  assert.equal(result.pages[0].fallback, true);
  assert.equal(result.warnings.length, 1);
  const output = await reconstructPdf({ ...parsed, blocks: [parsed.blocks[0]], plainText: parsed.blocks[0].text, visual: { ...result, version: 2, pdfFileId: 'source', pageFileIds: ['page1'] } }, async () => preview);
  assert.ok(imageCount(await PDFDocument.load(output)) >= 1);
});

test('a mixed page with uncertain positioning appears once in both exports', async () => {
  const parsed = twoPageResult();
  const circuit = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="260" height="150"><path d="M20 60H60L70 45L90 75L110 45L130 75L140 60H220V125H20Z" fill="none" stroke="black" stroke-width="3"/><text x="90" y="32">R1</text></svg>');
  const preview = await sharp(await pagePng()).composite([{ input: circuit, left: 280, top: 660 }]).png().toBuffer();
  parsed.pages[0].detection = 'uncertain';
  const regions = await extractVisualAssets([preview], parsed, () => 'diagram-crop');
  assert.equal(regions.pages[0].fallback, true);
  assert.equal(regions.assets.length, 1);
  const scan = { ...parsed, blocks: [parsed.blocks[0]], plainText: parsed.blocks[0].text,
    visual: { ...regions, version: 2, pdfFileId: 'original', pageFileIds: ['full-page'] } };
  const read = async id => {
    assert.equal(id, 'full-page', 'the full page already contains both the diagram and the circuit');
    return preview;
  };
  assert.equal(imageCount(await PDFDocument.load(await reconstructPdf(scan, read))), 1);
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await reconstructDocx(scan, read));
  assert.equal(Object.keys(zip.files).filter(name => /^word\/media\/[^/]+\.png$/.test(name)).length, 1);
});

test('partial diagram matches retain the entire page', async () => {
  const parsed = twoPageResult();
  parsed.blocks[0].text += '\n[Diagram description: An additional graph.]';
  const visual = await extractVisualAssets([await pagePng()], parsed, () => 'one-crop');
  assert.equal(visual.assets.length, 1);
  assert.equal(visual.pages[0].fallback, true);
});

test('unsafe boxes and invalid block indices are not accepted as cropped associations', () => {
  const good = transcript().visualRegions[0];
  assert.equal(validRegion(good), true);
  assert.equal(validRegion({ ...good, box: { left: 0.1, top: 0.2, right: 0.7, bottom: 0.8 } }), true);
  for (const patch of [{ box: [-1, 0, 1, 1] }, { box: [0, 0, NaN, 1] }, { box: [0, 0, 0, 1] }, { blockIndex: -1 }, { confidence: 2 }]) assert.equal(validRegion({ ...good, ...patch }), false);
});

test('saved edits replace exported text while preserving visual block IDs; ambiguous reflow fails explicitly', () => {
  const parsed = twoPageResult();
  parsed.plainText = parsed.plainText.replace('Identify', 'Describe');
  const edited = exportBlocks({ ...parsed, exportRepresentation: 'plainText' });
  assert.ok(edited[0].text.includes('Describe'));
  assert.equal(edited[0].id, 'p1-b0');
  assert.equal(edited[0].latex, '');
  assert.equal(edited[1].latex, 'y=x');
  const reordered = parsed.plainText.split('\n\n');
  [reordered[0], reordered[1]] = [reordered[1], reordered[0]];
  assert.throws(() => exportBlocks({ ...parsed, plainText: reordered.join('\n\n'), exportRepresentation: 'plainText' }), { code: 'VISUAL_RECONSTRUCTION' });
  assert.throws(() => exportBlocks({ ...parsed, plainText: 'Merged everything', exportRepresentation: 'plainText' }), { code: 'VISUAL_RECONSTRUCTION' });
});

test('missing visual bytes abort reconstruction before returning any PDF', async () => {
  const parsed = twoPageResult();
  await assert.rejects(reconstructPdf({ ...parsed, visual: { version: 2, pdfFileId: 'source', assets: [{ id: 'diagram', fileId: 'missing', blockId: 'p1-b0', page: 1 }], pages: [{ number: 1 }] } }, async () => { throw Object.assign(new Error('Missing asset'), { code: 'VISUAL_MISSING' }); }), { code: 'VISUAL_MISSING' });
});

test('legacy text scan still reconstructs; old visual scan requires explicitly labeled original export', async () => {
  const bytes = await reconstructPdf({ title: 'Legacy', plainText: symbols, blocks: [] }, () => assert.fail());
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
  await assert.rejects(reconstructPdf({ plainText: 'Old', visual: { version: 1, pdfFileId: 'old' } }, () => assert.fail()), { code: 'VISUAL_RECONSTRUCTION' });
});

test('existing PNG image scanning retains a real PDF image and page limit is enforced', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mathlens-test-'));
  try {
    const file = path.join(dir, 'scan.png');
    await fs.writeFile(file, await pagePng());
    const pdf = await imageToVisualPdf(file, 'image/png');
    assert.equal(imageCount(await PDFDocument.load(pdf)), 1);
    const many = await PDFDocument.create();
    for (let n = 0; n < 13; n++) many.addPage();
    await assert.rejects(validatePdf(await many.save()), { code: 'VISUAL_PAGE_LIMIT' });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('DOCX fixtures contain real inline Venn/graph media and genuine Word drawing shapes', async () => {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await sourceDocx({ shapes: true }));
  const media = Object.keys(zip.files).filter(name => name.startsWith('word/media/') && !zip.files[name].dir);
  assert.ok(media.length >= 2);
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /<v:oval/);
  assert.match(xml, /<w:drawing>/);
  assert.match(xml, /w:type="page"/);
});

test('DOCX conversion preserves inline diagrams and Word shapes when LibreOffice is available', async context => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const binary = process.platform === 'win32' ? process.env.LIBREOFFICE_BIN?.replace(/\.exe$/i, '.com') || 'libreoffice' : process.env.LIBREOFFICE_BIN || 'libreoffice';
  try { await promisify(execFile)(binary, ['--headless', '--version'], { timeout: 15000, windowsHide: true }); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    context.skip('LibreOffice is not installed on this host; Docker conversion must be verified before deployment.'); return;
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mathlens-word-test-'));
  try {
    for (const shapes of [false, true]) {
      const input = path.join(dir, `paper-${shapes}.docx`);
      await fs.writeFile(input, await sourceDocx({ shapes }));
      const rendered = await docxToVisualPdf(input);
      try {
        const pdf = await PDFDocument.load(await fs.readFile(rendered.pdfPath));
        assert.ok(pdf.getPageCount() >= 2);
        assert.ok(imageCount(pdf) >= 2);
      } finally { await rendered.cleanup(); }
    }
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});


test('a provider-repeated question number is not duplicated in public text', () => {
  const value = transcript();
  value.items[0].text = '1. Identify the intersection.';
  assert.equal(formatTranscript(value).plainText, '1. Identify the intersection.');
});


test('clipping evidence at crop edges is detected; padding keeps complete Venn curves', async () => {
  const source = await pagePng();
  const clipped = await sharp(source).extract({ left: 100, top: 320, width: 350, height: 100 }).png().toBuffer();
  assert.equal(await cropTouchesInk(clipped), true);
  const result = await extractVisualAssets([source], twoPageResult(), async (data) => {
    assert.equal(await cropTouchesInk(data), false, 'padded Venn crop must include the complete circles');
    return 'padded';
  });
  assert.equal(result.pages[0].fallback, false);
  assert.ok(result.assets[0].cropBox[2] > result.assets[0].box[2]);
});
