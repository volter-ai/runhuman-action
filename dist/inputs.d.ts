import { type ActionInputs } from './types';
/**
 * Parse a string that could be either JSON array or comma-separated values
 * into an array of numbers.
 */
export declare function parseNumberList(input: string): number[];
/**
 * Parse a string that could be either JSON array or comma-separated values
 * into an array of strings.
 */
export declare function parseStringList(input: string): string[];
/**
 * Parse all action inputs from GitHub Actions context.
 */
export declare function parseInputs(): ActionInputs;
/**
 * Parse sentry-tags: one `key=value` per non-empty line, the key ending at the
 * first `=`, both trimmed. Strict, since a filter that silently drops a line
 * correlates the wrong events: a line without `=`, a key outside Sentry's tag
 * key rule, an empty value or one over 200 characters, or a repeated key fails
 * the step.
 */
export declare function parseSentryTags(input: string): Record<string, string>;
