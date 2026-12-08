import { Document, Packer, Paragraph, HeadingLevel, TextRun, ImageRun, Table, TableRow, TableCell, WidthType } from 'docx';
import sharp from 'sharp';
import { prepareExport } from './reconstructedPdf.js';
import { readableText } from './exportFormat.js';

const runs = value => value.flatMap(r => r.text.split(/\r?\n/).map((text, i) =>
  new TextRun({ text, break: i ? 1 : undefined, bold: r.bold, italics: r.italic, font: 'DejaVu Sans' })));
function contentParagraphs(content) {
  return content.map(item => item.type === 'table'
    ? new Table({ width: { size: 100, type: WidthType.PERCENTAGE },
      rows: item.rows.map((row, index) => new TableRow({ tableHeader: index === 0, cantSplit: true,
        children: row.map(cell => new TableCell({ children: [new Paragraph({ children: runs(cell) })] })) })) })
    : new Paragraph({ children: runs(item.runs), spacing: { after: 140, line: 280 },
      ...(item.type === 'heading' ? { heading: HeadingLevel['HEADING_' + Math.min(6, item.level)], keepNext: true } : {}) }));
}
export async function reconstructDocx(scan, readAsset) {
  const { blocks, pages, assets, bytes } = await prepareExport(scan, readAsset);
  const children = [new Paragraph({ text: readableText(scan.title || 'MathLens AI'), heading: HeadingLevel.TITLE })];
  async function appendImage(data, caption, maxHeight = 720) {
    const meta = await sharp(data).metadata();
    const scale = Math.min(1, 650 / meta.width, maxHeight / meta.height);
    children.push(new Paragraph({ children: [new ImageRun({ type: 'png', data,
      transformation: { width: Math.round(meta.width * scale), height: Math.round(meta.height * scale) },
      altText: { title: caption, description: caption, name: 'Source diagram' } })], keepNext: true }));
    children.push(new Paragraph({ children: [new TextRun({ text: caption, size: 18, color: '53647C' })], spacing: { after: 180 } }));
  }
  for (const [index, page] of pages.entries()) {
    children.push(new Paragraph({ text: 'Source page ' + page.number, heading: HeadingLevel.HEADING_2, pageBreakBefore: index > 0 }));
    for (const block of blocks.filter(b => (b.page || 1) === page.number)) {
      children.push(...contentParagraphs(block.content));
      const blockAssets = assets.filter(a => a.blockId === block.id);
      const maxHeight = blockAssets.length > 1 ? Math.max(155, Math.floor(620 / blockAssets.length)) : 720;
      for (const asset of blockAssets) await appendImage(bytes.get(asset.id), asset.kind + ' — source page ' + page.number, maxHeight);
    }
    if (page.fallback) await appendImage(bytes.get('page-' + page.number),
      'Layout uncertain: original source page retained with its transcription. Original graphics do not include OCR edits.');
  }
  return Packer.toBuffer(new Document({
    styles: { default: { document: { run: { font: 'DejaVu Sans', size: 22 }, paragraph: { spacing: { after: 140 } } } } },
    sections: [{ properties: { page: { margin: { top: 720, right: 720, bottom: 720, left: 720 } } }, children }]
  }));
}
