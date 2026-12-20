# Runhuman Action

Unified GitHub Action for running human QA tests on URLs, PRs, and issues with real testers.

## Features

- **Test URLs directly** with explicit instructions
- **Test GitHub Issues** linked to PRs
- **Automatic issue discovery** from PR bodies
- **Automatic project management** - projects are auto-created based on your GitHub repository
- **Label management** based on test outcomes
- **Workflow failure control** for CI/CD integration
- **User-scoped API keys** - one key works across all your projects

## Quick Start

Get your API key from [runhuman.com/settings/api-keys](https://runhuman.com/settings/api-keys) and add it as `RUNHUMAN_API_KEY` in your repository secrets.

## Usage

### Basic: Test a URL with description

```yaml
- uses: volter-ai/runhuman-action@v1
  with:
    url: 'https://staging.example.com'
    description: 'Test the login flow and verify error messages'
    api-key: ${{ secrets.RUNHUMAN_API_KEY }}
```

**How it works:** The action automatically creates a project for your repository (`owner/repo`) if one doesn't exist, then runs the test against it.

### Test linked issues from a PR (Recommended)

```yaml
- uses: volter-ai/runhuman-action@v1
  with:
    url: 'https://staging.example.com'
    pr-numbers: '[${{ github.event.pull_request.number }}]'
    api-key: ${{ secrets.RUNHUMAN_API_KEY }}
    github-token: ${{ secrets.GITHUB_TOKEN }}
    on-success-add-labels: '["stage:done"]'
    on-success-remove-labels: '["stage:qa"]'
    on-failure-add-labels: '["runhuman:qa-failed"]'
    fail-on-failure: true
```

This is the recommended approach for PR-based workflows. The action:
1. Finds all issues linked in the PR body (e.g., "Closes #123")
2. Analyzes each issue to determine if it's testable by a human
3. Creates test jobs for testable issues
4. Updates labels based on test outcomes

### Test specific issues

```yaml
- uses: volter-ai/runhuman-action@v1
  with:
    url: 'https://staging.example.com'
    issue-numbers: '[123, 456, 789]'
    api-key: ${{ secrets.RUNHUMAN_API_KEY }}
    github-token: ${{ secrets.GITHUB_TOKEN }}
```

### Combined: PRs + issues + description

```yaml
- uses: volter-ai/runhuman-action@v1
  with:
    url: 'https://staging.example.com'
    pr-numbers: '[123]'
    issue-numbers: '[456]'
    description: 'Also verify the header renders correctly'
    api-key: ${{ secrets.RUNHUMAN_API_KEY }}
    github-token: ${{ secrets.GITHUB_TOKEN }}
```

### Full Example: PR Workflow with Auto-QA

```yaml
name: PR Workflow

on:
  pull_request:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      # Your existing tests
      - name: Run unit tests
        run: npm test

      # Deploy to staging
      - name: Deploy to staging
        run: ./deploy-staging.sh

      # Run human QA on linked issues
      - name: QA Test
        uses: volter-ai/runhuman-action@v1
        with:
          url: ${{ vars.STAGING_URL }}
          pr-numbers: '[${{ github.event.pull_request.number }}]'
          api-key: ${{ secrets.RUNHUMAN_API_KEY }}
          target-duration-minutes: 5
          on-success-add-labels: '["qa:passed"]'
          on-failure-add-labels: '["qa:failed"]'
          fail-on-failure: true
```

## Inputs

| Input | Required | Default | Description |
|-------|----------|---------|-------------|
| `url` | No | - | URL to test (must be publicly accessible). Optional when the template supplies one. |
| `hold-until-deployed-url` | No | - | Public `https` URL that serves the deployed version (e.g. a version endpoint returning the commit SHA). With `hold-until-deployed-body`, the job stays pending (unseen by testers, uncharged) until a GET of this URL (redirects not followed) returns that body; if it does not within 60 minutes of creation, the job fails as `deployment_not_live` at no charge. With `wait-for-result: true`, the step waits through the hold before the test's own wait begins. Set both or neither. |
| `hold-until-deployed-body` | No | - | The body `hold-until-deployed-url` serves once the deployment is live (e.g. `${{ github.sha }}`), compared after trimming whitespace, 1-256 characters. Set both or neither. |
| `hold-until-deployed-also` | No | - | More URLs the deployment must serve before the job is released, one per line as `<url> <expected-body>` separated by whitespace, at most 4. The job stays held until `hold-until-deployed-url` and every URL here serve their bodies, under the same rules and 60-minute limit. Requires `hold-until-deployed-url` and `hold-until-deployed-body`. |
| `hold-replace-key` | No | - | A key (1-200 characters) naming what this held job waits for. The key is shared across the whole organization: creating the job ends every earlier job in the organization with the same key that is still held, at no charge, so a newer push replaces an older one still waiting. Make it unique per repository, workflow step and ref (e.g. `${{ github.repository }} ${{ github.ref_name }} <template>`); a key such as the branch alone would let two steps of one workflow, or two repositories pushing the same branch, end each other's jobs. Requires `hold-until-deployed-url` and `hold-until-deployed-body`. |
| `api-key` | Yes | - | User-scoped Runhuman API key (get from [Settings → API Keys](https://runhuman.com/settings/api-keys)) |
| `description` | No | - | Test instructions for the tester. They replace a template's instructions; PRs and issues are added to them in the test plan. |
| `pr-numbers` | No | - | PR numbers to find linked issues (JSON array or comma-separated) |
| `issue-numbers` | No | - | Issue numbers to test directly (JSON array or comma-separated) |
| `github-token` | No | `${{ github.token }}` | GitHub token for reading PR/issue data |
| `api-url` | No | `https://runhuman.com` | Runhuman API base URL |
| `target-duration-minutes` | No | Unset with a template: the template's value, else the project's default duration (named templates only), else Runhuman's default (15 minutes, 30 for PR/issue jobs). Unset without a template: 5. | Target test duration (1-60 minutes) |
| `device-class` | No | Unset with a template: the template's value, else left unset. Unset without a template: desktop. | Device class: desktop or mobile |
| `output-schema` | No | - | JSON schema for structured test results |
| `only-tester-surfaced-issues` | No | Unset with a template: the template's value, else Runhuman's default (false). Unset without a template: false. | When auto-creation is enabled and `true`, skip auto-filing issues the tester did not flag (telemetry-only findings) |
| `auto-create-github-issues-repo` | No | Triggering repo | Target repo (`owner/repo`) for auto-created GitHub issues when the template/project has `autoCreateGithubIssues` enabled. Must be one of the project's linked repos. |
| `requires-runhuman-apk-install` | No | `false` | **Internal (@volter.ai only).** Request the Runhuman dual-device self-test flow — routes to testers with the APK-install capability. Rejected with 403 for non-Volter callers. Distinct from generic third-party APK-install jobs; gated because a tester cannot screen-share a reinstall of the app doing the screen-sharing. |

An input set to an empty string (for example `${{ inputs.x }}` evaluating to `''`) is unset. A template is `template`, or `template-file` with non-empty content.

### Code Context

When the project has a repo connected, these inputs let test results reflect the code at the head of your PR rather than the default branch. See the [Code Context docs](https://runhuman.com/docs/code-context) for the full picture.

| Input | Required | Default | Description |
|-------|----------|---------|-------------|
| `enable-code-context` | No | `false` | Turn on Code Context for this run. Requires a repo to be connected to the project. |
| `commit-sha` | No | - | Commit SHA the deployed app corresponds to (typically `${{ github.event.pull_request.head.sha }}`). |
| `commit-base-sha` | No | - | Base commit SHA the PR is merging into (typically `${{ github.event.pull_request.base.sha }}`). Set alongside `commit-sha` so results reflect the PR's actual changes. |
| `wait-for-code-context` | No | `false` | Wait up to 90 seconds for the PR's code to be ready before scoring. When `false`, the test proceeds immediately and results may reflect the default branch instead of the PR. |
| `sentry-tags` | No | - | Sentry event tags this job's Sentry correlation filters on, one `key=value` per line. Merged over the project's Sentry mapping tags (these win on the same key); with any set, only events carrying them are correlated. Keys follow Sentry's rule (1-32 letters, digits, `_`, `.`, `:` or `-`), values are 1-200 characters; a line that is not `key=value`, a bad key or value, or a repeated key fails the step. |

**Recommended PR workflow** (the four inputs are designed to be used together):

```yaml
- uses: volter-ai/runhuman-action@v1
  with:
    url: https://staging.example.com
    pr-numbers: '[${{ github.event.pull_request.number }}]'
    api-key: ${{ secrets.RUNHUMAN_API_KEY }}
    enable-code-context: true
    commit-sha: ${{ github.event.pull_request.head.sha }}
    commit-base-sha: ${{ github.event.pull_request.base.sha }}
    wait-for-code-context: true
```

### Label Callbacks

| Input | Description |
|-------|-------------|
| `on-success-add-labels` | Labels to add on test success (JSON array) |
| `on-success-remove-labels` | Labels to remove on test success (JSON array) |
| `on-failure-add-labels` | Labels to add on test failure (JSON array) |
| `on-failure-remove-labels` | Labels to remove on test failure (JSON array) |
| `on-not-testable-add-labels` | Labels to add when issue is not testable (JSON array) |
| `on-not-testable-remove-labels` | Labels to remove when issue is not testable (JSON array) |
| `on-timeout-add-labels` | Labels to add on test timeout (JSON array) |
| `on-timeout-remove-labels` | Labels to remove on test timeout (JSON array) |

### Workflow Control

| Input | Default | Description |
|-------|---------|-------------|
| `fail-on-error` | `true` | Fail the workflow on system errors |
| `fail-on-failure` | `true` | Fail the workflow if any test fails |
| `fail-on-timeout` | `false` | Fail the workflow if tester times out |
| `wait-for-result` | `true` | Wait for test completion. Set to `false` for fire-and-forget mode. |
| `post-pr-comment` | `false` | When `true`, Runhuman keeps one comment on each PR in `pr-numbers`, posted through your organization's Runhuman GitHub App: "queued" with the job link when the job is created, then edited in place when the job ends with the tester narrative, the AI-extracted issues and a link to the full session (video, key moments, timeline), or a short line if the job was not testable, failed, was cancelled or expired. Works with `wait-for-result: false`. Each run posts its own comment. Requires `pr-numbers`. The comment is posted by Runhuman's GitHub App, which needs access to the repository and the Pull requests (read and write) permission; without them no comment is posted and the step prints a warning. |

## Outputs

| Output | Description |
|--------|-------------|
| `status` | Test status (completed, error, timeout, no-issues, created) |
| `success` | Whether all tests passed (true/false) |
| `tested-issues` | JSON array of tested issue numbers |
| `passed-issues` | JSON array of passed issue numbers |
| `failed-issues` | JSON array of failed issue numbers |
| `not-testable-issues` | JSON array of not-testable issue numbers |
| `timed-out-issues` | JSON array of timed-out issue numbers |
| `results` | Full JSON results object |
| `cost-usd` | Total cost in USD |
| `duration-seconds` | Total duration in seconds |
| `job-ids` | JSON array of Runhuman job IDs |
| `job-urls` | JSON array of job URLs for viewing results |
| `extracted-issues` | JSON array of AI-extracted issues with severity, reproduction steps, and related issue detection |

### Extracted Issues Schema

Each item in the `extracted-issues` JSON array has this structure:

```typescript
{
  title: string;                    // Short issue title
  description: string;              // Detailed description
  severity: 'critical' | 'high' | 'medium' | 'low';
  reproductionSteps: string[];      // Steps to reproduce
  suggestedLabels: string[];        // Suggested GitHub labels
  relatedIssues?: Array<{
    issueNumber: number;            // GitHub issue number
    title: string;                  // Issue title
    state: 'open' | 'closed';      // Current state
    relation: 'duplicate' | 'related';
    confidence: number;             // 0.0–1.0
    reason: string;                 // Why it's related
  }>;
}
```

- **`duplicate`** (confidence > 70%): The finding matches an existing issue — comment on it instead of creating a new one.
- **`related`** (confidence 30–70%): Similar but distinct — mention when creating a new issue.

### Fire-and-Forget Mode

Create test jobs without waiting for results. Useful for triggering QA as a side-effect without blocking the workflow:

```yaml
- uses: volter-ai/runhuman-action@v1
  with:
    url: https://staging.example.com
    pr-numbers: '[${{ github.event.pull_request.number }}]'
    api-key: ${{ secrets.RUNHUMAN_API_KEY }}
    wait-for-result: false
    post-pr-comment: true
```

When `wait-for-result: false`:
- Jobs are created and the action exits immediately with `status: created`
- With `post-pr-comment: true`, the PR still gets the result: Runhuman edits its comment when the job ends
- `job-ids` and `job-urls` outputs are still populated
- Labels are not applied (outcome is unknown)
- `fail-on-error` still fails the step when a job could not be created; the other `fail-on-*` flags are ignored

## Authentication & Project Management

### User-Scoped API Keys

Runhuman uses **user-scoped API keys** that work across all your projects:

- **Get your key:** Visit [runhuman.com/settings/api-keys](https://runhuman.com/settings/api-keys)
- **Add to repository:** Store as `RUNHUMAN_API_KEY` in your repository secrets
- **Use anywhere:** The same key works for all your repositories

### Automatic Project Creation

When you run a test, Runhuman automatically:

1. **Looks up your repository** (`owner/repo` from GitHub context)
2. **Finds or creates a project** for that repository
3. **Runs the test** against that project

You don't need to manually create projects or configure project IDs. Everything is automatic based on your GitHub repository.

## How It Works

1. **Collect Issues**: Finds issues from PRs (via body/title references) and explicit `issue-numbers`
2. **Deduplicate**: Removes duplicate issues
3. **Analyze Testability**: Determines which issues can be tested by a human
4. **Run Tests**: Creates Runhuman jobs for each testable issue (auto-creating projects as needed)
5. **Extract Issues**: AI extracts structured issues from tester findings with related issue detection. When `enable-code-context: true` and a `commit-sha` is provided, results reflect the code at that commit.
6. **Apply Labels**: Updates issue labels based on outcomes
7. **Report Results**: Sets outputs (including `extracted-issues`) and optionally fails the workflow

## Error Handling

The action includes built-in retry logic for transient errors:

- **Network errors** (ECONNRESET, ETIMEDOUT, etc.) - retried up to 3 times
- **Server errors** (503, 502, 504, 500, 429) - retried up to 3 times with exponential backoff

If analysis or job creation fails after retries, the action fails rather than silently skipping issues. This ensures issues aren't closed without proper verification.

## License

MIT
