import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MARKER,
  allowedLabels,
  buildInstructions,
  buildPrompt,
  pickDuplicates,
  pickLabels,
  renderComment,
  shouldComment,
  stripLinks,
} from '../src/triage.js';

const REPO_LABELS = [
  { name: 'bug', description: "Something isn't working" },
  { name: 'enhancement', description: 'New feature or request' },
  { name: 'question', description: '' },
  { name: 'wontfix', description: 'Will not be worked on' },
  { name: 'area: api', description: 'REST API' },
];

test('allowedLabels honours explicit lists and exclusions', () => {
  assert.deepEqual(
    allowedLabels(REPO_LABELS).map((l) => l.name),
    ['bug', 'enhancement', 'question', 'wontfix', 'area: api'],
  );
  assert.deepEqual(
    allowedLabels(REPO_LABELS, { only: ['BUG', 'question', 'missing'] }).map((l) => l.name),
    ['bug', 'question'],
  );
  assert.deepEqual(
    allowedLabels(REPO_LABELS, { exclude: ['wontfix', 'Question'] }).map((l) => l.name),
    ['bug', 'enhancement', 'area: api'],
  );
});

test('pickLabels keeps only allowed labels, canonicalised and capped', () => {
  const allowed = allowedLabels(REPO_LABELS, { exclude: ['wontfix'] });
  assert.deepEqual(pickLabels(['Bug', 'wontfix', 'made-up', 'AREA: API', 'bug'], allowed, 3), ['bug', 'area: api']);
  assert.deepEqual(pickLabels(['bug', 'enhancement', 'question'], allowed, 2), ['bug', 'enhancement']);
  assert.deepEqual(pickLabels('bug', allowed, 2), []);
});

test('pickDuplicates only keeps issues that were shown to the model', () => {
  const candidates = [
    { number: 3, title: 'Crash on start' },
    { number: 9, title: 'Login fails' },
  ];
  assert.deepEqual(
    pickDuplicates(
      [
        { number: 9, reason: 'same login error' },
        { number: 42, reason: 'invented' },
        { number: 9, reason: 'again' },
      ],
      candidates,
    ),
    [{ number: 9, title: 'Login fails', reason: 'same login error' }],
  );
});

test('shouldComment modes', () => {
  const none = { duplicates: [], missing: [] };
  assert.equal(shouldComment('never', { duplicates: [1], missing: ['x'] }), false);
  assert.equal(shouldComment('always', none), true);
  assert.equal(shouldComment('auto', none), false);
  assert.equal(shouldComment('auto', { duplicates: [], missing: ['logs'] }), true);
  assert.equal(shouldComment('auto', { duplicates: [{ number: 1 }], missing: [] }), true);
});

test('buildInstructions sets language and limits', () => {
  assert.match(buildInstructions({ repo: 'o/r', maxLabels: 2, language: 'auto' }), /same language the issue is written in/);
  const ko = buildInstructions({ repo: 'o/r', maxLabels: 2, language: 'Korean', extraInstructions: 'Use area labels.' });
  assert.match(ko, /at most 2 labels/);
  assert.match(ko, /in Korean\./);
  assert.match(ko, /Use area labels\./);
  assert.match(ko, /untrusted user content/);
});

test('buildPrompt lists labels, candidates and the issue', () => {
  const prompt = buildPrompt({
    issue: { number: 5, title: 'App crashes', body: 'It crashes\n\nwhen I click', labels: [{ name: 'triage' }] },
    labels: REPO_LABELS.slice(0, 2),
    candidates: [{ number: 3, title: 'Crash on start', body: 'Line one\nline two' }],
  });
  assert.match(prompt, /- bug: Something isn't working/);
  assert.match(prompt, /- #3: Crash on start — Line one line two/);
  assert.match(prompt, /<issue number="5">\nTitle: App crashes\nCurrent labels: triage/);
  assert.match(buildPrompt({ issue: { number: 1, title: 't' }, labels: [], candidates: [] }), /\(none: return an empty "labels" array\)/);
});

test('renderComment builds a safe, marked comment', () => {
  const body = renderComment({
    reply: 'Thanks @alice! See [docs](https://evil.example) or https://evil.example/x',
    duplicates: [{ number: 9, reason: 'Same error as @bob' }],
    missing: ['Version'],
    labels: ['bug'],
    actionUrl: 'https://github.com/o/grok-issue-triage',
  });
  assert.ok(body.startsWith(MARKER));
  assert.match(body, /Thanks @​alice! See docs or \[link removed\]/);
  assert.match(body, /\*\*Possibly related issues:\*\*\n- #9 — Same error as @​bob/);
  assert.match(body, /Labels: `bug`\./);
  assert.doesNotMatch(body, /evil\.example/);
});

test('renderComment falls back to a checklist when the reply is empty', () => {
  const body = renderComment({ reply: '', duplicates: [], missing: ['Steps to reproduce', 'Version'], labels: [], actionUrl: 'u' });
  assert.match(body, /Could you add the following details\?\n\n- Steps to reproduce\n- Version/);
});

test('stripLinks removes markdown links, images and bare URLs', () => {
  assert.equal(stripLinks('a [b](http://x) ![c](http://y) http://z.com/q end'), 'a b c [link removed] end');
});
