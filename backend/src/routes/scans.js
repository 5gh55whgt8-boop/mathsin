
import { Router } from 'express';
import multer from 'multer';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import sharp from 'sharp';
import Scan from '../models/Scan.js';
import { processingCapacity, reserveScan, refundScan, commitScan, actionLimit } from '../middleware/limits.js';
import { requireAuth } from '../middleware/auth.js';
import { env } from '../config/env.js';
import { scanFile, scanImage, scanText } from '../services/openai.js';
import { detectImageMimeType } from '../services/imageFormat.js';
import {
  docxToVisualPdf,
  imageToVisualPdf,
  saveVisualPdf,
  deleteVisualFiles,
  streamVisualPage,
  visualPdfBytes,
  rejectLegacyTextExport
} from '../services/visualDocuments.js';

const uploadDir = path.resolve('uploads');
const scanStorageDir = path.resolve('storage/scans');

await fs.mkdir(uploadDir, { recursive: true });
await fs.mkdir(scanStorageDir, { recursive: true });

const upload = multer({
  dest: uploadDir,
  limits: { fileSize: env.maxFileSize }
});

const router = Router();
router.use(requireAuth);
router.get('/capabilities', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ visualDocumentVersion: 2 });
});
const capacity = processingCapacity();

function safeExt(originalName = '', mimeType = '') {
  const ext = path.extname(originalName).toLowerCase();
  if (/^\.[a-z0-9]{1,8}$/.test(ext)) return ext;

  const byMime = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/bmp': '.bmp'
  };

  return byMime[mimeType] || '';
}

function imageMimeType(file) {
  const mimeType = String(
    file?.mimetype || ''
  ).toLowerCase();

  if (mimeType === 'image/jpg') {
    return 'image/jpeg';
  }

  if ([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/bmp',
    'image/heic',
    'image/heif'
  ].includes(mimeType)) {
    return mimeType;
  }

  const ext = path.extname(
    file?.originalname || ''
  ).toLowerCase();

  const byExt = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.heic': 'image/heic',
    '.heif': 'image/heif'
  };

  return byExt[ext];
}

async function persistOriginal(req, sourceType) {
  if (
    sourceType !== 'image' ||
    !req.file?.path
  ) {
    return undefined;
  }

  const storedFile =
    `${crypto.randomUUID()}${safeExt(
      req.file.originalname,
      req.file.mimetype
    )}`;

  await fs.copyFile(
    req.file.path,
    path.join(scanStorageDir, storedFile)
  );

  return storedFile;
}

async function saveResult(
  req,
  result,
  sourceType,
  mimeType = req.file?.mimetype,
  visualInput = null
) {
  const p = result.parsed || {};

  const storedFile = await persistOriginal(
    req,
    sourceType
  );

  let visual;
  const scanId = new Scan()._id;

  try {
    if (visualInput) {
      visual = await saveVisualPdf({
        ...visualInput,
        name: req.file.originalname || 'scan.pdf',
        parsed: p,
        owner: req.user._id,
        scanId
      });
    }
  } catch (cause) {
    if (storedFile) {
      await fs.unlink(
        path.join(scanStorageDir, storedFile)
      ).catch(() => {});
    }
    throw cause;
  }

  let scan;

  try {
    scan = await Scan.create({
      _id: scanId,
      user: req.user._id,
      title: p.title ||
        req.file.originalname ||
        'Untitled scan',
      sourceType,
      mimeType,
      originalName: req.file.originalname,
      storedFile,
      ...(visual ? { visual } : {}),
      plainText: p.plainText || '',
      latex: p.latex || '',
      markdown: p.markdown || '',
      blocks: Array.isArray(p.blocks)
        ? p.blocks : [],
      questions: Array.isArray(p.questions)
        ? p.questions : [],
      warnings: [...(Array.isArray(p.warnings) ? p.warnings : []), ...(visual?.warnings || [])],
      model: result.model,
      provider: result.provider || 'gemini',
      ocrSource: 'cloud',
      recognitionMode: 'ai',
      raw: { responseId: result.rawId }
    });

    await commitScan(req);

    return scan;
  } catch (cause) {
    if (scan) {
      await scan.deleteOne().catch(() => {});
    }
    if (visual) {
      await deleteVisualFiles(visual);
    }
    if (storedFile) {
      await fs.unlink(
        path.join(scanStorageDir, storedFile)
      ).catch(() => {});
    }
    throw cause;
  }
}

router.post('/local', actionLimit, async (req, res, next) => {
  try {
    if (req.body.ownerId && req.body.ownerId !== String(req.user._id)) return res.status(403).json({ error: 'This local scan belongs to another account.' });
    const localSyncId = String(
      req.body.localSyncId || ''
    ).trim().slice(0, 100);

    if (localSyncId) {
      const existing = await Scan.findOne({
        user: req.user._id,
        'raw.localSyncId': localSyncId
      });

      if (existing) {
        return res.status(200).json({
          scan: existing
        });
      }
    }

    const plainText = String(
      req.body.plainText || ''
    ).trim();

    const markdown = String(
      req.body.markdown || plainText
    ).trim();

    if (!plainText && !markdown) {
      return res.status(400).json({
        error: 'Recognized text is required'
      });
    }

    const title = String(
      req.body.title || 'Local scan'
    ).trim().slice(0, 150) || 'Local scan';

    const latex = String(
      req.body.latex || ''
    ).trim();

    const blocks = Array.isArray(req.body.blocks)
      ? req.body.blocks.map(b => ({
          type: typeof b.type === 'string'
            ? b.type : 'text',
          text: String(b.text || ''),
          latex: typeof b.latex === 'string'
            ? b.latex : '',
          markdown: typeof b.markdown === 'string'
            ? b.markdown : '',
          confidence: typeof b.confidence === 'number'
            ? b.confidence : undefined
        }))
      : [];

    const questions = Array.isArray(
      req.body.questions
    ) ? req.body.questions : [];

    const warnings = Array.isArray(
      req.body.warnings
    ) ? req.body.warnings.map(
      w => String(w)
    ).slice(0, 20) : [];

    await reserveScan(req, res, error => { if (error) throw error; });
    if (!req.scanReserved) return;
    const scan = await Scan.create({
      user: req.user._id,
      title,
      sourceType: 'image',
      plainText,
      markdown,
      latex,
      blocks,
      questions,
      warnings,
      provider: 'mlkit',
      ocrSource: 'mlkit',
      recognitionMode: 'local',
      model: String(
        req.body.model || 'ML Kit Text Recognition'
      ).slice(0, 80),
      raw: {
        local: true,
        localSyncId: localSyncId || undefined
      }
    });

    await commitScan(req);
    res.status(201).json({ scan });
  } catch (e) {
    next(e);
  } finally {
    await refundScan(req);
  }
});

router.post(
  '/image',
  actionLimit,
  capacity,
  upload.single('file'),
  async (req, res, next) => {
    if (!req.file) {
      return res.status(400).json({
        error: 'file required'
      });
    }

    try {
      req.processingStarted = true;
      await reserveScan(req, res, error => { if (error) throw error; });
      if (!req.scanReserved) return;
      const mimeType = await detectImageMimeType(
        req.file.path,
        imageMimeType(req.file),
        req.file.originalname
      );

      if (!mimeType) {
        return res.status(415).json({
          error: 'A readable JPEG, PNG, WEBP, GIF or BMP image is required'
        });
      }

      const result = await scanImage(
        req.file.path,
        mimeType
      );

      let pdfBytes, previewBytes;

      try {
        previewBytes = await sharp(req.file.path, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
        pdfBytes = await imageToVisualPdf(
          req.file.path,
          mimeType
        );
      } catch (error) {
        console.warn(
          `[visual] image conversion unavailable: ${error.message}`
        );

        result.parsed.warnings = [
          ...(result.parsed.warnings || []),
          'Original image preview could not be preserved for this file format. Text recognition was saved.'
        ];
      }

      res.status(201).json({
        scan: await saveResult(
          req,
          result,
          'image',
          mimeType,
          pdfBytes ? { pdfBytes, previewBytes } : null
        )
      });
    } catch (e) {
      next(e);
    } finally {
      await refundScan(req);
      req.releaseProcessing?.();
      fs.unlink(req.file.path).catch(() => {});
    }
  }
);

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

async function detectDocumentType(file) {
  let head = Buffer.alloc(0);

  try {
    const handle = await fs.open(file.path, 'r');

    try {
      const buffer = Buffer.alloc(8);
      const { bytesRead } = await handle.read(
        buffer,
        0,
        buffer.length,
        0
      );

      head = buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  } catch {
    // Fall back to file extension and MIME.
  }

  if (
    head.toString('latin1', 0, 5) === '%PDF-'
  ) {
    return 'pdf';
  }

  const ext = path.extname(
    file.originalname || ''
  ).toLowerCase();

  const mime = String(
    file.mimetype || ''
  ).toLowerCase();

  if (
    head.length >= 4 &&
    head[0] === 0x50 &&
    head[1] === 0x4b &&
    (ext === '.docx' || mime === DOCX_MIME)
  ) {
    return 'docx';
  }

  if (
    ext === '.pdf' &&
    mime === 'application/pdf'
  ) {
    return 'pdf';
  }

  if (
    ext === '.txt' ||
    mime === 'text/plain'
  ) {
    return 'txt';
  }

  return '';
}

router.post(
  '/document',
  actionLimit,
  capacity,
  upload.single('file'),
  async (req, res, next) => {
    if (!req.file) {
      return res.status(400).json({
        error: 'file required'
      });
    }

    let rendered;

    try {
      req.processingStarted = true;
      await reserveScan(req, res, error => { if (error) throw error; });
      if (!req.scanReserved) return;
      const kind = await detectDocumentType(
        req.file
      );

      if (!kind) {
        return res.status(415).json({
          error: 'PDF, DOCX or TXT required'
        });
      }

      let result;

      if (kind === 'pdf') {
        await rejectLegacyTextExport(req.file.path);
        result = await scanFile(
          req.file.path,
          'application/pdf',
          req.file.originalname
        );
      } else if (kind === 'txt') {
        const text = await fs.readFile(
          req.file.path,
          'utf8'
        );

        result = await scanText(
          text,
          req.file.originalname
        );
      } else {
        // Preserve the visuals separately from OCR.
        // Gemini still reads page images and
        // generates diagram descriptions and math.
        rendered = await docxToVisualPdf(
          req.file.path
        );

        result = await scanFile(
          rendered.pdfPath,
          'application/pdf',
          req.file.originalname
        );
      }

      const mimeType =
        kind === 'pdf'
          ? 'application/pdf'
          : kind === 'docx'
            ? DOCX_MIME
            : 'text/plain';

      const visualInput =
        kind === 'txt'
          ? null
          : {
              pdfPath:
                rendered?.pdfPath ||
                req.file.path
            };

      res.status(201).json({
        scan: await saveResult(
          req,
          result,
          kind === 'pdf' ? 'pdf' : 'document',
          mimeType,
          visualInput
        )
      });
    } catch (e) {
      if (
        /zip|central directory|end of data|docx/i.test(
          e?.message || ''
        ) &&
        !e.code
      ) {
        e.status = 422;
        e.message =
          'This document could not be read. Re-save it as DOCX or PDF and try again.';
      }

      next(e);
    } finally {
      await refundScan(req);
      req.releaseProcessing?.();
      await rendered?.cleanup();
      await fs.unlink(
        req.file.path
      ).catch(() => {});
    }
  }
);

router.get(
  '/:id/visual/pages/:page',
  async (req, res, next) => {
    try {
      const scan = await Scan.findOne({
        _id: req.params.id,
        user: req.user._id
      });

      if (!scan) {
        return res.status(404).json({
          error: 'Scan not found'
        });
      }

      const index = Number(
        req.params.page
      ) - 1;

      if (
        !Number.isInteger(index) ||
        index < 0 ||
        !scan.visual?.pageFileIds?.[index]
      ) {
        return res.status(404).json({
          error: 'Visual page not found'
        });
      }

      streamVisualPage(
        res,
        scan.visual.pageFileIds[index]
      );
    } catch (cause) {
      next(cause);
    }
  }
);

router.get('/:id/visual/assets/:asset', async (req, res, next) => {
  try {
    const scan = await Scan.findOne({ _id: req.params.id, user: req.user._id });
    const asset = scan?.visual?.assets?.find(item => item.id === req.params.asset);
    if (!asset) return res.status(404).json({ error: 'Document asset not found' });
    streamVisualPage(res, asset.fileId);
  } catch (cause) { next(cause); }
});

router.get(
  '/:id/visual/pdf',
  async (req, res, next) => {
    try {
      const scan = await Scan.findOne({
        _id: req.params.id,
        user: req.user._id
      });

      if (!scan) {
        return res.status(404).json({
          error: 'Scan not found'
        });
      }

      if (!scan.visual?.pdfFileId) {
        return res.status(404).json({
          error: 'This scan has no preserved document'
        });
      }

      const pdf = await visualPdfBytes(
        scan.visual
      );

      return res
        .type('application/pdf')
        .set('Cache-Control', 'private, no-store')
        .send(pdf);
    } catch (cause) {
      next(cause);
    }
  }
);

router.get('/', async (req, res, next) => {
  try {
    const bounded = (value, fallback, max) => Number.isFinite(Number(value)) ? Math.min(max, Math.max(1, Math.floor(Number(value)))) : fallback;
    const page = bounded(req.query.page || 1, 1, 100000);
    const limit = bounded(req.query.limit || 20, 20, 50);
    const search = String(req.query.search || '').slice(0, 200).replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');

    const q = { user: req.user._id };

    if (['image', 'pdf', 'document'].includes(req.query.type)) q.sourceType = req.query.type;
    if (req.query.type === 'ocr') q.recognitionMode = 'local';
    if (req.query.favorite === 'true') {
      q.favorite = true;
    }

    if (req.query.search) {
      q.$or = [
        {
          title: new RegExp(
            search,
            'i'
          )
        },
        {
          plainText: new RegExp(
            search,
            'i'
          )
        },
        {
          tags: new RegExp(
            search,
            'i'
          )
        }
      ];
    }

    const [items, total] = await Promise.all([
      Scan.find(q)
        .sort(req.query.sort === 'name' ? { title: 1, _id: 1 } : { createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Scan.countDocuments(q)
    ]);

    res.json({
      items,
      total,
      page,
      pages: Math.ceil(total / limit)
    });
  } catch (e) {
    next(e);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const scan = await Scan.findOne({
      _id: req.params.id,
      user: req.user._id
    });

    if (!scan) {
      return res.status(404).json({
        error: 'Scan not found'
      });
    }

    res.json({ scan });
  } catch (e) {
    next(e);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const allowed = [
      'title',
      'exportRepresentation',
      'plainText',
      'latex',
      'markdown',
      'tags',
      'favorite'
    ];

    const patch = Object.fromEntries(
      Object.entries(req.body).filter(
        ([k]) => allowed.includes(k)
      )
    );

    const editedField = ['plainText', 'markdown', 'latex'].find(field => Object.hasOwn(patch, field));
    if (editedField) patch.exportRepresentation = ['plainText', 'markdown', 'latex'].includes(patch.exportRepresentation) ? patch.exportRepresentation : editedField;
    else delete patch.exportRepresentation;

    const scan = await Scan.findOneAndUpdate(
      {
        _id: req.params.id,
        user: req.user._id
      },
      patch,
      { new: true, runValidators: true }
    );

    if (!scan) {
      return res.status(404).json({
        error: 'Scan not found'
      });
    }

    res.json({ scan });
  } catch (e) {
    next(e);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const scan = await Scan.findOne({
      _id: req.params.id,
      user: req.user._id
    });

    if (!scan) {
      return res.status(404).json({
        error: 'Scan not found'
      });
    }

    if (scan.storedFile) {
      fs.unlink(
        path.join(
          scanStorageDir,
          scan.storedFile
        )
      ).catch(() => {});
    }

    await deleteVisualFiles(scan.visual);
    await scan.deleteOne();

    res.status(204).end();
  } catch (e) {
    next(e);
  }
});

export default router;
