import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDraftSaver } from '../src/services/draftSaver.mjs';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function setup(save) {
  let disk = null;
  const options = { save, writeDraft: async draft => { disk = structuredClone(draft); }, clearDraft: async () => { disk = null; } };
  return { saver: createDraftSaver(options), read: () => disk, reopen: () => createDraftSaver(options) };
}

test('overlapping edits survive a failed second save and reopening the document', async () => {
  const first = deferred(), second = deferred(), started = deferred(), secondStarted = deferred();
  const requests = [];
  const { saver, read, reopen } = setup(async data => {
    requests.push(data);
    if (requests.length === 1) { started.resolve(); return first.promise; }
    if (requests.length === 2) { secondStarted.resolve(); return second.promise; }
  });
  await saver.edit({ plainText: 'First edit', exportRepresentation: 'plainText' });
  const flushing = saver.flush();
  const failed = assert.rejects(flushing, /offline/);
  await started.promise;
  await saver.edit({ plainText: 'Latest edit', markdown: '**Latest**', exportRepresentation: 'markdown' });
  assert.strictEqual(saver.flush(), flushing);
  first.resolve(); await secondStarted.promise;
  assert.deepEqual(read(), { plainText: 'Latest edit', markdown: '**Latest**', exportRepresentation: 'markdown' });
  second.reject(new Error('offline')); await failed;
  const reopened = reopen();
  assert.deepEqual(reopened.restore(read()), read());
  assert.equal(reopened.dirty, true);
  await reopened.flush();
  assert.deepEqual(requests[2], { plainText: 'Latest edit', markdown: '**Latest**', exportRepresentation: 'markdown' });
  assert.equal(read(), null); assert.equal(reopened.dirty, false);
});

test('failure of the first save keeps both the in-flight field and later edits', async () => {
  const request = deferred(), started = deferred();
  const { saver, read } = setup(async () => { started.resolve(); return request.promise; });
  await saver.edit({ plainText: 'Text', exportRepresentation: 'plainText' });
  const failed = assert.rejects(saver.flush(), /network/); await started.promise;
  await saver.edit({ latex: 'x^2', exportRepresentation: 'latex' });
  request.reject(new Error('network')); await failed;
  assert.deepEqual(read(), { plainText: 'Text', latex: 'x^2', exportRepresentation: 'latex' });
  assert.equal(saver.dirty, true);
});

test('a delayed draft deletion cannot erase an edit made during journal cleanup', async () => {
  const clearing = deferred(), release = deferred();
  let disk = null, clears = 0;
  const requests = [];
  const saver = createDraftSaver({
    save: async data => requests.push(data),
    writeDraft: async data => { disk = { ...data }; },
    clearDraft: async () => { if (++clears === 1) { clearing.resolve(); await release.promise; } disk = null; },
  });
  await saver.edit({ plainText: 'First' });
  const flushing = saver.flush(); await clearing.promise;
  const editing = saver.edit({ plainText: 'Newer' });
  release.resolve(); await editing; await flushing;
  assert.deepEqual(requests, [{ plainText: 'First' }, { plainText: 'Newer' }]);
  assert.equal(disk, null); assert.equal(saver.dirty, false);
});

test('a late draft read cannot overwrite new typing', async () => {
  const { saver } = setup(async () => {});
  await saver.edit({ plainText: 'Typed now' });
  assert.equal(saver.restore({ plainText: 'Old draft' }), null);
});
