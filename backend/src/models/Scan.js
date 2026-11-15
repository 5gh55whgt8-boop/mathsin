
import mongoose from 'mongoose';

const blockSchema = new mongoose.Schema({
  type: { type: String, enum: ['text','equation','table','question','image','diagram','unknown'], default: 'unknown' },
  id: String,
  page: Number,
  order: Number,
  text: String,
  latex: String,
  markdown: String,
  confidence: Number
}, { _id: false });

const scanSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, default: 'Untitled scan' },
  sourceType: { type: String, enum: ['image','pdf','document'], default: 'image' },
  mimeType: String,
  originalName: String,
  storedFile: String,
  visual: {
    pdfFileId: mongoose.Schema.Types.ObjectId,
    pageFileIds: { type: [mongoose.Schema.Types.ObjectId], default: undefined },
    pageCount: Number,
    format: String,
    version: Number,
    hasVisualContent: Boolean,
    pages: { type: [mongoose.Schema.Types.Mixed], default: undefined },
    assets: { type: [mongoose.Schema.Types.Mixed], default: undefined },
    warnings: [String]
  },
  exportRepresentation: { type: String, enum: ['plainText', 'markdown', 'latex'], default: 'plainText' },
  plainText: { type: String, default: '' },
  latex: { type: String, default: '' },
  markdown: { type: String, default: '' },
  blocks: { type: [blockSchema], default: [] },
  questions: { type: [mongoose.Schema.Types.Mixed], default: [] },
  warnings: { type: [String], default: [] },
  tags: { type: [String], default: [] },
  favorite: { type: Boolean, default: false },
  provider: { type: String, default: 'gemini' },
  ocrSource: { type: String, default: 'cloud' },
  recognitionMode: { type: String, default: 'ai' },
  model: String,
  raw: mongoose.Schema.Types.Mixed
}, { timestamps: true });

scanSchema.index({ user: 1, 'raw.localSyncId': 1 }, { unique: true, name: 'user_local_sync_unique', partialFilterExpression: { 'raw.localSyncId': { $type: 'string' } } });

export default mongoose.model('Scan', scanSchema);
