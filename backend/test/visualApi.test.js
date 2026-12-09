import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ensureScanIndexes } from '../src/services/scanIndexes.js';
import { once } from 'node:events';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import PDFKit from 'pdfkit';
import { PDFDocument, PDFRawStream, PDFName } from 'pdf-lib';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { sourcePdf, transcript, pagePng } from './fixtures/mathPaper.js';
import { env } from '../src/config/env.js';

async function findPoppler() {
  if (process.env.PDFTOPPM_BIN) return process.env.PDFTOPPM_BIN;
  if (process.platform !== 'win32') return 'pdftoppm';
  const root = fileURLToPath(new URL('../node_modules/node-poppler-win32/src/lib', import.meta.url));
  try {
    const [version] = await fs.readdir(root);
    return path.join(root, version, 'Library/bin/pdftoppm.exe');
  } catch { return 'pdftoppm'; }
}

test('HTTP import/store/reconnect/authenticated preview/edited reconstruction/original export/delete, with real MongoDB and Poppler', { timeout: 180000 }, async t => {
  process.env.PDFTOPPM_BIN = await findPoppler();
  const mongo = await MongoMemoryServer.create({ binary: { version: '8.2.6', downloadDir: fileURLToPath(new URL('../node_modules/.cache/mongodb-memory-server/', import.meta.url)) } });
  const uri = mongo.getUri();
  let server;
  const fetchHttp = globalThis.fetch;
  const { geminiKeys: oldKeys, geminiTextModels: oldTextModels, geminiVisionModels: oldVisionModels } = env;
  try {
    await mongoose.connect(uri);
    env.geminiKeys = ['fixture-only']; env.geminiTextModels = ['fixture-only']; env.geminiVisionModels = ['fixture-only'];
    // Only the external provider is stubbed. Rendering, routes, auth, BSON,
    // GridFS, persistence across reconnect, crops and PDFs are real.
    globalThis.fetch = async (url, options) => {
      assert.ok(String(url).startsWith('https://generativelanguage.googleapis.com/'));
      if (options.method === 'GET') return { ok: true, json: async () => ({ supportedGenerationMethods: ['generateContent'] }) };
      const body = JSON.parse(options.body);
      const prompt = body.contents[0].parts.find(p => p.text)?.text || '';
      const textOnly = prompt.includes('This source is text only.');
      const page = Number(prompt.match(/Page: (\d+)/)?.[1] || 1);
      return { ok: true, status: 200, json: async () => ({ responseId: 'fixture', candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(textOnly ? { title: 'Plain', inventory: [], items: [{ kind: 'text', number: '', text: 'Plain text retained', latex: '', options: [] }], visualRegions: [], warnings: [] } : transcript(page)) }] } }] }) };
    };
    const { app } = await import('../src/server.js');
    globalThis.fetch = fetchHttp;
    const { default: User } = await import('../src/models/User.js');
    const { default: Scan } = await import('../src/models/Scan.js');
    await Scan.init();
    await mongoose.connection.db.collection('scans').createIndex({ user: 1, 'raw.localSyncId': 1 }, { unique: true, sparse: true });
    await ensureScanIndexes(mongoose.connection.db);
    assert.ok(!(await mongoose.connection.db.collection('scans').listIndexes().toArray()).some(i => i.name === 'user_1_raw.localSyncId_1'));
    const [owner, stranger] = await User.create([
      { name: 'Owner', email: 'owner@example.test', passwordHash: 'test-only', trial: { scanLimit: 100 } },
      { name: 'Other', email: 'other@example.test', passwordHash: 'test-only' }
    ]);
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const token = user => jwt.sign({ sub: String(user._id) }, env.jwtSecret, { expiresIn: '10m' });
    const request = (route, options = {}, user = owner) => fetchHttp(`${base}${route}`, { ...options, headers: { ...(user ? { Authorization: `Bearer ${token(user)}` } : {}), ...options.headers } });
    assert.equal((await request('/health')).status, 200);
    assert.equal((await (await request('/health')).json()).features.visualDocuments, 2);
    assert.deepEqual(await (await request('/api/scans/capabilities')).json(), { visualDocumentVersion: 2 });
    assert.equal((await request('/api/scans/capabilities', {}, null)).status, 401);
    const legacy = new PDFKit();
    const legacyChunks = [];
    legacy.on('data', chunk => legacyChunks.push(chunk));
    const legacyEnd = once(legacy, 'end');
    legacy.text('AI extracted text').text('[Diagram description: Overlapping sets.]');
    legacy.end();
    await legacyEnd;
    const legacyForm = new FormData();
    legacyForm.append('file', new Blob(legacyChunks, { type: 'application/pdf' }), 'old-export.pdf');
    const rejectedLegacy = await request('/api/scans/document', { method: 'POST', body: legacyForm });
    assert.equal(rejectedLegacy.status, 422);
    assert.equal((await rejectedLegacy.json()).code, 'VISUAL_LEGACY_TEXT_EXPORT');
    assert.equal((await User.findById(owner._id)).usage.scans, 0);
    const source = await sourcePdf();
    const artifacts = process.env.MATHLENS_EXPORT_ARTIFACTS;
    if (artifacts) {
      await fs.mkdir(artifacts, { recursive: true });
      await fs.writeFile(path.join(artifacts, 'MathLens-source.pdf'), source);
    }
    const form = new FormData(); form.append('file', new Blob([source], { type: 'application/pdf' }), 'paper.pdf');
    const imported = await request('/api/scans/document', { method: 'POST', body: form });
    const payload = await imported.json();
    assert.equal(imported.status, 201, JSON.stringify(payload));
    const scan = payload.scan;
    assert.equal(scan.visual.hasVisualContent, true);
    assert.equal(scan.visual.assets.length, 2);
    assert.equal(scan.visual.pageCount, 2);
    assert.deepEqual(scan.visual.assets.map(a => a.blockId), ['p1-b0', 'p2-b0']);
    const id = scan._id;
    await t.test('Library filters and weekly activity reflect the imported worksheet', async () => {
      const documents = await (await request('/api/scans?type=' + scan.sourceType + '&sort=name')).json();
      assert.ok(documents.items.some(item => item._id === id));
      const images = await (await request('/api/scans?type=image')).json();
      assert.ok(images.items.every(item => item.sourceType === 'image'));
      const metrics = await (await request('/api/workspace/stats')).json();
      assert.equal(metrics.activity.length, 7);
      assert.equal(metrics.activity.at(-1).date, new Date().toISOString().slice(0, 10));
      assert.ok(metrics.activity.at(-1).count >= 1);
    });
    const files = () => mongoose.connection.db.collection('mathlensVisuals.files');
    assert.equal(await files().countDocuments(), 5);
    assert.ok((await files().find({}).toArray()).every(f => f.metadata.owner === String(owner._id)));
    await t.test('HTTP Word export, LibreOffice import, stored diagrams and PDF reconstruction', { skip: !process.env.LIBREOFFICE_BIN }, async () => {
      const word = await request(`/api/exports/${id}/docx`);
      assert.equal(word.status, 200);
      assert.match(word.headers.get('content-type'), /wordprocessingml/);
      const wordBytes = Buffer.from(await word.arrayBuffer());
      if (artifacts) await fs.writeFile(path.join(artifacts, 'MathLens-sample.docx'), wordBytes);
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(wordBytes);
      assert.equal(Object.keys(zip.files).filter(name => /^word\/media\/.*\.png$/.test(name)).length, 2);
      const wordForm = new FormData();
      wordForm.append('file', new Blob([wordBytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 'exported-paper.docx');
      const importedWord = await request('/api/scans/document', { method: 'POST', body: wordForm });
      const wordBody = await importedWord.json();
      assert.equal(importedWord.status, 201, JSON.stringify(wordBody));
      assert.equal(wordBody.scan.visual.pageCount, 2);
      assert.equal(wordBody.scan.visual.assets.length, 2);
      const wordPdf = await request(`/api/exports/${wordBody.scan._id}/pdf`);
      assert.equal(wordPdf.status, 200);
      assert.equal((await PDFDocument.load(await wordPdf.arrayBuffer())).getPageCount(), 2);
      const wordOriginal = await request(`/api/exports/${wordBody.scan._id}/original-pdf`);
      assert.equal(wordOriginal.status, 200);
      assert.equal((await PDFDocument.load(await wordOriginal.arrayBuffer())).getPageCount(), 2);
      assert.equal((await request(`/api/scans/${wordBody.scan._id}`, { method: 'DELETE' })).status, 204);
      assert.equal(await files().countDocuments(), 5);
    });
    // Fail after all GridFS writes to verify rollback on scan-DB failure.
    const createScan = Scan.create;
    try {
      Scan.create = async () => { throw new Error('Injected scan write failure'); };
      const retry = new FormData(); retry.append('file', new Blob([source], { type: 'application/pdf' }), 'rollback.pdf');
      assert.equal((await request('/api/scans/document', { method: 'POST', body: retry })).status, 500);
      assert.equal(await files().countDocuments(), 5);
    } finally { Scan.create = createScan; }
    const txtForm = new FormData(); txtForm.append('file', new Blob(['Plain text retained'], { type: 'text/plain' }), 'plain.txt');
    const txt = await request('/api/scans/document', { method: 'POST', body: txtForm });
    assert.equal(txt.status, 201);
    const txtScan = (await txt.json()).scan;
    assert.equal(txtScan.plainText, 'Plain text retained');
    assert.ok(!txtScan.visual?.pdfFileId);
    assert.equal((await request(`/api/exports/${txtScan._id}/pdf`)).status, 200);
    await request(`/api/scans/${txtScan._id}`, { method: 'DELETE' });
    // Ordinary PNG scans preserve visuals even without Poppler on the host.
    const ppm = process.env.PDFTOPPM_BIN;
    process.env.PDFTOPPM_BIN = 'not-installed';
    try {
      const imageForm = new FormData(); imageForm.append('file', new Blob([await pagePng()], { type: 'image/png' }), 'scan.png');
      const image = await request('/api/scans/image', { method: 'POST', body: imageForm });
      const body = await image.json();
      assert.equal(image.status, 201, JSON.stringify(body));
      assert.equal(body.scan.visual.pageCount, 1);
      await request(`/api/scans/${body.scan._id}`, { method: 'DELETE' });
    } finally { process.env.PDFTOPPM_BIN = ppm; }
    assert.equal(await files().countDocuments(), 5);

    const scanned = await PDFDocument.create();
    for (const n of [1, 2]) {
      const image = await scanned.embedPng(await pagePng(n));
      scanned.addPage([600, 840]).drawImage(image, { x: 0, y: 0, width: 600, height: 840 });
    }
    const scannedForm = new FormData(); scannedForm.append('file', new Blob([await scanned.save()], { type: 'application/pdf' }), 'scanned.pdf');
    const scannedResponse = await request('/api/scans/document', { method: 'POST', body: scannedForm });
    assert.equal(scannedResponse.status, 201);
    const scannedResult = (await scannedResponse.json()).scan;
    assert.equal(scannedResult.visual.assets.length, 2);
    assert.equal((await request(`/api/exports/${scannedResult._id}/pdf`)).status, 200);
    await request(`/api/scans/${scannedResult._id}`, { method: 'DELETE' });
    assert.equal(await files().countDocuments(), 5);
    await mongoose.disconnect(); await mongoose.connect(uri);
    const reopened = await (await request(`/api/scans/${id}`)).json();
    assert.equal(reopened.scan.visual.assets.length, 2);
    const page = await request(`/api/scans/${id}/visual/pages/1`);
    assert.equal(page.status, 200); assert.match(page.headers.get('content-type'), /image\/png/);
    assert.ok((await page.arrayBuffer()).byteLength > 1000);
    assert.equal((await request(`/api/scans/${id}/visual/pages/1`, {}, null)).status, 401);
    assert.equal((await request(`/api/scans/${id}/visual/pages/1`, {}, stranger)).status, 404);
    assert.equal((await request(`/api/exports/${id}/pdf`, {}, stranger)).status, 404);
    const original = await request(`/api/exports/${id}/original-pdf`);
    assert.equal(original.status, 200);
    assert.deepEqual(Buffer.from(await original.arrayBuffer()), source);
    const edited = scan.plainText.replace('Identify', 'Describe');
    const update = await request(`/api/scans/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plainText: edited }) });
    assert.equal(update.status, 200);
    const saved = await Scan.findById(id);
    assert.equal(saved.exportRepresentation, 'plainText');
    const reconstructed = await request(`/api/exports/${id}/pdf`);
    assert.equal(reconstructed.status, 200);
    const output = Buffer.from(await reconstructed.arrayBuffer());
    if (artifacts) await fs.writeFile(path.join(artifacts, 'MathLens-sample.pdf'), output);
    const pdf = await PDFDocument.load(output);
    assert.equal(pdf.getPageCount(), 2);
    const images = pdf.context.enumerateIndirectObjects().filter(([, obj]) => obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Subtype'))?.toString() === '/Image');
    assert.ok(images.length >= 2);
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mathlens-pdf-check-'));
    try {
      const file = path.join(temp, 'edited.pdf');
      await fs.writeFile(file, output);
      const textTool = process.env.PDFTOPPM_BIN.replace(/pdftoppm(?:\.exe)?$/i, process.platform === 'win32' ? 'pdftotext.exe' : 'pdftotext');
      const { stdout } = await promisify(execFile)(textTool, ['-enc', 'UTF-8', file, '-']);
      assert.ok(stdout.includes('Describe'));
      assert.ok(!stdout.includes('Identify'));
      assert.doesNotMatch(stdout, /\\(?:frac|sqrt|begin|alpha|beta|cap|cup|int)\b|`{3}/);
      for (const symbol of ['\u2229', '\u222a', '\u2208', '\u2209', '\u2205', '\u221a', '\u2211', '\u222b', '\u03c0', '\u00b2', '\u2081']) assert.ok(stdout.includes(symbol), `PDF must retain ${symbol}`);
    } finally { await fs.rm(temp, { recursive: true, force: true }); }
    await files().deleteOne({ _id: new mongoose.Types.ObjectId(scan.visual.assets[0].fileId) });
    const missing = await request(`/api/exports/${id}/pdf`);
    assert.equal(missing.status, 503);
    assert.equal((await missing.json()).code, 'VISUAL_MISSING');
    const removed = await request(`/api/scans/${id}`, { method: 'DELETE' });
    assert.equal(removed.status, 204);
    assert.equal(await files().countDocuments(), 0);
    assert.equal(await mongoose.connection.db.collection('mathlensVisuals.chunks').countDocuments(), 0);
    assert.equal(await Scan.countDocuments(), 0);
  } finally {
    globalThis.fetch = fetchHttp;
    env.geminiKeys = oldKeys;
    env.geminiTextModels = oldTextModels;
    env.geminiVisionModels = oldVisionModels;
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect(); await mongo.stop();
  }
});
