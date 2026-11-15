// Keep every unacknowledged edit in the journal, including edits being sent.
// Serializing journal writes prevents an earlier save from clearing a newer draft.
export function createDraftSaver({ save, writeDraft, clearDraft }) {
  let pending = {};
  let revision = 0;
  let saving = null;
  let journal = Promise.resolve();

  function persist() {
    const snapshot = { ...pending };
    journal = journal.catch(() => {}).then(() => Object.keys(snapshot).length
      ? writeDraft(snapshot)
      : clearDraft());
    return journal;
  }

  return {
    get dirty() { return Object.keys(pending).length > 0; },
    restore(draft) {
      if (revision || !draft || typeof draft !== 'object') return null;
      const fields = ['plainText', 'markdown', 'latex', 'exportRepresentation'];
      const restored = Object.fromEntries(fields.filter(key => typeof draft[key] === 'string')
        .map(key => [key, draft[key]]));
      if (!Object.keys(restored).length) return null;
      pending = restored;
      revision += 1;
      return { ...pending };
    },
    edit(changes) {
      pending = { ...pending, ...changes };
      revision += 1;
      return persist();
    },
    flush() {
      if (saving) return saving;
      saving = (async () => {
        while (Object.keys(pending).length) {
          const snapshot = { ...pending };
          // A storage failure must not prevent a successful server save.
          await journal.catch(() => {});
          await save(snapshot);
          for (const key of Object.keys(snapshot)) {
            if (pending[key] === snapshot[key]) delete pending[key];
          }
          await persist();
        }
      })().finally(() => { saving = null; });
      return saving;
    },
  };
}
