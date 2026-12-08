import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSync } from 'fontkit';
import { exportDocument, blockContent, readableText } from './exportFormat.js';
const failure = (message, code = 'VISUAL_RECONSTRUCTION', status = 409) => Object.assign(new Error(message), { code, status });
export function pdfFont(required = '') {
  const font = [process.env.PDF_FONT_PATH, fileURLToPath(new URL('../../assets/fonts/DejaVuSans.ttf', import.meta.url)), '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    process.env.LIBREOFFICE_BIN && path.resolve(path.dirname(process.env.LIBREOFFICE_BIN), '../Fonts/DejaVuSans.ttf'),
    'C:/Windows/Fonts/DejaVuSans.ttf', 'C:/Windows/Fonts/seguisym.ttf'].find(p => {
    if (!p || !fs.existsSync(p)) return false;
    try {
      const face = openSync(p);
      if ([...required].some(c => !/\s/u.test(c) && !face.hasGlyphForCodePoint(c.codePointAt(0)))) return false;
      return [...'ABCxyz0123\u2229\u222a\u2208\u2209\u2205\u221a\u2211\u222b\u2264\u2265\u2260\u03c0\u03b8\u00b2\u2081'].every(c => face.hasGlyphForCodePoint(c.codePointAt(0)));
    } catch { return false; }
  });
  if (!font) throw failure('PDF export requires a font covering mathematical Unicode symbols. Install DejaVu Sans or set PDF_FONT_PATH to a compatible TTF.', 'VISUAL_FONT_MISSING', 503);
  return font;
}

// Whole-format editing has no stable region IDs. Preserve block links only when
// paragraph boundaries still agree; never guess a diagram's new question.
export function exportBlocks(scan) {
  const blocks = (scan.blocks || []).map(b => ({ ...(b.toObject ? b.toObject() : b) }));
  const field = scan.exportRepresentation || 'plainText';
  if (!blocks.length) return [{ page: 1, order: 0, text: scan[field] || scan.plainText || '' }];
  const original = blocks.map(b => b[field === 'plainText' ? 'text' : field] || '').filter(Boolean).join('\n\n');
  const saved = String(scan[field] || '');
  if (original === saved || (!scan.exportRepresentation && field === 'plainText' && !saved)) return blocks;
  if (!saved.trim()) return blocks.map(block => ({ ...block, text: field === 'latex' ? block.text : '', latex: '', edited: true }));
  const parts = saved.split(/\n\s*\n/);
  const populated = blocks.filter(b => field !== 'latex' || b.latex);
  const paragraphCounts = populated.map(block => String(block[field === 'plainText' ? 'text' : field] || block.text || '').split(/\n\s*\n/).length);
  if (parts.length !== paragraphCounts.reduce((sum, count) => sum + count, 0)) throw failure('Edits changed paragraph boundaries, so diagram associations need review. Keep the original paragraph boundaries, or export Original layout PDF.');
  let offset = 0;
  populated.forEach((block, index) => {
    const editedText = parts.slice(offset, offset + paragraphCounts[index]).join('\n\n');
    offset += paragraphCounts[index];
    const before = field === 'latex' ? block.latex : block.text;
    if (before === editedText) return;
    const oldNumber = block.text?.match(/^\s*(\d+)[.)]\s/);
    const newNumber = editedText.match(/^\s*(\d+)[.)]\s/);
    if (field !== 'latex' && oldNumber && newNumber && oldNumber[1] !== newNumber[1]) {
      throw failure('Question order changed. Diagram links need review; restore question order or export Original layout PDF.');
    }
    block.originalLatex = block.latex;
    if (field !== 'latex') block.text = editedText;
    // The saved representation is authoritative, including cleared equations.
    block.latex = field === 'latex' ? editedText : '';
    block.edited = true;
  });
  return blocks;
}

export async function prepareExport(scan, readAsset) {
  const blocks = exportBlocks(scan);
  const visual = scan.visual || {};
  if (visual.pdfFileId && visual.version !== 2) throw failure('This older scan has no diagram associations. Export Original layout PDF or re-import it to reconstruct.');
  const pages = visual.pages?.length ? visual.pages : [...new Set(blocks.map(b => b.page || 1))].map(number => ({ number }));
  const fallbackPages = new Set(pages.filter(page => page.fallback).map(page => page.number));
  const assets = (visual.assets || []).filter(asset => !fallbackPages.has(asset.page));
  if (assets.some(a => !blocks.some(b => b.id === a.blockId && (b.page || 1) === a.page))) {
    throw failure('A diagram has no matching question block. Export Original layout PDF or re-import this scan.');
  }
  // Read ALL assets before emitting headers/bytes; missing diagrams never yield a partial PDF.
  const bytes = new Map();
  for (const asset of assets) bytes.set(asset.id, await readAsset(asset.fileId));
  for (const page of pages) {
    if (page.fallback) bytes.set(`page-${page.number}`, await readAsset(visual.pageFileIds[page.number - 1]));
  }
  return { blocks: blocks.map(block => ({ ...block, content: exportDocument(blockContent(block, scan)) })), pages, assets, bytes };
}

export async function reconstructPdf(scan, readAsset) {
  const { blocks, pages, assets, bytes } = await prepareExport(scan, readAsset);
  const doc = new PDFDocument({ autoFirstPage: false, margin: 42, size: 'A4' });
  const chunks = [];
  const completed = new Promise((resolve, reject) => { doc.on('data', b => chunks.push(b)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  const required = readableText(scan.title || '') + blocks.map(b => b.content.map(item => item.type === 'table'
    ? item.rows.flat(2).map(r => r.text).join('') : item.runs.map(r => r.text).join('')).join('')).join('');
  doc.font(pdfFont(required));
  const usable = 511;
  function space(height) { if (doc.y + height > doc.page.height - 42) doc.addPage(); }
  function image(data, caption, maxHeight = 570) {
    const img = doc.openImage(data);
    const width = Math.min(usable, img.width);
    const height = Math.min(maxHeight, img.height * width / img.width);
    const actualWidth = height * img.width / img.height;
    space(height + 34);
    const y = doc.y;
    doc.image(img, 42, y, { width: actualWidth, height });
    doc.y = y + height + 5;
    doc.fontSize(8).text(caption, { width: usable });
    doc.moveDown(0.6);
  }
  for (const page of pages) {
    doc.addPage();
    doc.fontSize(9).text(`${readableText(scan.title || 'MathLens AI')} - Source page ${page.number}`);
    doc.moveDown();
    const pageBlocks = blocks.filter(b => (b.page || 1) === page.number);
    for (const block of pageBlocks) {
      for (const item of block.content) {
        if (item.type === 'table') {
          doc.fontSize(10).table({ data: item.rows.map(row => row.map(cell => cell.map(run => run.text).join(''))), maxWidth: usable });
        } else {
          const size = item.type === 'heading' ? Math.max(12, 20 - item.level * 2) : 11;
          space(size * 3);
          doc.fontSize(size).text(item.runs.map(run => run.text).join(''), { width: usable, lineGap: 3 });
          doc.moveDown(0.6);
        }
      }
      const blockAssets = assets.filter(a => a.blockId === block.id);
      const remaining = doc.page.height - 42 - doc.y;
      const maxHeight = blockAssets.length > 1
        ? Math.max(90, Math.min(180, Math.floor(remaining / blockAssets.length) - 34))
        : 570;
      for (const asset of blockAssets) image(bytes.get(asset.id), `${asset.kind} - source page ${page.number}`, maxHeight);
    }
    if (page.fallback) image(bytes.get(`page-${page.number}`), `Layout uncertain: full source page ${page.number} retained with its transcription. Original graphics do not include OCR edits.`);
  }
  doc.end();
  return completed;
}
