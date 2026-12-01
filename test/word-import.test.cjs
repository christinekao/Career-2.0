const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseWord } = require('../src/main/word-import.cjs');

test('Word projects become separate drafts with original wording and paragraph provenance', () => {
  const file = 'two-projects.docx';
  const bytes = fs.readFileSync(path.join(__dirname, 'fixtures', file));
  assert.deepEqual(parseWord(bytes, file), [
    { title: 'Project: Answer quality', text: 'Project: Answer quality\nReviewed incorrect citations & rechecked answers.', source: file + ' · 段落 1–2' },
    { title: 'Project: Data integration', text: 'Project: Data integration\nSynced records through a daily API job.', source: file + ' · 段落 3–4' },
  ]);
});

test('invalid Word selection returns an actionable error', () => {
  assert.throws(() => parseWord(Buffer.from('not a document'), 'invalid.docx'), /有效的 .docx/);
});
