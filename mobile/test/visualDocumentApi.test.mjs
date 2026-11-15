import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requireVisualDocumentApi, verifyVisualDocument, isIncompleteDocument } from '../src/services/visualDocumentApi.mjs';
test('old APIs fail before document upload; compatible API is accepted', async () => {
  for (const status of [400, 404]) {
    await assert.rejects(requireVisualDocumentApi({ get: async () => { throw { response: { status } }; } }), { code: 'DOCUMENT_PRESERVATION_REQUIRED' });
  }
  await assert.rejects(requireVisualDocumentApi({ get: async () => ({ data: {} }) }), { code: 'DOCUMENT_PRESERVATION_REQUIRED' });
  await requireVisualDocumentApi({ get: async path => { assert.equal(path, '/scans/capabilities'); return { data: { visualDocumentVersion: 2 } }; } });
});
test('authentication/network errors retain their actual cause', async () => {
  const error = Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' });
  await assert.rejects(requireVisualDocumentApi({ get: async () => { throw error; } }), error);
});
test('text-only DOCX/PDF cannot be treated as preserved documents; TXT remains supported', () => {
  const scan = { sourceType: 'document', originalName: 'Maths%20CET%20que%20upload.docx', plainText: '(A) (B) (C) (D)' };
  assert.equal(isIncompleteDocument(scan), true);
  assert.throws(() => verifyVisualDocument(scan), { code: 'DOCUMENT_PRESERVATION_REQUIRED' });
  const complete = { ...scan, visual: { pageCount: 2, pdfFileId: 'pdf' } };
  assert.equal(isIncompleteDocument(complete), false);
  verifyVisualDocument(complete);
  assert.equal(isIncompleteDocument({ sourceType: 'document', mimeType: 'text/plain', originalName: 'notes.txt' }), false);
});
