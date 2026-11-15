// A compound sparse index includes every scan because user always exists.
// Its missing localSyncId becomes null, incorrectly allowing only one cloud
// scan per user. Build the replacement before removing the obsolete index.
export async function ensureScanIndexes(db) {
  const scans = db.collection('scans');
  await scans.createIndex({ user: 1, 'raw.localSyncId': 1 }, {
    name: 'user_local_sync_unique', unique: true,
    partialFilterExpression: { 'raw.localSyncId': { $type: 'string' } }
  });
  const indexes = await scans.listIndexes().toArray();
  const obsolete = indexes.find(index => index.name === 'user_1_raw.localSyncId_1' && index.unique && index.sparse);
  if (obsolete) await scans.dropIndex(obsolete.name);
}
