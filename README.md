# 🏷️ Grok Issue Triage

**Label new issues, spot duplicates and ask for missing details automatically, powered by [xAI Grok](https://x.ai/api).**

[![CI](https://github.com/naver323-dev/grok-issue-triage/actions/workflows/ci.yml/badge.svg)](https://github.com/naver323-dev/grok-issue-triage/actions/workflows/ci.yml)
![Dependencies: 0](https://img.shields.io/badge/dependencies-0-brightgreen)
![Node 24](https://img.shields.io/badge/runtime-node24-blue)
[![License: MIT](https://img.shields.io/badge/license-MIT-black)](LICENSE)

> Bring your own key: the action calls the Grok API with your `XAI_API_KEY`. Without a key it skips cleanly instead of failing.

## What it does

When someone opens an issue, Grok:

1. **Labels it** with your repository's existing labels. It never invents labels, and you can restrict or exclude labels.
2. **Finds likely duplicates** among recent open issues and links them.
3. **Asks for missing details** on bug reports, such as steps to reproduce, versions or logs, in a short and friendly comment.
4. **Replies in the issue's language** by default (`language: auto`), or in the language you choose.

It stays quiet when there is nothing useful to say. In the default `comment: auto` mode it comments only when details are missing or a duplicate is found.

## Quick start

1. Create an API key in the [xAI console](https://console.x.ai) and save it as the repository secret `XAI_API_KEY`.
2. Add `.github/workflows/issue-triage.yml`:

```yaml
name: Issue Triage

on:
  issues:
    types: [opened]

permissions:
  issues: write

jobs:
  triage:
    runs-on: ubuntu-latest
    steps:
      - uses: naver323-dev/grok-issue-triage@v1
        with:
          xai-api-key: ${{ secrets.XAI_API_KEY }}
```

## Example comment

This example is illustrative.

> Thanks for reporting this! To help us reproduce it, could you share:
> - Your Safari version and macOS version
> - Any errors in the browser console when you click **Log in**
>
> **Possibly related issues:**
> - #19: Same login button problem on Safari 18
>
> <sub>🤖 Automated triage by grok-issue-triage. Labels: `bug`, `browser: safari`.</sub>

## Recipes

<details>
<summary><b>Only allow certain labels</b></summary>

```yaml
      - uses: naver323-dev/grok-issue-triage@v1
        with:
          xai-api-key: ${{ secrets.XAI_API_KEY }}
          labels: bug, enhancement, question, documentation, area: api, area: ui
          max-labels: 2
```
</details>

<details>
<summary><b>Never apply some labels</b></summary>

```yaml
          exclude-labels: release, wontfix, good first issue
```
</details>

<details>
<summary><b>Labels only, no comments</b></summary>

```yaml
          comment: never
```
</details>

<details>
<summary><b>Re-triage when an issue is edited</b></summary>

```yaml
on:
  issues:
    types: [opened, edited]
```

On re-runs the action updates its earlier comment instead of posting a new one.
</details>

<details>
<summary><b>Triage an old issue by hand</b></summary>

```yaml
on:
  workflow_dispatch:
    inputs:
      issue:
        description: Issue number
        required: true

jobs:
  triage:
    runs-on: ubuntu-latest
    permissions:
      issues: write
    steps:
      - uses: naver323-dev/grok-issue-triage@v1
        with:
          xai-api-key: ${{ secrets.XAI_API_KEY }}
          issue-number: ${{ inputs.issue }}
```
</details>

## Inputs

<!-- INPUTS:START -->
| Input | Default | Description |
| --- | --- | --- |
| `xai-api-key` | — | Your xAI API key (store it as a secret, e.g. secrets.XAI_API_KEY). When empty, triage is skipped without failing. |
| `github-token` | `${{ github.token }}` | Token used to read issues, add labels and comment. Needs issues: write. |
| `model` | `grok-4.3` | Grok model to use. |
| `language` | `auto` | Language for the comment, e.g. English or Korean. "auto" replies in the language of the issue. |
| `labels` | — | Labels Grok may apply (comma or newline separated). Empty = every label in the repository. |
| `exclude-labels` | — | Labels Grok must never apply, e.g. "release, wontfix". |
| `max-labels` | `3` | Maximum number of labels to add. |
| `duplicate-detection` | `true` | Compare the issue with recent open issues and point out likely duplicates. |
| `duplicate-search-limit` | `100` | How many recent open issues to compare against. |
| `comment` | `auto` | When to comment: auto (only for missing details or duplicates), always, or never. |
| `instructions` | — | Extra triage instructions, e.g. "Use area:* labels for the affected package." |
| `skip-label` | `no-grok-triage` | Issues with this label are not triaged. |
| `triage-bots` | `false` | Also triage issues opened by bots. |
| `issue-number` | — | Triage this issue instead of the one from the event (useful with workflow_dispatch). |
| `max-output-tokens` | `4000` | Maximum tokens Grok may generate. |
| `reasoning-effort` | — | Optional reasoning effort passed to the model (supported values depend on the model). |
| `api-base-url` | `https://api.x.ai/v1` | Base URL of the xAI API. |
| `dry-run` | `false` | Print the result instead of labelling and commenting. |
<!-- INPUTS:END -->

## Outputs

<!-- OUTPUTS:START -->
| Output | Description |
| --- | --- |
| `skipped` | "true" when the issue was not triaged. |
| `kind` | bug, feature, question, documentation or other. |
| `summary` | One-sentence summary of the issue. |
| `labels` | Labels that were added, as a JSON array. |
| `duplicates` | Likely duplicate issue numbers, as a JSON array. |
| `comment-url` | URL of the triage comment, if one was posted. |
<!-- OUTPUTS:END -->

## Safety

- Issue text is treated as **untrusted input**. Grok can only choose labels from the allowed list, and only duplicates from the issues it was shown are kept.
- Links and images are stripped from model-written comments, and `@mentions` are neutralised, so a crafted issue can't make the bot post spam links or ping people.
- Issues opened by bots and issues labelled `no-grok-triage` are skipped.
- The API key is masked in logs. Requests are sent with `store: false`.

## Cost

One small request per issue: the issue text, your label list and up to `duplicate-search-limit` recent issue titles. With the default `grok-4.3` this is typically a fraction of a cent per issue. See [Grok API pricing](https://docs.grok.com/docs/models).

## Development

```bash
npm test
```

## Related

- [grok-pr-review](https://github.com/naver323-dev/grok-pr-review): AI code review with inline comments.
- [grok-release-notes](https://github.com/naver323-dev/grok-release-notes): categorized release notes from merged PRs.

## License

[MIT](LICENSE)

*Not affiliated with xAI. "Grok" is a trademark of its owner.*
