import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { sourceDocx } from './fixtures/mathPaper.js';
import { validateDocx } from '../src/services/validateDocx.js';

test('DOCX validation accepts embedded pictures and shapes; rejects external fetches, active objects and oversized XML', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mathlens-zip-'));
  const file = path.join(dir, 'paper.docx');
  try {
    await fs.writeFile(file, await sourceDocx({ shapes: true }));
    await validateDocx(file);
    const cases = [
      ['word/_rels/document.xml.rels', '<Relationships><Relationship TargetMode="External" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="http://169.254.169.254/"/></Relationships>'],
      ['word/_rels/document.xml.rels', Buffer.from('\ufeff<Relationships><Relationship TargetMode="Ex&#116;ernal" Type="image" Target="file:///etc/passwd"/></Relationships>', 'utf16le')],
      ['word/document.xml', '<!DOCTYPE data [<!ENTITY e SYSTEM "file:///etc/passwd">]><document/>'],
      ['word/vbaProject.bin', 'active object'],
      ['word/document.xml', 'x'.repeat(8 * 1024 * 1024 + 1)]
    ];
    for (const [name, content] of cases) {
      const zip = new JSZip(); zip.file('word/document.xml', '<document/>'); zip.file(name, content);
      await fs.writeFile(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
      await assert.rejects(validateDocx(file), { code: 'VISUAL_DOCX_UNSAFE' });
    }
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
