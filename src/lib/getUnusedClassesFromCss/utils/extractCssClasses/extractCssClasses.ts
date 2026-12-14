import type { AtRule, Container, Document, Rule } from 'postcss';
import postcssScss from 'postcss-scss';
import { parseIgnoreComments } from '../../../../utils/parseIgnoreComments.js';
import {
  extractClassNamesFromAtRule,
  extractClassNamesFromRule,
} from './utils/extractClassNamesFromRule.js';
import { isInsideGlobalScope } from './utils/isInsideGlobalScope.js';
import { isSelectorBearingAtRule } from './utils/isSelectorBearingAtRule.js';

export type CssClassInfo = {
  className: string;
  line: number;
  column: number;
};

/**
 * The local class names a single rule defines, honoring CSS-Modules scope.
 *
 * The rule's inherited scope (global when it sits inside a bare `:global {}`
 * block) is passed as the extraction's starting scope; bare `:global`/`:local`
 * switches within the rule's own selector then toggle it per compound, so a
 * plain class stays global while a `:local` switch or `:local(...)` form flips
 * back to local (issue #101).
 */
const resolveRuleClassNames = (rule: Rule): string[] =>
  extractClassNamesFromRule(rule, isInsideGlobalScope(rule));

export const extractCssClasses = (cssContent: string): string[] => {
  const { isFileIgnored, ignoredLines } = parseIgnoreComments(cssContent);

  if (isFileIgnored) {
    return [];
  }

  const classNames = new Set<string>();

  const root = postcssScss.parse(cssContent);

  root.walkRules((rule) => {
    if (rule.source?.start && ignoredLines.has(rule.source.start.line)) {
      return;
    }

    const ruleClassNames = resolveRuleClassNames(rule);
    for (const className of ruleClassNames) {
      classNames.add(className);
    }
  });

  // Selector-bearing custom at-rules (e.g. `@responsive .item[style*="…"]`)
  // hold their selector in `params` with no inner rule node, so `walkRules`
  // never visits them. Extract their classes from the at-rule params.
  root.walkAtRules((atRule) => {
    if (atRule.source?.start && ignoredLines.has(atRule.source.start.line)) {
      return;
    }

    if (!isSelectorBearingAtRule(atRule)) {
      return;
    }

    const atRuleClassNames = extractClassNamesFromAtRule(atRule);
    for (const className of atRuleClassNames) {
      classNames.add(className);
    }
  });

  return Array.from(classNames);
};

type ClassNode = Rule | AtRule;

const collectClassLocations = (
  cssContent: string,
  isIncluded: (node: ClassNode) => boolean
): CssClassInfo[] => {
  const { isFileIgnored, ignoredLines } = parseIgnoreComments(cssContent);

  if (isFileIgnored) {
    return [];
  }

  const classInfoMap = new Map<string, CssClassInfo>();

  const root = postcssScss.parse(cssContent);

  root.walkRules((rule) => {
    if (rule.source?.start && ignoredLines.has(rule.source.start.line)) {
      return;
    }

    if (!isIncluded(rule)) {
      return;
    }

    const ruleClassNames = resolveRuleClassNames(rule);
    for (const className of ruleClassNames) {
      // Only keep the first occurrence of each class
      if (!classInfoMap.has(className) && rule.source?.start) {
        classInfoMap.set(className, {
          className,
          line: rule.source.start.line,
          column: rule.source.start.column,
        });
      }
    }
  });

  // Selector-bearing custom at-rules (e.g. `@responsive .item[style*="…"]`)
  // hold their selector in `params` with no inner rule node, so `walkRules`
  // never visits them. Extract their classes from the at-rule params.
  root.walkAtRules((atRule) => {
    if (atRule.source?.start && ignoredLines.has(atRule.source.start.line)) {
      return;
    }

    if (!isSelectorBearingAtRule(atRule) || !isIncluded(atRule)) {
      return;
    }

    const atRuleClassNames = extractClassNamesFromAtRule(atRule);
    for (const className of atRuleClassNames) {
      // Only keep the first occurrence of each class
      if (!classInfoMap.has(className) && atRule.source?.start) {
        classInfoMap.set(className, {
          className,
          line: atRule.source.start.line,
          column: atRule.source.start.column,
        });
      }
    }
  });

  return Array.from(classInfoMap.values());
};

export const extractCssClassesWithLocations = (
  cssContent: string
): CssClassInfo[] => collectClassLocations(cssContent, () => true);

// Sass emits nothing at the place a mixin or function body is written: it runs
// only where it is called. A control-flow body depends on values the tool does
// not evaluate, so it is not counted as output, and its rules are left out.
const SKIPPED_AT_RULES = new Set([
  'mixin',
  'function',
  'if',
  'else',
  'each',
  'for',
  'while',
]);

// A `%placeholder` compound, which Sass emits only where it is `@extend`ed.
const PLACEHOLDER_REGEX = /(?:^|[\s>+~(&])%-?[_a-zA-Z]/;

const isPlaceholderOnly = (rule: Rule): boolean =>
  rule.selectors.every((selector) => PLACEHOLDER_REGEX.test(selector));

/**
 * Whether Sass outputs anything under this selector. Sass drops a rule with
 * nothing in it. A `$variable` is not output, and `@at-root` moves its rules
 * out from under the selector. `@include` and `@extend` may put declarations
 * or the selector into the output, so they count.
 */
const hasOutput = (container: Container): boolean =>
  (container.nodes ?? []).some((node) => {
    if (node.type === 'decl') {
      return !node.prop.startsWith('$');
    }
    if (node.type === 'rule') {
      return !isPlaceholderOnly(node) && hasOutput(node);
    }
    if (node.type === 'atrule') {
      const name = node.name.toLowerCase();
      if (name === 'include' || name === 'extend') {
        return true;
      }
      if (name === 'at-root' || SKIPPED_AT_RULES.has(name)) {
        return false;
      }
      return hasOutput(node);
    }
    return false;
  });

/** Whether a `%placeholder`-only rule encloses the node (see `isEmitted`). */
export const isInsidePlaceholder = (node: ClassNode): boolean => {
  let parent: Container | Document | undefined = node.parent;
  for (; parent; parent = parent.parent) {
    if (parent.type === 'rule' && isPlaceholderOnly(parent as Rule)) {
      return true;
    }
  }
  return false;
};

const isEmitted = (node: ClassNode): boolean => {
  if (node.type === 'rule' && (isPlaceholderOnly(node) || !hasOutput(node))) {
    return false;
  }
  // A selector-bearing at-rule with a body, like `@at-root .x { … }`.
  if (node.type === 'atrule' && node.nodes && !hasOutput(node)) {
    return false;
  }

  if (isInsidePlaceholder(node)) {
    return false;
  }

  let parent: Container | Document | undefined = node.parent;
  for (; parent; parent = parent.parent) {
    if (
      parent.type === 'atrule' &&
      SKIPPED_AT_RULES.has((parent as AtRule).name.toLowerCase())
    ) {
      return false;
    }
  }

  return true;
};

/**
 * Like `extractCssClassesWithLocations`, but only the classes of rules that
 * Sass outputs where the file is loaded (#117). Rules inside a mixin, function
 * or `%placeholder` and rules with no output are left out. So are rules inside
 * `@if`/`@each`/`@for`/`@while`, whose output depends on values the tool does
 * not evaluate.
 */
export const extractEmittedCssClassesWithLocations = (
  cssContent: string
): CssClassInfo[] => collectClassLocations(cssContent, isEmitted);
