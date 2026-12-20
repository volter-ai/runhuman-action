import * as core from '@actions/core';
import * as github from '@actions/github';
import * as fs from 'fs';
import {
  DEPLOYMENT_HOLD_MAX_ALSO,
  type ActionInputs,
  type DeploymentTarget,
  type DeviceClass,
  type HoldUntilDeployed,
} from './types';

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
 * Parse device-class input — must be 'desktop' or 'mobile'. Empty returns undefined.
 */
function parseDeviceClass(input: string): DeviceClass | undefined {
  if (input === '') {
    return undefined;
  }
  if (input === 'desktop' || input === 'mobile') {
    return input;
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

  // The template the API receives: a non-empty local file's content, else the
  // template name (dropped when a template file is given). An empty file is
  // no template: the API takes its no-template path.
  const serverTemplate = templateFile ? undefined : template;
  const { targetDurationMinutes, deviceClass, autoCreateOnlyTesterSurfaced } =
    parseTemplateFieldInputs(!!(templateContent || serverTemplate));

  return {
    url,
    apiKey,
    githubToken: core.getInput('github-token') || process.env.GITHUB_TOKEN || '',

    // Template configuration
    template: serverTemplate, // Only use server-side template if no local file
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

    // Test configuration
    targetDurationMinutes,
    deviceClass,
    outputSchema: parseOutputSchema(core.getInput('output-schema')),
    holdUntilDeployed: parseHoldUntilDeployed(
      core.getInput('hold-until-deployed-url'),
      core.getInput('hold-until-deployed-body'),
      core.getInput('hold-until-deployed-also'),
      core.getInput('hold-replace-key')
    ),
    requiresRunhumanApkInstall: core.getBooleanInput('requires-runhuman-apk-install'),

    // Code-context (#3320). All three live under metadata server-side; the
    // GitHub Action surfaces them as inputs so PR workflows can score
    // against the PR's HEAD SHA instead of the staging repo's base index.
    enableCodeContext: core.getBooleanInput('enable-code-context'),
    commitSha: core.getInput('commit-sha') || undefined,
    commitBaseSha: core.getInput('commit-base-sha') || undefined,
    waitForCodeContextOverlay: core.getBooleanInput('wait-for-code-context'),

    // Sentry correlation: tag filters for this job's events.
    sentryTags: parseSentryTags(core.getInput('sentry-tags')),

    // Repository context
    githubRepo,
    githubRepos: [githubRepo],
    autoCreateGithubIssues,
    autoCreateGithubIssuesRepo,
    autoCreateOnlyTesterSurfaced,
  };
}

/**
 * Values sent for an unset target-duration-minutes, device-class or
 * only-tester-surfaced-issues when the job has no template.
 */
const NO_TEMPLATE_DEFAULTS = {
  targetDurationMinutes: 5,
  deviceClass: 'desktop',
  autoCreateOnlyTesterSurfaced: false,
} as const;

/**
 * Parse the inputs a template can also supply. The rule for an unset input
 * (empty, including an expression that evaluates to '') lives here and only
 * here:
 * - with a template, it is left undefined, so buildJobRequest omits it and the
 *   API applies the template's value (it merges each field as
 *   `request ?? template`), else the project's default duration (named
 *   templates only), else Runhuman's default (15 minutes, 30 for PR/issue
 *   jobs); device class stays unset;
 * - without a template, it takes NO_TEMPLATE_DEFAULTS.
 * A value the caller sets is always sent.
 */
function parseTemplateFieldInputs(hasTemplate: boolean): {
  targetDurationMinutes?: number;
  deviceClass?: DeviceClass;
  autoCreateOnlyTesterSurfaced?: boolean;
} {
  const unset: Partial<typeof NO_TEMPLATE_DEFAULTS> = hasTemplate ? {} : NO_TEMPLATE_DEFAULTS;
  return {
    targetDurationMinutes:
      parseTargetDurationMinutes(core.getInput('target-duration-minutes')) ?? unset.targetDurationMinutes,
    deviceClass: parseDeviceClass(core.getInput('device-class')) ?? unset.deviceClass,
    autoCreateOnlyTesterSurfaced:
      (core.getInput('only-tester-surfaced-issues')
        ? core.getBooleanInput('only-tester-surfaced-issues')
        : undefined) ?? unset.autoCreateOnlyTesterSurfaced,
  };
}

/**
 * Parse target-duration-minutes input. Unset (empty) returns undefined.
 */
function parseTargetDurationMinutes(input: string): number | undefined {
  if (input === '') {
    return undefined;
  }
  return parseInt(input, 10);
}

/**
 * Parse hold-until-deployed-url and hold-until-deployed-body: both set holds
 * the job until the URL serves the body; neither leaves the job unheld. One
 * without the other is a mistake that would silently start testing before the
 * deploy, so it fails the step. hold-until-deployed-also and hold-replace-key
 * extend that hold, so either one without the primary pair fails the step too.
 * URL, body and key rules are the API's.
 */
function parseHoldUntilDeployed(
  url: string,
  expectedBody: string,
  alsoInput: string,
  replaceKey: string
): HoldUntilDeployed | undefined {
  if (url === '' && expectedBody === '') {
    for (const [name, value] of [['hold-until-deployed-also', alsoInput], ['hold-replace-key', replaceKey]]) {
      if (value !== '') {
        throw new Error(
          `${name} is set but hold-until-deployed-url and hold-until-deployed-body are empty. It extends that hold, so set both of them too.`
        );
      }
    }
    return undefined;
  }
  if (url === '' || expectedBody === '') {
    const [given, missing] = url === ''
      ? ['hold-until-deployed-body', 'hold-until-deployed-url']
      : ['hold-until-deployed-url', 'hold-until-deployed-body'];
    throw new Error(
      `${given} is set but ${missing} is empty. Set both to hold the job until the deployment is live, or neither.`
    );
  }
  const also = parseHoldUntilDeployedAlso(alsoInput);
  return {
    url,
    expectedBody,
    ...(also.length > 0 ? { also } : {}),
    ...(replaceKey !== '' ? { replaceKey } : {}),
  };
}

/**
 * Parse hold-until-deployed-also: each non-empty line is `<url> <expected-body>`,
 * the URL ending at the first whitespace and the body being the rest of the line.
 */
function parseHoldUntilDeployedAlso(input: string): DeploymentTarget[] {
  const lines = input.split('\n').map(line => line.trim()).filter(line => line !== '');
  if (lines.length > DEPLOYMENT_HOLD_MAX_ALSO) {
    throw new Error(
      `hold-until-deployed-also has ${lines.length} lines; at most ${DEPLOYMENT_HOLD_MAX_ALSO} are allowed.`
    );
  }
  return lines.map(line => {
    const match = /^(\S+)\s+(.+)$/.exec(line);
    if (!match) {
      throw new Error(
        `hold-until-deployed-also line "${line}" is not "<url> <expected-body>" separated by whitespace.`
      );
    }
    return { url: match[1], expectedBody: match[2] };
  });
}

/** Sentry's tag key rule: 1-32 of letters, digits, `_`, `.`, `:` and `-`. */
const SENTRY_TAG_KEY = /^[A-Za-z0-9_.:-]{1,32}$/;
/** Sentry's longest tag value. */
const SENTRY_TAG_VALUE_MAX = 200;

/**
 * Parse sentry-tags: one `key=value` per non-empty line, the key ending at the
 * first `=`, both trimmed. Strict, since a filter that silently drops a line
 * correlates the wrong events: a line without `=`, a key outside Sentry's tag
 * key rule, an empty value or one over 200 characters, or a repeated key fails
 * the step.
 */
export function parseSentryTags(input: string): Record<string, string> {
  const tags: Record<string, string> = Object.create(null);
  for (const line of input.split('\n').map(l => l.trim()).filter(l => l !== '')) {
    const eq = line.indexOf('=');
    if (eq < 0) {
      throw new Error(`sentry-tags line "${line}" is not "key=value".`);
    }
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (!SENTRY_TAG_KEY.test(key)) {
      throw new Error(
        `sentry-tags key "${key}" is not a Sentry tag key: 1-32 letters, digits, "_", ".", ":" or "-".`
      );
    }
    if (value === '' || value.length > SENTRY_TAG_VALUE_MAX) {
      throw new Error(`sentry-tags value for "${key}" must be 1-${SENTRY_TAG_VALUE_MAX} characters.`);
    }
    if (Object.hasOwn(tags, key)) {
      throw new Error(`sentry-tags sets "${key}" twice.`);
    }
    tags[key] = value;
  }
  return tags;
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
