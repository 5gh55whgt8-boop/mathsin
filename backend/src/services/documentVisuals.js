import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Convert DOCX to a visually faithful PDF before AI transcription.
 * Word drawing objects, embedded charts, shapes and Venn diagrams must not
 * be dropped by a raw-text DOCX extractor.
 *
 * Requires LibreOffice Writer on the API host. No shell is involved.
 */
export async function renderDocxToPdf(inputPath) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mathlens-docx-'));
  const source = path.join(dir, 'original.docx');
  const pdfPath = path.join(dir, 'original.pdf');
  const cleanup = () => fs.rm(dir, { recursive: true, force: true });

  try {
    await fs.copyFile(inputPath, source);
    try {
      await execFileAsync(process.env.LIBREOFFICE_BIN || 'libreoffice', [
        `-env:UserInstallation=file://${path.join(dir, 'profile')}`,
        '--headless', '--convert-to', 'pdf:writer_pdf_Export',
        '--outdir', dir, source
      ], { timeout: 120_000, maxBuffer: 1024 * 1024, windowsHide: true });
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw Object.assign(new Error('DOCX import needs LibreOffice installed on the server. PDF imports still work.'), {
          status: 503, code: 'DOCX_RENDERER_MISSING'
        });
      }
      throw Object.assign(new Error('Could not render this DOCX. Check that it opens in Word or LibreOffice and try again.'), {
        status: 422, code: 'DOCX_RENDER_FAILED', cause: error
      });
    }

    let file;
    try { file = await fs.open(pdfPath, 'r'); }
    catch {
      throw Object.assign(new Error('The DOCX could not be converted to PDF. Try saving it again in Word or LibreOffice.'), {
        status: 422, code: 'DOCX_RENDER_FAILED'
      });
    }
    try {
      const signature = Buffer.alloc(5);
      const { bytesRead } = await file.read(signature, 0, 5, 0);
      if (bytesRead !== 5 || signature.toString('latin1') !== '%PDF-') {
        throw Object.assign(new Error('The DOCX renderer produced an invalid PDF.'), {
          status: 422, code: 'DOCX_RENDER_FAILED'
        });
      }
    } finally { await file.close(); }

    return { pdfPath, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}