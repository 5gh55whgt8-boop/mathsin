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
  function imageRow(entries, columns, maxHeight) {
    const gutter = 12;
    const cellWidth = (usable - gutter * (columns - 1)) / columns;
    doc.fontSize(8);
    const cells = entries.map(({ data, caption }) => {
      const img = doc.openImage(data);
      const scale = Math.min(1, cellWidth / img.width, maxHeight / img.height);
      const height = img.height * scale;
      const captionHeight = doc.heightOfString(caption, { width: cellWidth });
      return { img, caption, width: img.width * scale, height, total: height + 3 + captionHeight };
    });
    const rowHeight = Math.max(...cells.map(cell => cell.total));
    space(rowHeight);
    const top = doc.y;
    cells.forEach((cell, index) => {
      const left = 42 + index * (cellWidth + gutter);
      doc.image(cell.img, left, top, { width: cell.width, height: cell.height });
      doc.text(cell.caption, left, top + cell.height + 3, { width: cellWidth });
    });
    doc.x = 42;
    doc.y = top + rowHeight + 6;
  }

  doc.addPage();
  doc.fontSize(13).text(readableText(scan.title || 'MathLens AI'), { width: usable });
  for (const page of pages) {
    const pageBlocks = blocks.filter(b => (b.page || 1) === page.number);
    if (!page.fallback && !pageBlocks.some(b => b.content.length || assets.some(a => a.blockId === b.id))) continue;
    space(50);
    doc.y += 6;
    doc.fontSize(9).text(`Source page ${page.number}`, { width: usable });
    doc.y += 3;
    for (const block of pageBlocks) {
      for (const item of block.content) {
        if (item.type === 'table') {
          doc.fontSize(10).table({ data: item.rows.map(row => row.map(cell => cell.map(run => run.text).join(''))), maxWidth: usable });
        } else {
          const size = item.type === 'heading' ? Math.max(12, 20 - item.level * 2) : 11;
          space(size * 1.5);
          doc.fontSize(size).text(item.runs.map(run => run.text).join(''), { width: usable, lineGap: 1.5 });
          doc.y += 4;
        }
      }
      const blockAssets = assets.filter(a => a.blockId === block.id);
      const columns = blockAssets.length > 1 ? 2 : 1;
      let maxHeight = 570;
      if (columns === 2) {
        const rows = Math.ceil(blockAssets.length / columns);
        const available = doc.page.height - doc.page.margins.bottom - doc.y;
        const fit = Math.floor(available / rows) - 20;
        // Keep a small set together when it fits at a readable size.
        maxHeight = fit >= 120 ? Math.min(180, fit) : 180;
      }
      for (let offset = 0; offset < blockAssets.length; offset += columns) {
        const row = blockAssets.slice(offset, offset + columns).map(asset => ({
          data: bytes.get(asset.id), caption: `${asset.kind} - source page ${page.number}`
        }));
        imageRow(row, columns, maxHeight);
      }
    }
    if (page.fallback) imageRow([{
      data: bytes.get(`page-${page.number}`),
      caption: `Layout uncertain: full source page ${page.number} retained with its transcription. Original graphics do not include OCR edits.`
    }], 1, 570);
  }
  doc.end();
  return completed;
}
