const upgradeMessage = 'The connected server needs the document-preservation update before PDF or Word import can retain diagrams and equations. Update the MathLens API, then import the original file again.';
function incompatible(message = upgradeMessage) {
  return Object.assign(new Error(message), { code: 'DOCUMENT_PRESERVATION_REQUIRED' });
}
export async function requireVisualDocumentApi(client) {
  let response;
  try { response = await client.get('/scans/capabilities'); }
  catch (error) {
    if ([400, 404].includes(error.response?.status)) throw incompatible();
    throw error;
  }
  if (response.data?.visualDocumentVersion !== 2) throw incompatible();
}
export function verifyVisualDocument(scan) {
  if (!scan?.visual?.pdfFileId || !(scan.visual.pageCount > 0)) {
    throw incompatible('The server returned text without preserved document pages. This import is incomplete. Update the MathLens API and re-import the original PDF or Word file.');
  }
}
export function isIncompleteDocument(scan) {
  const document = scan?.sourceType === 'pdf' || scan?.mimeType === 'application/pdf'
    || scan?.mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    || /\.(pdf|docx)$/i.test(scan?.originalName || scan?.title || '');
  return document && (!scan?.visual?.pdfFileId || !(scan.visual.pageCount > 0));
}
