import * as core from '@actions/core';
import * as github from '@actions/github';
import * as fs from 'fs';
import type { ActionInputs, DeviceClass } from './types';

/**
 * Parse a string that could be either JSON array or comma-separated values
 * into an array of numbers.
 */
export function parseNumberList(input: string): number[] {
  if (!input || input.trim() === '') {
    return [];
  }

  const trimmed = input.trim();

  // Try JSON parse first
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((n) => {
          const num = typeof n === 'string' ? parseInt(n, 10) : n;
          if (isNaN(num)) {
            throw new Error(`Invalid number in array: ${n}`);
          }
          return num;
        });
      }
    } catch (e) {
      core.warning(`Failed to parse as JSON array, trying comma-separated: ${trimmed}`);
    }
  }

  // Fall back to comma-separated
  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')
    .map((s) => {
      const num = parseInt(s, 10);
      if (isNaN(num)) {
        throw new Error(`Invalid number: ${s}`);
      }
      return num;
    });
}

/**
 * Parse a string that could be either JSON array or comma-separated values
 * into an array of strings.
 */
export function parseStringList(input: string): string[] {
  if (!input || input.trim() === '') {
    return [];
  }

  const trimmed = input.trim();

  // Try JSON parse first
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((s) => String(s));
      }
    } catch (e) {
      core.warning(`Failed to parse as JSON array, trying comma-separated: ${trimmed}`);
    }
  }

  // Fall back to comma-separated
  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

/**
 * Parse device-class input — must be 'desktop' or 'mobile'. Unset (empty)
 * returns undefined so the template's value, else Runhuman's default, applies.
 */
function parseDeviceClass(input: string): DeviceClass | undefined {
  if (input.trim() === '') {
    return undefined;
  }
  const trimmed = input.trim() as DeviceClass;
  if (trimmed === 'desktop' || trimmed === 'mobile') {
    return trimmed;
  }
  core.warning(`Invalid device-class "${input}", using 'desktop'`);
  return 'desktop';
}

/**
 * Parse all action inputs from GitHub Actions context.
 */
export function parseInputs(): ActionInputs {
  const url = core.getInput('url');
  const apiKey = core.getInput('api-key', { required: true });

  if (!apiKey) {
    throw new Error('api-key is required');
  }

  // Get github repo from context — the repo that triggered this action run
  const { owner, repo } = github.context.repo;
  const githubRepo = `${owner}/${repo}`;

  // Optional override for server-side auto-creation of GitHub issues from
  // extracted findings. Only forwarded when the caller explicitly sets the
  // input — otherwise the project/template default applies. Kept separate
  // from auto-create-github-issues-repo so callers can opt in via just the
  // boolean and rely on the project's default target repo.
  const autoCreateGithubIssuesRaw = core.getInput('auto-create-github-issues');
  const autoCreateGithubIssues = autoCreateGithubIssuesRaw
    ? core.getBooleanInput('auto-create-github-issues')
    : undefined;
  const autoCreateGithubIssuesRepo = core.getInput('auto-create-github-issues-repo') || undefined;
  const autoCreateOnlyTesterSurfaced = core.getInput('only-tester-surfaced-issues')
    ? core.getBooleanInput('only-tester-surfaced-issues')
    : undefined;

  // Parse template inputs
  const template = core.getInput('template') || undefined;
  const templateFile = core.getInput('template-file') || undefined;

  // Load template content from local file if specified (raw content, not parsed)
  let templateContent: string | undefined;
  if (templateFile) {
    try {
      if (!fs.existsSync(templateFile)) {
        throw new Error(`Template file not found: ${templateFile}`);
      }
      templateContent = fs.readFileSync(templateFile, 'utf-8');
      core.info(`Loaded template content from file: ${templateFile}`);
    } catch (error) {
      throw new Error(`Failed to load template file "${templateFile}": ${error}`);
    }
  }

  // Validate: can't use both template and template-file
  if (template && templateFile) {
    core.warning('Both "template" and "template-file" specified. Using "template-file" (local takes precedence).');
  }

  return {
    url,
    apiKey,
    githubToken: core.getInput('github-token') || process.env.GITHUB_TOKEN || '',

    // Template configuration
    template: templateFile ? undefined : template, // Only use server-side template if no local file
    templateFile,
    templateContent,

    // Test context sources
    description: core.getInput('description') || undefined,
    prNumbers: parseNumberList(core.getInput('pr-numbers')),
    issueNumbers: parseNumberList(core.getInput('issue-numbers')),
    includeLinkedIssues: core.getBooleanInput('include-linked-issues'),

    // Label callbacks
    onSuccessAddLabels: parseStringList(core.getInput('on-success-add-labels')),
    onSuccessRemoveLabels: parseStringList(core.getInput('on-success-remove-labels')),
    onFailureAddLabels: parseStringList(core.getInput('on-failure-add-labels')),
    onFailureRemoveLabels: parseStringList(core.getInput('on-failure-remove-labels')),
    onNotTestableAddLabels: parseStringList(core.getInput('on-not-testable-add-labels')),
    onNotTestableRemoveLabels: parseStringList(core.getInput('on-not-testable-remove-labels')),
    onTimeoutAddLabels: parseStringList(core.getInput('on-timeout-add-labels')),
    onTimeoutRemoveLabels: parseStringList(core.getInput('on-timeout-remove-labels')),

    // Workflow control
    failOnError: core.getBooleanInput('fail-on-error'),
    failOnFailure: core.getBooleanInput('fail-on-failure'),
    failOnTimeout: core.getBooleanInput('fail-on-timeout'),
    waitForResult: core.getBooleanInput('wait-for-result'),
    postPrComment: core.getBooleanInput('post-pr-comment'),

    // API configuration - always use production
    apiUrl: 'https://qa-experiment.fly.dev',

    // Test configuration. Duration, device class and only-tester-surfaced are
    // sent only when the caller sets them: an empty input is unset, so the
    // template's value (the API merges `request ?? template`), else
    // Runhuman's own default, applies.
    targetDurationMinutes: parseTargetDurationMinutes(core.getInput('target-duration-minutes')),
    deviceClass: parseDeviceClass(core.getInput('device-class')),
    outputSchema: parseOutputSchema(core.getInput('output-schema')),
    requiresRunhumanApkInstall: core.getBooleanInput('requires-runhuman-apk-install'),

    // Code-context (#3320). All three live under metadata server-side; the
    // GitHub Action surfaces them as inputs so PR workflows can score
    // against the PR's HEAD SHA instead of the staging repo's base index.
    enableCodeContext: core.getBooleanInput('enable-code-context'),
    commitSha: core.getInput('commit-sha') || undefined,
    commitBaseSha: core.getInput('commit-base-sha') || undefined,
    waitForCodeContextOverlay: core.getBooleanInput('wait-for-code-context'),

    // Repository context
    githubRepo,
    githubRepos: [githubRepo],
    autoCreateGithubIssues,
    autoCreateGithubIssuesRepo,
    autoCreateOnlyTesterSurfaced,
  };
}

/**
 * Parse target-duration-minutes input. Unset (empty) returns undefined.
 */
function parseTargetDurationMinutes(input: string): number | undefined {
  if (input.trim() === '') {
    return undefined;
  }
  return parseInt(input.trim(), 10);
}

/**
 * Parse output-schema JSON input
 */
function parseOutputSchema(input: string): Record<string, unknown> | undefined {
  if (!input || input.trim() === '') {
    return undefined;
  }

  try {
    return JSON.parse(input.trim());
  } catch (e) {
    core.warning(`Failed to parse output-schema as JSON: ${input}`);
    return undefined;
  }
}
