
import { Router } from 'express';
import PDFDocument from 'pdfkit';
import multer from 'multer';
import sharp from 'sharp';
import { processingCapacity, actionLimit } from '../middleware/limits.js';
import Scan from '../models/Scan.js';
import { requireAuth } from '../middleware/auth.js';
import { renderMarkdown } from '../services/markdown.js';
import { reconstructPdf } from '../services/reconstructedPdf.js';
import { visualAssetBytes, visualPdfBytes } from '../services/visualDocuments.js';

import { reconstructDocx } from '../services/reconstructedDocx.js';
import { readableText } from '../services/exportFormat.js';

const router = Router();
router.use(requireAuth, actionLimit);
const exportCapacity = processingCapacity(2);

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 20 * 1024 * 1024,
    files: 20
  }
});

const esc = s =>
  String(s || '').replace(
    /[&<>\"]/g,
    c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;'
    }[c])
  );

const filename = s =>
  String(s || 'scan')
    .replace(/[^a-z0-9._-]+/gi, '_')
    .slice(0, 80);

function readableQuestions(scan) {
  if (
    !Array.isArray(scan.questions) ||
    !scan.questions.length
  ) {
    return '';
  }

  return scan.questions.map(
    (question, index) => {
      const number =
        question.number || index + 1;

      const lines = [
        `Question ${number}`,
        String(question.question || '').trim()
      ];

      const options = Array.isArray(
        question.options
      ) ? question.options : [];

      options.forEach(
        (option, optionIndex) => {
          const label = String.fromCharCode(
            65 + optionIndex
          );

          const text =
            typeof option === 'string'
              ? option
              : option.text || option.label || '';

          if (text) {
            lines.push(`(${label}) ${text}`);
          }
        }
      );

      return lines.filter(Boolean).join('\n');
    }
  ).join('\n\n');
}

const recognized = scan => readableText(scan.plainText || readableQuestions(scan) || '');

router.post(
  '/images-pdf',
  exportCapacity,
  (req, res, next) => {
    let bytes = 0;
    req.on('data', chunk => { bytes += chunk.length; if (bytes > 40 * 1024 * 1024) req.destroy(); });
    if (Number(req.get('content-length')) > 40 * 1024 * 1024) return res.status(413).json({ error: 'Choose images totaling less than 40 MB.' });
    next();
  },
  imageUpload.array('images', 20),
  async (req, res, next) => {
    try {
      if (!req.files?.length) {
        return res.status(400).json({
          error: 'Choose at least one image.'
        });
      }

      const invalid = req.files.find(
        file => ![
          'image/jpeg',
          'image/png'
        ].includes(file.mimetype)
      );

      if (invalid) {
        return res.status(415).json({
          error: 'Only image files can be added to a PDF.'
        });
      }

      for (const file of req.files) {
        try { file.buffer = await sharp(file.buffer, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer(); }
        catch { return res.status(422).json({ error: 'An image is damaged or exceeds 40 megapixels. Choose a smaller image.' }); }
      }

      res
        .type('application/pdf')
        .attachment('mathlens-images.pdf');

      const doc = new PDFDocument({
        autoFirstPage: false,
        margin: 0
      });

      doc.pipe(res);

      for (const file of req.files) {
        const image = doc.openImage(
          file.buffer
        );

        const pageWidth = 595.28;
        const pageHeight = 841.89;

        const scale = Math.min(
          pageWidth / image.width,
          pageHeight / image.height
        );

        const width = image.width * scale;
        const height = image.height * scale;

        doc.addPage({
          size: 'A4',
          margin: 0
        });

        doc.image(
          image,
          (pageWidth - width) / 2,
          (pageHeight - height) / 2,
          { width, height }
        );
      }

      doc.end();
    } catch (e) {
      next(e);
    }
  }
);

router.get(
  '/:scanId/:format',
  exportCapacity,
  async (req, res, next) => {
    try {
      const scan = await Scan.findOne({
        _id: req.params.scanId,
        user: req.user._id
      });

      if (!scan) {
        return res.status(404).json({
          error: 'Scan not found'
        });
      }

      const f = req.params.format.toLowerCase();
      const base = filename(scan.title);

      if (f === 'json') {
        return res
          .attachment(`${base}.json`)
          .json(scan.toObject());
      }

      if (f === 'txt') {
        return res
          .type('text/plain')
          .attachment(`${base}.txt`)
          .send(scan.plainText);
      }

      if (f === 'md') {
        return res
          .type('text/markdown')
          .attachment(`${base}.md`)
          .send(scan.markdown);
      }

      if (f === 'tex') {
        return res
          .type('application/x-tex')
          .attachment(`${base}.tex`)
          .send(scan.latex);
      }

      if (f === 'html') {
        const content = await renderMarkdown(
          recognized(scan)
        );

        const html =
          `<!doctype html><html><head><meta charset="utf-8"><title>${esc(scan.title)}</title><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/katex.min.css"><style>body{font:16px system-ui;max-width:900px;margin:40px auto;line-height:1.6;padding:0 20px}.content{white-space:pre-wrap}pre{white-space:pre-wrap;background:#f5f6f8;padding:12px;border-radius:8px}code{font-family:monospace}</style></head><body><h1>${esc(scan.title)}</h1><div class="content">${content}</div></body></html>`;

        return res
          .type('html')
          .attachment(`${base}.html`)
          .send(html);
      }

      if (f === 'original-pdf') {
        if (!scan.visual?.pdfFileId) return res.status(404).json({ error: 'No original layout is stored for this scan.' });
        return res.type('application/pdf').attachment(`${base}-original.pdf`).send(await visualPdfBytes(scan.visual));
      }

      if (f === 'pdf' || f === 'docx') {
        const buffer = f === 'pdf' ? await reconstructPdf(scan, visualAssetBytes) : await reconstructDocx(scan, visualAssetBytes);
        return res.type(f === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
          .attachment(base + '-reconstructed.' + f).send(buffer);
      }

      return res.status(400).json({
        error:
          'Supported: json, txt, md, tex, html, pdf, original-pdf, docx'
      });
    } catch (e) {
      next(e);
    }
  }
);

router.post(
  '/:scanId/:format',
  exportCapacity,
  async (req, res, next) => {
    try {
      const scan = await Scan.findOne({
        _id: req.params.scanId,
        user: req.user._id
      });

      if (!scan) {
        return res.status(404).json({
          error: 'Scan not found'
        });
      }

      const format =
        req.params.format.toLowerCase();

      if (!['pdf', 'docx'].includes(format)) {
        return res.status(400).json({
          error:
            'Solution export supports PDF and DOCX.'
        });
      }

      const solution = req.body?.solution;
      if (typeof solution !== 'string' || !solution.trim() || solution.length > 100000) {
        return res.status(400).json({ error: 'Provide a solution between 1 and 100,000 characters.' });
      }
      const document = { title: scan.title + ' ? Solution', plainText: solution };
      const buffer = format === 'pdf' ? await reconstructPdf(document) : await reconstructDocx(document);
      return res.type(format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
        .attachment(filename(scan.title) + '-solution.' + format).send(buffer);
    } catch (e) {
      next(e);
    }
  }
);

export default router;
