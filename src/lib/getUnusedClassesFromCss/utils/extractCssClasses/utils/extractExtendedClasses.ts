import postcssScss from 'postcss-scss';

// A plain class in an `@extend` target: `.btn` in `@extend .btn;`.
const CLASS_IN_TARGET_REGEX = /\.((?:--|-?[_a-zA-Z])[\w-]*)/g;

/**
 * Returns the classes that `@extend` targets in a Sass file. Sass fails the
 * build when the target of an `@extend` is missing, so an extended class must
 * stay even when no source file reads it (#117). An `!optional` extend doesn't
 * fail without its target, so its classes are not returned.
 */
export const extractExtendedClasses = (cssContent: string): string[] => {
  const extendedClasses = new Set<string>();

  postcssScss.parse(cssContent).walkAtRules('extend', (atRule) => {
    if (/!optional\b/i.test(atRule.params)) {
      return;
    }
    for (const match of atRule.params.matchAll(CLASS_IN_TARGET_REGEX)) {
      if (match[1]) {
        extendedClasses.add(match[1]);
      }
    }
  });

  return Array.from(extendedClasses);
};
