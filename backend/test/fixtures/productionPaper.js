import sharp from 'sharp';
import PDFKit from 'pdfkit';
import { pdfFont } from '../../src/services/reconstructedPdf.js';
import { readableText } from '../../src/services/exportFormat.js';

export async function productionPaper() {
  const images = new Map();
  const svg = body => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="380"><rect width="640" height="380" fill="white"/>' + body + '</svg>');
  const circles = '<g stroke="#182842" stroke-width="3" fill="none"><circle cx="255" cy="190" r="120"/><circle cx="385" cy="190" r="120"/></g><g font-size="26" font-family="sans-serif"><text x="190" y="195">A</text><text x="430" y="195">B</text></g>';
  images.set('intersection', await sharp(svg('<defs><clipPath id="c"><circle cx="255" cy="190" r="120"/></clipPath></defs><circle cx="385" cy="190" r="120" fill="#79BFEA" clip-path="url(#c)"/>' + circles)).flatten({ background: "white" }).png().toBuffer());
  images.set('union', await sharp(svg('<g fill="#79BFEA"><circle cx="255" cy="190" r="120"/><circle cx="385" cy="190" r="120"/></g>' + circles)).flatten({ background: "white" }).png().toBuffer());
  images.set('graph', await sharp(svg('<g stroke="#182842" stroke-width="3"><path d="M70 310H590M120 350V30"/><path d="M120 290Q300 290 500 65" stroke="#2260B9" fill="none"/></g><g font-size="24" font-family="sans-serif"><text x="580" y="345">x</text><text x="80" y="40">y</text><text x="390" y="100">y = x²</text><text x="90" y="335">0</text></g>')).flatten({ background: "white" }).png().toBuffer());
  const blocks = [
    { id: 'p1-b0', page: 1, order: 0, text: '1. **Intersection question**: identify $A \\cap B$. Explain the blue overlap.', latex: 'A \\cap B' },
    { id: 'p2-b0', page: 2, order: 0, text: '2. **Union question**: identify $A \\cup B$. Find $\\frac{1+\\sqrt{x_1}}{\\frac{\\alpha^2}{\\beta}}$.', latex: '\\frac{1+\\sqrt{x_1}}{\\frac{\\alpha^2}{\\beta}}' },
    { id: 'p3-b0', page: 3, order: 0, text: '3. **Graph question**: sketch $y=x^2$. Compare $\\int_0^1 x^2\\,dx$ with $\\sum_{i=1}^{3} i$.\n\n| x | y |\n| --- | --- |\n| 1 | 1 |\n| 2 | 4 |', latex: 'y=x^2' }
  ];
  const scan = { title: 'Production mathematics paper', blocks, plainText: blocks.map(b => b.text).join('\n\n'), latex: blocks.map(b => b.latex).join('\n\n'),
    visual: { version: 2, pdfFileId: 'original', pageCount: 3, pageFileIds: [], pages: [1, 2, 3].map(number => ({ number })),
      assets: [...images.keys()].map((id, index) => ({ id, fileId: id, kind: id === 'graph' ? 'graph' : 'venn', page: index + 1, blockId: blocks[index].id })) } };
  const doc = new PDFKit({ autoFirstPage: false, size: 'A4', margin: 42 });
  const chunks = [];
  const output = new Promise((resolve, reject) => { doc.on('data', b => chunks.push(b)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  doc.font(pdfFont());
  for (const [index, data] of [...images.values()].entries()) {
    doc.addPage().fontSize(15).text('MathLens mathematics paper — page ' + (index + 1));
    doc.moveDown().fontSize(11).text(readableText(blocks[index].text), { lineGap: 4 });
    doc.image(data, 42, 270, { width: 500 });
  }
  doc.end();
  return { scan, images, source: await output };
}
