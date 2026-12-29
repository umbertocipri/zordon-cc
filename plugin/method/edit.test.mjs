// The small changes of edit.mjs on texts written in every way the checker and JSON allow: only the field changes, and what
// comes out is read back with the new value.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withFields, withBatch, withChoice } from './edit.mjs';
import { readHeader } from './format.mjs';

const plan = (batches, fields = []) => ['---', 'format: 1', 'id: export', 'title: "Export: the PDF"', 'status: open', ...fields, 'batches:', ...batches.map((b) => `  - ${b}`), '---', '# Plan', ''].join('\n');
const batchOf = (text, code) => { const { header, errors } = readHeader(text); assert.deepEqual(errors, []); return header.batches.find((b) => b.code === code); };

test('a field of a header is changed on its line, added before the batches, or taken away; any value comes back as it was', () => {
  const text = plan(['{ code: L1, title: One }'], ['# A note.', 'done_when: Old.']);
  for (const value of ['New.', 'yes', '1.10', 'a: b # c', '"quoted" \\ back', '- dash', '[list]', 'caf\u00e9, na\u00efve', '2026-12-27x']) {
    const next = withFields(text, { done_when: value });
    assert.equal(readHeader(next).header.fields.done_when, value, value);
    assert.deepEqual(next.split('\n').filter((x) => !x.startsWith('done_when')), text.split('\n').filter((x) => !x.startsWith('done_when')), value);
    assert.equal(readHeader(withFields(plan(['{ code: L1, title: One }']), { done_when: value })).header.fields.done_when, value, value);
  }
  assert.equal(withFields(text, { done_when: null }), text.replace('done_when: Old.\n', ''));
  const windows = text.replaceAll('\n', '\r\n');
  assert.equal(withFields(windows, { done_when: 'New.', area: 'web' }), text.replace('Old.', 'New.').replace('batches:', 'area: web\nbatches:').replaceAll('\n', '\r\n'));
  assert.equal(withFields('# No header\n', { done_when: 'x' }), null);
});

test('a batch is changed on its line whatever the order of its items, with quoted commas and braces, and with Windows line endings', () => {
  const cases = {
    '{ code: L1, title: "One, {two}: three", waiting_for: "you, or me", status: doing }': '{ code: L1, title: "One, {two}: three", status: doing }',
    '{ waiting_for: you, code: L1, title: One }': '{ code: L1, title: One }',
    '{ code: L1, title: One, waiting_for: you }': '{ code: L1, title: One }',
    '{ code: L1, title: One, after: [L2, L3], waiting_for: you }': '{ code: L1, title: One, after: [L2, L3] }',
  };
  const others = ['{ code: L2, title: Two }', '{ code: L3, title: Three }'];
  for (const [line, answered] of Object.entries(cases)) {
    for (const end of ['\n', '\r\n']) {
      const text = plan([line, ...others]).replaceAll('\n', end);
      assert.equal(withBatch(text, 'L1', { status: 'answered' }), plan([answered, ...others]).replaceAll('\n', end), line);
      const done = withBatch(text, 'L1', { status: 'done', date: '2026-12-27' }), dropped = withBatch(text, 'L1', { status: 'dropped', reason: 'made, "elsewhere" }' });
      assert.deepEqual([batchOf(done, 'L1').status, batchOf(done, 'L1').date, batchOf(done, 'L1').waiting_for], ['done', '2026-12-27', undefined], line);
      assert.deepEqual([batchOf(dropped, 'L1').status, batchOf(dropped, 'L1').reason, batchOf(dropped, 'L1').title], ['dropped', 'made, "elsewhere" }', batchOf(text, 'L1').title], line);
      assert.deepEqual([done, dropped].map((x) => x.split(end).length), [text.split(end).length, text.split(end).length]);
    }
  }
  assert.equal(withBatch(plan(others), 'L1', { status: 'answered' }), null);
});

test('a choice is changed in the manifest where it is, or added as the members there are; the section of the reviews is never made', () => {
  const read = (text, section, key, value) => { const next = withChoice(text, section, key, value); assert.equal(JSON.parse(next)[section][key], value); return next; };
  assert.equal(read('{ "options": { "commits": "alone", "scale": "large" } }\n', 'options', 'commits', 'asked'), '{ "options": { "commits": "asked", "scale": "large" } }\n');
  assert.equal(read('{ "options": {} }', 'options', 'commits', 'asked'), '{ "options": { "commits": "asked" } }');
  assert.equal(read('{\r\n  "method": 1\r\n}\r\n', 'options', 'scale', 'large'), '{\r\n  "method": 1,\r\n  "options": { "scale": "large" }\r\n}\r\n');
  assert.equal(read('{\n  "options": {\n    "scale": "large"\n  }\n}', 'options', 'commits', 'asked'), '{\n  "options": {\n    "scale": "large",\n    "commits": "asked"\n  }\n}');
  // Text that looks like the member, in a string or deeper, is not it; of two with one name JSON reads the last.
  const tricky = '{ "a": "\\"options\\": { }", "b": [{ "options": { "commits": 1 } }], "options": { "commits": "x}" }, "options": { "commits": "asked", "commits": "alone" } }';
  assert.equal(read(tricky, 'options', 'commits', 'asked'), tricky.replace('"alone"', '"asked"'));
  assert.equal(read('{ "reviews": { "folder": "r" } }', 'reviews', 'reviewer', 'nobody'), '{ "reviews": { "folder": "r", "reviewer": "nobody" } }');
  assert.deepEqual([withChoice('{ "method": 1 }', 'reviews', 'reviewer', 'nobody'), withChoice('{ "options": 4 }', 'options', 'commits', 'asked'), withChoice('[]', 'options', 'commits', 'asked')], [null, null, null]);
});
