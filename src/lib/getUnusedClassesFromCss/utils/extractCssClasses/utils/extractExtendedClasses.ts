import postcssScss from 'postcss-scss';
import { extractClassNamesFromSelector } from './extractClassNamesFromRule.js';

/**
 * Returns the classes that `@extend` targets in a Sass file. Sass fails the
 * build when the target of an `@extend` is missing, so an extended class must
 * stay even when no source file reads it (#117). An `!optional` extend doesn't
 * fail without its target, so its classes are not returned.
 *
 * Each target is read with the same selector parser as class definitions, so
 * escaped names like `.md\:flex` match. Targets are parsed one by one: a
 * `%placeholder` target doesn't parse and must not drop the others.
 */
export const extractExtendedClasses = (cssContent: string): string[] => {
  const extendedClasses = new Set<string>();

  postcssScss.parse(cssContent).walkAtRules('extend', (atRule) => {
    if (/!optional\b/i.test(atRule.params)) {
      return;
    }
    for (const target of atRule.params.split(',')) {
      for (const className of extractClassNamesFromSelector(target.trim())) {
        extendedClasses.add(className);
      }
    }
  });

  return Array.from(extendedClasses);
};
