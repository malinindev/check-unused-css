import path from 'node:path';
import { COLORS } from '../consts.js';
import type {
  CssAnalysisResult,
  UnusedClassResultWithClasses,
} from '../types.js';

export const plural = (n: number, word: string): string =>
  `${n} ${word}${n === 1 ? '' : 's'}`;

export const toRel = (file: string, cwd: string): string => {
  const rel = path.relative(cwd, file);
  return rel === '' ? file : rel;
};

export const formatLocationLine = (
  file: string,
  line: number,
  column: number,
  className: string,
  color: string = COLORS.red
): string => {
  return (
    `  ${COLORS.cyan}${file}:${line}:${column}${COLORS.reset} - ` +
    `${color}.${className}${COLORS.reset}`
  );
};

export type ResultWithPartialClasses = UnusedClassResultWithClasses & {
  unusedPartialClasses: NonNullable<
    UnusedClassResultWithClasses['unusedPartialClasses']
  >;
};

/** Modules with unread copies of partial classes (`--check-partials`, #117). */
export const withUnusedPartialClasses = (
  results: CssAnalysisResult[]
): ResultWithPartialClasses[] =>
  results.filter(
    (result): result is ResultWithPartialClasses =>
      result.status === 'correct' &&
      (result.unusedPartialClasses?.length ?? 0) > 0
  );

/**
 * One line per unread partial class per module, located at the partial's
 * rule, which is where the fix goes: `_helpers.scss:5:1 - .showOnMobile (in
 * Card.module.scss, loaded with @use)`. A partial loaded through another one
 * names that one: `(in Card.module.scss, loaded with @forward in
 * styles/_index.scss)`.
 */
export const printPartialClassLines = (
  results: ResultWithPartialClasses[],
  color: string,
  write: (line: string) => void,
  /** Maps a path from a result (relative to the source directory) for display. */
  showPath: (file: string) => string = (file) => file
): void => {
  for (const result of results) {
    for (const usage of result.unusedPartialClasses) {
      const loadedFrom = usage.loadedFrom
        ? ` in ${showPath(usage.loadedFrom)}`
        : '';
      write(
        `${formatLocationLine(showPath(usage.partialFile), usage.line, usage.column, usage.className, color)} ` +
          `(in ${showPath(result.file)}, loaded with @${usage.loadedWith}${loadedFrom})`
      );
    }
    write('');
  }
};
