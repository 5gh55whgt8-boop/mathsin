import sharp from 'sharp';
import PDFKit from 'pdfkit';
import { formatTranscript, mergePageResults } from '../../src/services/ocrFormat.js';
import { pdfFont } from '../../src/services/reconstructedPdf.js';
export const symbols = 'A \u2229 B, A \u222a B, \u2208 \u2209 \u2205 \u221ax \u2211 \u222b \u2264 \u2265 \u2260 \u03c0 \u03b8 x\u00b2 x\u2081';
export function transcript(page = 1, kind = 'diagram') {
  const text = page === 1 ? `Identify A \u2229 B. ${symbols} [Diagram description: overlapping sets A and B.]` : 'Find the slope. [Diagram description: graph of y = x.]';
  const result = { title: 'Mathematics paper', inventory: [{ number: String(page), optionLabels: [] }], items: [
    { kind: 'question', number: String(page), text, latex: page === 1 ? String.raw`A \cap B,\quad x^2+\sqrt{x}=\pi` : 'y=x', options: [] }
  ], visualRegions: [{ blockIndex: 0, kind, box: [0.1, 0.25, 0.7, 0.65], confidence: 0.95 }], warnings: [] };
  if (page === 2) {
    result.inventory.push({ number: '3', optionLabels: [] });
    result.items.push({ kind: 'question', number: '3', text: 'Simplify x\u00b2 + 2x + 1.', latex: 'x^2+2x+1', options: [] });
  }
  return result;
}
export function twoPageResult() {
  return mergePageResults([1, 2].map(n => ({ parsed: formatTranscript(transcript(n)), provider: 'fixture', model: 'fixture', pageNumber: n })), 'paper.pdf').parsed;
}
export async function pagePng(page = 1) {
  const svg = page === 1 ? '<circle cx="210" cy="400" r="100"/><circle cx="340" cy="400" r="100"/><text x="160" y="390">A</text><text x="370" y="390">B</text>' : '<path d="M100 600 V250 M100 600 H500 M100 600 L450 280"/><text x="460" y="590">x</text><text x="110" y="265">y</text>';
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="840"><rect width="600" height="840" fill="white"/><g fill="none" stroke="black" stroke-width="3">${svg}</g></svg>`)).png().toBuffer();
}

export async function sourcePdf() {
  const doc = new PDFKit({ autoFirstPage: false, margin: 40, size: [600, 840] });
  const chunks = [];
  const done = new Promise((resolve, reject) => { doc.on('data', b => chunks.push(b)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  doc.font(pdfFont());
  doc.addPage();
  doc.fontSize(14).text('Mathematics question paper');
  doc.fontSize(12).text('1. Identify the intersection of sets A and B.');
  doc.text(symbols);
  doc.circle(210, 400, 100).stroke(); doc.circle(340, 400, 100).stroke();
  doc.text('A', 160, 390); doc.text('B', 370, 390);
  doc.addPage();
  doc.text('2. Find the slope of the graph y = x.', 40, 40);
  doc.moveTo(100, 600).lineTo(100, 250).moveTo(100, 600).lineTo(500, 600).moveTo(100, 600).lineTo(450, 280).stroke();
  doc.text('x', 480, 605); doc.text('y', 85, 250);
  doc.text('3. Simplify x\u00b2 + 2x + 1.', 40, 700);
  doc.end(); return done;
}

export async function sourceDocx({ shapes = false } = {}) {
  const { Document, Packer, Paragraph, ImageRun, PageBreak } = await import('docx');
  const diagram = await sharp(await pagePng(1)).extract({ left: 60, top: 210, width: 420, height: 336 }).png().toBuffer();
  const graph = await sharp(await pagePng(2)).extract({ left: 60, top: 210, width: 480, height: 420 }).png().toBuffer();
  const doc = new Document({ sections: [{ children: [
    new Paragraph('1. Identify the intersection of sets A and B.'),
    new Paragraph(symbols),
    new Paragraph({ children: [new ImageRun({ data: diagram, type: 'png', transformation: { width: 350, height: 280 } })] }),
    new Paragraph({ children: [new PageBreak()] }),
    new Paragraph('2. Find the slope of the graph y = x.'),
    new Paragraph({ children: [new ImageRun({ data: graph, type: 'png', transformation: { width: 350, height: 300 } })] })
  ] }] });
  const bytes = await Packer.toBuffer(doc);
  if (!shapes) return bytes;
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  let xml = await zip.file('word/document.xml').async('string');
  const drawing = '<w:p><w:r><w:pict><v:group xmlns:v="urn:schemas-microsoft-com:vml" style="width:260pt;height:140pt" coordsize="260,140"><v:oval style="position:absolute;left:10;top:10;width:150;height:120" filled="f" strokecolor="black"/><v:oval style="position:absolute;left:100;top:10;width:150;height:120" filled="f" strokecolor="black"/></v:group></w:pict></w:r></w:p>';
  xml = xml.replace('<w:sectPr', `${drawing}<w:sectPr`);
  zip.file('word/document.xml', xml);
  return zip.generateAsync({ type: 'nodebuffer' });
}
