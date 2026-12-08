
/**
 * Visual document pipeline. OCR NEVER owns the diagram bytes.
 * - Canonical rendered PDF: vector lines, images, layout, page order
 * - Page PNGs: authenticated in-app preview; never used for PDF export
 * - MongoDB GridFS: durable binary storage independent of Render disk
 */
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { pathToFileURL } from 'node:url';
import { env } from '../config/env.js';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { validateDocx } from './validateDocx.js';

const exec = promisify(execFile);
const MAX_PAGES = 12;
const error = (message, code, status) =>
  Object.assign(new Error(message), { code, status });

export function describedDiagramCount(block) {
  const markers = String(block.text || '').match(/\[Diagram description:/gi)?.length || 0;
  return Math.max(markers, block.type === 'diagram' ? 1 : 0);
}

export async function rejectLegacyTextExport(pdfPath) {
  let pdf;
  try { pdf = await PDFDocument.load(await fs.readFile(pdfPath), { updateMetadata: false }); }
  catch { return; } // The OCR reader reports malformed or encrypted PDFs.
  if (pdf.getCreator() !== 'PDFKit') return;
  if (pdf.context.enumerateIndirectObjects().some(([, value]) =>
    value instanceof PDFRawStream && value.dict.get(PDFName.of('Subtype'))?.toString() === '/Image')) return;

  const poppler = process.env.PDFTOPPM_BIN || 'pdftoppm';
  const textTool = poppler.replace(/pdftoppm(\.exe)?$/i, 'pdftotext$1');
  let text;
  try {
    ({ stdout: text } = await exec(textTool === poppler ? 'pdftotext' : textTool,
      ['-enc', 'UTF-8', pdfPath, '-'], { timeout: 5000, maxBuffer: 1024 * 1024, windowsHide: true }));
  } catch { return; }
  if (/^AI extracted text\s*$/im.test(text) && describedDiagramCount({ text })) {
    throw error('This PDF is a text-only MathLens export. It contains diagram descriptions but no original images. Import the original question paper to preserve its diagrams.', 'VISUAL_LEGACY_TEXT_EXPORT', 422);
  }
}

export async function docxToVisualPdf(docxPath) {
  await validateDocx(docxPath);
  const dir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'mathlens-word-')
  );
  const source = path.join(dir, 'source.docx');
  const pdfPath = path.join(dir, 'source.pdf');
  const cleanup = () =>
    fs.rm(dir, { force: true, recursive: true });

  try {
    await fs.copyFile(docxPath, source);

    try {
      await exec(
        process.env.LIBREOFFICE_BIN || 'libreoffice',
        [
          `-env:UserInstallation=${pathToFileURL(path.join(dir, 'profile')).href}`,
          '--headless',
          '--convert-to',
          'pdf:writer_pdf_Export',
          '--outdir',
          dir,
          source
        ],
        {
          timeout: 120_000,
          maxBuffer: 1024 * 1024
        }
      );
    } catch (cause) {
      throw error(
        cause.code === 'ENOENT'
          ? 'DOCX rendering requires LibreOffice on the server. Import a PDF or enable the Docker deployment.'
          : 'Could not render this Word document. Try re-saving the DOCX or importing it as PDF.',
        'VISUAL_DOCX_RENDER',
        cause.code === 'ENOENT' ? 503 : 422
      );
    }

    try {
      await validatePdf(await fs.readFile(pdfPath));
    } catch (cause) {
      if (cause.code === 'VISUAL_PAGE_LIMIT') throw cause;
      throw error(
        'LibreOffice did not create a valid PDF from this DOCX.',
        'VISUAL_DOCX_RENDER',
        422
      );
    }

    return { pdfPath, cleanup };
  } catch (cause) {
    await cleanup();
    throw cause;
  }
}

export async function validatePdf(bytes) {
  let pdf;

  try {
    pdf = await PDFDocument.load(bytes);
  } catch {
    throw error(
      'Invalid or password-protected PDF.',
      'VISUAL_INVALID_PDF',
      422
    );
  }

  const pages = pdf.getPageCount();

  if (!pages) {
    throw error(
      'Document has no pages.',
      'VISUAL_EMPTY_PDF',
      422
    );
  }

  if (pages > MAX_PAGES) {
    throw error(
      `Document contains ${pages} pages. Maximum is ${MAX_PAGES}.`,
      'VISUAL_PAGE_LIMIT',
      413
    );
  }

  return pages;
}

export async function imageToVisualPdf(imagePath, mimeType) {
  let pngPath;
  let bytes = await fs.readFile(imagePath);
  let type = mimeType;

  if (!['image/png', 'image/jpeg'].includes(mimeType)) {
    const dir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'mathlens-image-')
    );

    try {
      pngPath = path.join(dir, 'image.png');

      await exec(
        process.env.IMAGEMAGICK_BIN || 'convert',
        [
          '-limit', 'memory', '128MiB',
          '-limit', 'map', '256MiB',
          `${imagePath}[0]`,
          '-auto-orient',
          '-strip',
          pngPath
        ],
        {
          timeout: 60_000,
          maxBuffer: 1024 * 1024
        }
      );

      bytes = await fs.readFile(pngPath);
      type = 'image/png';
    } finally {
      await fs.rm(dir, {
        recursive: true,
        force: true
      });
    }
  }

  const doc = await PDFDocument.create();

  const embedded = type === 'image/png'
    ? await doc.embedPng(bytes)
    : await doc.embedJpg(bytes);

  const scale = Math.min(
    1,
    595.28 / embedded.width,
    841.89 / embedded.height
  );

  const width = embedded.width * scale;
  const height = embedded.height * scale;

  const page = doc.addPage([
    Math.max(595.28, width),
    Math.max(841.89, height)
  ]);

  page.drawImage(embedded, {
    x: (page.getWidth() - width) / 2,
    y: (page.getHeight() - height) / 2,
    width,
    height
  });

  return Buffer.from(await doc.save());
}

async function preparePreviewPaths(pdfPath, dir, pages) {
  const prefix = path.join(dir, 'page');

  try {
    await exec(
      process.env.PDFTOPPM_BIN || 'pdftoppm',
      [
        '-f', '1',
        '-l', String(pages),
        '-scale-to', '2000',
        '-png',
        pdfPath,
        prefix
      ],
      {
        timeout: 120_000,
        maxBuffer: 2 * 1024 * 1024
      }
    );
  } catch (cause) {
    throw error(
      cause.code === 'ENOENT'
        ? 'Visual page previews require Poppler (pdftoppm) on the server.'
        : 'Could not create visual page previews. The scan was not saved.',
      'VISUAL_PREVIEW_FAILED',
      cause.code === 'ENOENT' ? 503 : 422
    );
  }

  const files = (await fs.readdir(dir))
    .filter(name => /^page-\d+\.png$/.test(name))
    .sort(
      (a, b) =>
        Number(a.match(/\d+/)[0]) -
        Number(b.match(/\d+/)[0])
    );

  if (files.length !== pages) {
    throw error(
      'Page preview count does not match source PDF.',
      'VISUAL_PREVIEW_FAILED',
      422
    );
  }

  return files.map(file => path.join(dir, file));
}

function bucket() {
  if (!mongoose.connection.db) {
    throw error(
      'Document storage is temporarily unavailable.',
      'VISUAL_STORAGE',
      503
    );
  }

  return new mongoose.mongo.GridFSBucket(
    mongoose.connection.db,
    { bucketName: 'mathlensVisuals' }
  );
}

async function saveStream(source, name, mime, owner, scanId) {
  const fileBucket = bucket();

  const dest = fileBucket.openUploadStream(name, {
    contentType: mime,
    metadata: { mime, owner: String(owner), scan: String(scanId) }
  });

  try { await pipeline(source, dest); return dest.id; }
  catch (cause) { await fileBucket.delete(dest.id).catch(() => {}); throw cause; }
}

export async function saveVisualPdf({
  pdfPath,
  pdfBytes,
  name = 'document.pdf',
  parsed = {},
  owner,
  scanId,
  previewBytes
}) {
  if (!pdfPath && !pdfBytes) {
    throw new Error('Missing canonical PDF.');
  }

  const bytes = pdfBytes || await fs.readFile(pdfPath);
  if (bytes.length > env.maxFileSize * 3) throw error('Rendered PDF exceeds the storage limit.', 'VISUAL_SIZE_LIMIT', 413);
  const pages = await validatePdf(bytes);

  const dir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'mathlens-preview-')
  );

  const canonical = pdfPath ||
    path.join(dir, 'canonical.pdf');

  const fileIds = [];

  try {
    if (!pdfPath) {
      await fs.writeFile(canonical, bytes);
    }

    let previews;
    if (previewBytes && pages === 1) {
      const preview = path.join(dir, 'page-1.png');
      await fs.writeFile(preview, previewBytes);
      previews = [preview];
    } else {
      previews = await preparePreviewPaths(canonical, dir, pages);
    }

    let totalBytes = bytes.length;
    for (const preview of previews) totalBytes += (await fs.stat(preview)).size;
    if (totalBytes > env.maxFileSize * 6) throw error('Document previews exceed the storage limit.', 'VISUAL_SIZE_LIMIT', 413);

    const pdfFileId = await saveStream(
      Readable.from([bytes]),
      name,
      'application/pdf', owner, scanId
    );

    fileIds.push(pdfFileId);

    const pageFileIds = [];

    for (
      let index = 0;
      index < previews.length;
      index += 1
    ) {
      const id = await saveStream(
        createReadStream(previews[index]),
        `${name}-page-${index + 1}.png`,
        'image/png', owner, scanId
      );

      fileIds.push(id);
      pageFileIds.push(id);
    }

    const metadata = await extractVisualAssets(previews, parsed, async (data, assetName) => {
      totalBytes += data.length;
      if (totalBytes > env.maxFileSize * 6) throw error('Document images exceed the storage limit.', 'VISUAL_SIZE_LIMIT', 413);
      const id = await saveStream(Readable.from([data]), assetName, 'image/png', owner, scanId);
      fileIds.push(id);
      return id;
    });
    return { pdfFileId, pageFileIds, pageCount: pages, format: 'pdf', version: 2, ...metadata };
  } catch (cause) {
    await Promise.allSettled(
      fileIds.map(id => bucket().delete(id))
    );
    throw cause;
  } finally {
    await fs.rm(dir, {
      recursive: true,
      force: true
    });
  }
}

export async function visualPdfBytes(visual) {
  if (!visual?.pdfFileId) return null;

  const parts = [];
  const fileBucket = bucket();

  try {
    for await (
      const part of fileBucket.openDownloadStream(
        visual.pdfFileId
      )
    ) {
      parts.push(part);
    }
  } catch {
    throw error(
      'The preserved visual PDF is missing from storage. Please contact support.',
      'VISUAL_MISSING',
      503
    );
  }

  return Buffer.concat(parts);
}

export function streamVisualPage(res, fileId) {
  const source = bucket().openDownloadStream(fileId);

  source.once('error', err => {
    if (!res.headersSent) {
      res.status(503).json({
        error: 'The visual page is unavailable.',
        code: 'VISUAL_MISSING'
      });
    } else {
      res.destroy(err);
    }
  });

  res.set('Cache-Control', 'private, max-age=300');
  res.type('image/png');
  source.pipe(res);
}

export async function deleteVisualFiles(visual) {
  if (!visual) return;

  const ids = [
    visual.pdfFileId,
    ...(visual.pageFileIds || []),
    ...(visual.assets || []).map(asset => asset.fileId)
  ];

  const results = await Promise.allSettled(ids.filter(Boolean).map(id => bucket().delete(id)));
  const failed = results.find(result => result.status === 'rejected' && !/FileNotFound|File not found|does not exist/i.test(result.reason?.message || ''));
  if (failed) throw error('Document asset cleanup failed. Please retry deleting the scan.', 'VISUAL_STORAGE', 503);
}

// Pixel crops retain labels, vector drawings as rendered pixels, and real image
// content. No generated illustration ever substitutes for a source asset.
export async function extractVisualAssets(previews, parsed, saveAsset) {
  const assets = [], pages = [], warnings = [];
  let hasVisualContent = false;
  for (let index = 0; index < previews.length; index++) {
    const number = index + 1;
    const info = parsed.pages?.find(p => p.number === number);
    const blocks = (parsed.blocks || []).filter(b => (b.page || 1) === number);
    const regions = Array.isArray(info?.visualRegions) ? info.visualRegions : [];
    if (regions.length > 100) throw error('Too many visual regions on one page.', 'VISUAL_REGION_LIMIT', 413);
    const descriptions = blocks.reduce((sum, block) => sum + describedDiagramCount(block), 0);
    let fallback = info?.detection !== 'complete' || descriptions > regions.length;
    const { width, height } = await sharp(previews[index], { limitInputPixels: 40_000_000 }).metadata();
    for (let regionIndex = 0; regionIndex < regions.length; regionIndex++) {
      const region = regions[regionIndex];
      hasVisualContent = true;
      const box = regionBox(region);
      const block = blocks[region?.blockIndex];
      if (!block || !validRegion(region)) { fallback = true; continue; }
      // Model boxes are approximate. Preserve outer curves, arrowheads and
      // labels with a page-relative margin, rather than a few display pixels.
      const padX = Math.max(8, Math.round(width * 0.05));
      const padY = Math.max(8, Math.round(height * 0.05));
      let left = Math.max(0, Math.floor(box[0] * width) - padX);
      let top = Math.max(0, Math.floor(box[1] * height) - padY);
      let right = Math.min(width, Math.ceil(box[2] * width) + padX);
      let bottom = Math.min(height, Math.ceil(box[3] * height) + padY);
      let data;
      for (let attempt = 0; attempt < 5; attempt++) {
        data = await sharp(previews[index]).extract({ left, top, width: right - left, height: bottom - top }).png().toBuffer();
        const edges = await cropInkEdges(data);
        if (!Object.values(edges).some(Boolean)) break;
        if (attempt === 4) { fallback = true; break; }
        const next = {
          left: edges.left ? Math.max(0, left - padX) : left,
          top: edges.top ? Math.max(0, top - padY) : top,
          right: edges.right ? Math.min(width, right + padX) : right,
          bottom: edges.bottom ? Math.min(height, bottom + padY) : bottom
        };
        if (next.left === left && next.top === top && next.right === right && next.bottom === bottom) { fallback = true; break; }
        ({ left, top, right, bottom } = next);
      }
      const id = `p${number}-v${regionIndex}`;
      const fileId = await saveAsset(data, `${id}.png`);
      assets.push({ id, fileId, page: number, blockId: block.id || `p${number}-b${region.blockIndex}`, kind: region.kind, box, cropBox: [left / width, top / height, right / width, bottom / height], confidence: region.confidence });
    }
    hasVisualContent ||= Boolean(descriptions || fallback);
    if (fallback) warnings.push(`Page ${number}: visual positioning is uncertain; reconstructed PDF includes the full source page with this page's transcription.`);
    pages.push({ number, width, height, detection: info?.detection || 'unknown', fallback, blockIds: blocks.map(b => b.id) });
  }
  return { assets, pages, hasVisualContent, warnings };
}

export function validRegion(region) {
  const b = regionBox(region);
  return Number.isInteger(region?.blockIndex) && region.blockIndex >= 0 &&
    ['image', 'diagram', 'graph', 'drawing'].includes(region.kind) &&
    Number.isFinite(region.confidence) && region.confidence >= 0.8 && region.confidence <= 1 &&
    Array.isArray(b) && b.length === 4 && b.every(n => Number.isFinite(n) && n >= 0 && n <= 1) && b[2] > b[0] && b[3] > b[1];
}

export async function visualAssetBytes(fileId) {
  try {
    const chunks = [];
    for await (const chunk of bucket().openDownloadStream(new mongoose.Types.ObjectId(fileId))) chunks.push(chunk);
    return Buffer.concat(chunks);
  } catch {
    throw error('A document image is missing. Export stopped to avoid losing diagrams.', 'VISUAL_MISSING', 503);
  }
}

export function regionBox(region) {
  const b = region?.box;
  return Array.isArray(b) ? b : b && [b.left, b.top, b.right, b.bottom];
}

export async function cropInkEdges(png) {
  const { data, info } = await sharp(png).flatten({ background: '#ffffff' }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const dark = { left: 0, top: 0, right: 0, bottom: 0 };
  for (let x = 0; x < info.width; x++) {
    dark.top += Number(data[x] < 120);
    dark.bottom += Number(data[(info.height - 1) * info.width + x] < 120);
  }
  for (let y = 0; y < info.height; y++) {
    dark.left += Number(data[y * info.width] < 120);
    dark.right += Number(data[y * info.width + info.width - 1] < 120);
  }
  return Object.fromEntries(Object.entries(dark).map(([side, count]) => [side, count >= 2]));
}

export async function cropTouchesInk(png) {
  return Object.values(await cropInkEdges(png)).some(Boolean);
}
