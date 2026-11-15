import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import mongoose from 'mongoose';
import { env } from '../config/env.js';

function bucket() {
  if (!mongoose.connection.db) throw new Error('Database connection unavailable');
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'mathlensVisuals' });
}

/** Store visual pages in MongoDB GridFS, not Render's ephemeral filesystem. */
export async function storeVisualPdf(filePath, userId) {
  const { size } = await fsPromises.stat(filePath);
  if (size > env.maxFileSize * 3) {
    throw Object.assign(new Error('The rendered document is too large to preserve. Try a smaller PDF.'), {
      status: 413, code: 'VISUAL_SIZE_LIMIT'
    });
  }
  const upload = bucket().openUploadStream('original.pdf', {
    contentType: 'application/pdf', metadata: { owner: String(userId) }
  });
  try {
    await pipeline(fs.createReadStream(filePath), upload);
    return upload.id;
  } catch (error) {
    await bucket().delete(upload.id).catch(() => {});
    throw error;
  }
}

export async function readVisualPdf(id) {
  const chunks = [];
  for await (const chunk of bucket().openDownloadStream(new mongoose.Types.ObjectId(id))) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function deleteVisualPdf(id) {
  if (!id) return;
  await bucket().delete(new mongoose.Types.ObjectId(id));
}

export function isMissingVisual(error) {
  return error?.code === 'ENOENT' || error?.code === 'ENOFILE' ||
    /FileNotFound|File.*not found|does not exist/i.test(String(error?.message || ''));
}