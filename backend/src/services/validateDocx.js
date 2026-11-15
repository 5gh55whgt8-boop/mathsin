import yauzl from 'yauzl';
import { SaxesParser } from 'saxes';
const invalid = () => Object.assign(new Error('This DOCX contains unsupported, encrypted, linked or oversized content. Save a self-contained DOCX or PDF and try again.'), { status: 422, code: 'VISUAL_DOCX_UNSAFE' });
export function validateDocx(file) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, validateEntrySizes: true }, (error, zip) => {
      if (error) return reject(invalid());
      let total = 0, count = 0, hasDocument = false, done = false;
      const fail = () => { if (!done) { done = true; zip.close(); reject(invalid()); } };
      zip.on('error', fail);
      zip.on('end', () => { if (!done) { done = true; hasDocument ? resolve() : reject(invalid()); } });
      zip.on('entry', entry => {
        total += entry.uncompressedSize; count++;
        if (count > 3000 || total > 80 * 1024 * 1024 || entry.generalPurposeBitFlag & 1 ||
          /vbaProject|oleObject|activeX|\.exe$/i.test(entry.fileName)) return fail();
        if (entry.fileName === 'word/document.xml') hasDocument = true;
        if (!/\.(xml|rels)$/i.test(entry.fileName)) return zip.readEntry();
        if (entry.uncompressedSize > 8 * 1024 * 1024) return fail();
        zip.openReadStream(entry, (error, stream) => {
          if (error) return fail();
          const chunks = [];
          stream.on('error', fail);
          stream.on('data', chunk => chunks.push(chunk));
          stream.on('end', () => {
            const buffer = Buffer.concat(chunks);
            let text;
            try {
              const encoding = buffer[0] === 0xff || buffer[1] === 0 ? 'utf-16le' : buffer[0] === 0xfe || buffer[0] === 0 ? 'utf-16be' : 'utf-8';
              text = new TextDecoder(encoding, { fatal: true }).decode(buffer);
            } catch { return fail(); }
            // Hyperlinks remain text; external images, templates and objects must
            // never cause a conversion worker to fetch network/local resources.
            try {
              let instruction = false;
              const parser = new SaxesParser();
              parser.on('doctype', () => { throw invalid(); });
              parser.on('opentag', node => {
                if (node.name.split(':').pop() === 'Relationship' && /^external$/i.test(node.attributes.TargetMode || '') && !/\/hyperlink$/i.test(node.attributes.Type || '')) throw invalid();
                if (node.name.split(':').pop() === 'instrText') instruction = true;
              });
              parser.on('text', value => { if (instruction && /\b(DDE|DDEAUTO|INCLUDEPICTURE|INCLUDETEXT|LINK)\b/i.test(value)) throw invalid(); });
              parser.on('closetag', node => { if (node.name.split(':').pop() === 'instrText') instruction = false; });
              parser.write(text).close();
            } catch { return fail(); }
            if (!done) zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}
