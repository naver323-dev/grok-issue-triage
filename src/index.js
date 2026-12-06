import * as core from './lib/core.js';
import { GitHub, getContext, isTrustedAuthor } from './lib/github.js';
import { GrokClient } from './lib/grok.js';
import {
  MARKER,
  TRIAGE_SCHEMA,
  allowedLabels,
  buildInstructions,
  buildPrompt,
  pickDuplicates,
  pickLabels,
  renderComment,
  shouldComment,
} from './triage.js';

const ACTION_URL = 'https://github.com/naver323-dev/grok-issue-triage';

function readOptions() {
  return {
    apiKey: core.getInput('xai-api-key'),
    githubToken: core.getInput('github-token', { required: true }),
    model: core.getInput('model') || 'grok-4.3',
    apiBaseUrl: core.getInput('api-base-url') || 'https://api.x.ai/v1',
    language: core.getInput('language') || 'auto',
    instructions: core.getInput('instructions', { trim: false }),
    labels: core.getListInput('labels'),
    excludeLabels: core.getListInput('exclude-labels'),
    maxLabels: core.getIntInput('max-labels', 3, { min: 0, max: 20 }),
    duplicateDetection: core.getBooleanInput('duplicate-detection', true),
    duplicateSearchLimit: core.getIntInput('duplicate-search-limit', 100, { min: 1, max: 500 }),
    commentMode: core.getChoiceInput('comment', ['auto', 'always', 'never'], 'auto'),
    skipLabel: core.getInput('skip-label'),
    triageBots: core.getBooleanInput('triage-bots', false),
    issueNumber: core.getInput('issue-number'),
    maxOutputTokens: core.getIntInput('max-output-tokens', 4_000, { min: 256, max: 128_000 }),
    reasoningEffort: core.getInput('reasoning-effort'),
    dryRun: core.getBooleanInput('dry-run', false),
  };
}

function skip(reason) {
  core.info(`Skipping Grok triage: ${reason}.`);
  core.setOutput('skipped', 'true');
}

async function run() {
  const opts = readOptions();
  const ctx = getContext();
  if (!opts.apiKey) {
    core.warning('xai-api-key is empty, so issue triage was skipped. Add an XAI_API_KEY repository secret.');
    core.setOutput('skipped', 'true');
    return;
  }
  core.setSecret(opts.apiKey);

  const { owner, repo } = ctx;
  const gh = new GitHub(opts.githubToken, { userAgent: 'grok-issue-triage' });

  let number = Number(opts.issueNumber || ctx.payload.issue?.number);
  if (!Number.isInteger(number) || number <= 0) {
    return skip('no issue found in the event; set issue-number or trigger on "issues" events');
  }
  const issue =
    ctx.payload.issue?.number === number && !opts.issueNumber
      ? ctx.payload.issue
      : await gh.request('GET', `/repos/${owner}/${repo}/issues/${number}`);
  number = issue.number;

  if (issue.pull_request) return skip(`#${number} is a pull request`);
  if (issue.state === 'closed') return skip(`#${number} is closed`);
  if (issue.user?.type === 'Bot' && !opts.triageBots) return skip(`#${number} was opened by a bot`);
  const currentLabels = (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name));
  if (opts.skipLabel && currentLabels.some((l) => l.toLowerCase() === opts.skipLabel.toLowerCase())) {
    return skip(`#${number} has the "${opts.skipLabel}" label`);
  }

  const repoLabels = await gh.paginate(`/repos/${owner}/${repo}/labels`, { max: 1000 });
  const labels = allowedLabels(repoLabels, { only: opts.labels, exclude: [...opts.excludeLabels, opts.skipLabel].filter(Boolean) });

  let candidates = [];
  if (opts.duplicateDetection) {
    const open = await gh.paginate(`/repos/${owner}/${repo}/issues`, {
      query: { state: 'open', sort: 'created', direction: 'desc' },
      max: opts.duplicateSearchLimit + 50,
    });
    candidates = open
      .filter((i) => !i.pull_request && i.number !== number)
      .slice(0, opts.duplicateSearchLimit)
      .map((i) => ({ number: i.number, title: i.title, body: i.body || '' }));
  }

  core.info(`Triaging #${number} with ${opts.model} (${labels.length} allowed labels, ${candidates.length} open issues to compare).`);
  const grok = new GrokClient({ apiKey: opts.apiKey, model: opts.model, baseUrl: opts.apiBaseUrl, userAgent: 'grok-issue-triage' });
  const response = await grok.json({
    instructions: buildInstructions({
      repo: `${owner}/${repo}`,
      maxLabels: opts.maxLabels,
      language: opts.language,
      extraInstructions: opts.instructions,
    }),
    input: buildPrompt({ issue, labels, candidates }),
    schema: TRIAGE_SCHEMA,
    schemaName: 'issue_triage',
    maxOutputTokens: opts.maxOutputTokens,
    reasoningEffort: opts.reasoningEffort || undefined,
  });
  const result = response.data;

  const picked = pickLabels(result.labels, labels, opts.maxLabels);
  const toAdd = picked.filter((l) => !currentLabels.some((c) => c.toLowerCase() === l.toLowerCase()));
  const duplicates = pickDuplicates(result.duplicates, candidates);
  const missing = (Array.isArray(result.missing_information) ? result.missing_information : []).map(String).filter(Boolean);
  const reply = String(result.reply ?? '');
  const comment = shouldComment(opts.commentMode, { duplicates, missing })
    ? renderComment({ reply, duplicates, missing, labels: picked, actionUrl: ACTION_URL })
    : '';

  core.info(`Kind: ${result.kind}. Labels to add: ${toAdd.join(', ') || '(none)'}. Duplicates: ${duplicates.map((d) => `#${d.number}`).join(', ') || '(none)'}.`);

  let commentUrl = '';
  if (opts.dryRun) {
    core.startGroup('Dry run: triage result');
    core.info(JSON.stringify({ kind: result.kind, labels: toAdd, duplicates, missing }, null, 2));
    if (comment) core.info(`Comment:\n${comment}`);
    core.endGroup();
  } else {
    if (toAdd.length) {
      await gh.request('POST', `/repos/${owner}/${repo}/issues/${number}/labels`, { body: { labels: toAdd } });
    }
    if (comment) {
      // Re-runs (e.g. on "edited") update the earlier triage comment instead of adding another.
      const comments = await gh.paginate(`/repos/${owner}/${repo}/issues/${number}/comments`, { max: 500 });
      const existing = comments.find((c) => isTrustedAuthor(c) && String(c.body ?? '').includes(MARKER));
      const posted = existing
        ? await gh.request('PATCH', `/repos/${owner}/${repo}/issues/comments/${existing.id}`, { body: { body: comment } })
        : await gh.request('POST', `/repos/${owner}/${repo}/issues/${number}/comments`, { body: { body: comment } });
      commentUrl = posted?.html_url ?? '';
    }
  }

  core.appendSummary(
    [
      `## 🤖 Grok issue triage for #${number}`,
      '',
      `| | |`,
      `| --- | --- |`,
      `| Kind | ${result.kind} |`,
      `| Summary | ${String(result.summary ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`,
      `| Labels added | ${toAdd.map((l) => `\`${l}\``).join(', ') || '—'} |`,
      `| Possible duplicates | ${duplicates.map((d) => `#${d.number}`).join(', ') || '—'} |`,
      `| Missing information | ${missing.join('; ').replace(/\|/g, '\\|') || '—'} |`,
      `| Tokens | ${response.usage.inputTokens} in / ${response.usage.outputTokens} out |`,
    ].join('\n'),
  );

  core.setOutput('skipped', 'false');
  core.setOutput('kind', result.kind);
  core.setOutput('summary', String(result.summary ?? ''));
  core.setOutput('labels', JSON.stringify(toAdd));
  core.setOutput('duplicates', JSON.stringify(duplicates.map((d) => d.number)));
  core.setOutput('comment-url', commentUrl);
}

run().catch((err) => core.setFailed(err?.message || String(err)));
