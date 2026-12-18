import type postcss from 'postcss';
import postcssScss from 'postcss-scss';

const splitTokens = (value: string): string[] =>
  value
    .split(/\s+/)
    .map((name) => name.trim())
    .filter((name) => name.length > 0);

/**
 * Returns the class names referenced via `composes:` that are defined in the
 * SAME file. Composing a class is a use of it, so these targets count as used
 * — but they still exist locally, so they are NOT dropped from the defined set.
 *
 * Only same-file targets are returned. `composes: x from '…'` and
 * `composes: x from global` reference another module, so they are skipped.
 */
export const extractComposedClasses = (root: postcss.Root): string[] => {
  const localComposedClasses = new Set<string>();

  root.walkDecls('composes', (decl) => {
    const tokens = splitTokens(decl.value);

    // A `from` token (`composes: a b from <source>`) makes the whole
    // declaration reference another module, so it adds no local class. Checked
    // as a token, not a substring, so a class named `from-…` stays local.
    if (tokens.includes('from')) {
      return;
    }

    for (const className of tokens) {
      localComposedClasses.add(className);
    }
  });

  return Array.from(localComposedClasses);
};

/** `composes: a b from './other.module.css'`: the class names and the path. */
export type ComposesFromModule = {
  classNames: string[];
  importPath: string;
};

const QUOTED_PATH_REGEX = /^(['"])(.+)\1$/;

/**
 * The `composes:` declarations that take classes from another module, with
 * the quoted path they name. `composes: x from global` names no module, so it
 * is skipped, like the same-file form.
 */
export const extractComposesFromModules = (
  root: postcss.Root
): ComposesFromModule[] => {
  const composes: ComposesFromModule[] = [];

  root.walkDecls('composes', (decl) => {
    const tokens = splitTokens(decl.value);
    const fromIndex = tokens.indexOf('from');
    if (fromIndex <= 0) {
      return;
    }

    const source = tokens.slice(fromIndex + 1).join(' ');
    const importPath = QUOTED_PATH_REGEX.exec(source)?.[2];
    if (!importPath) {
      return;
    }

    composes.push({ classNames: tokens.slice(0, fromIndex), importPath });
  });

  return composes;
};

/**
 * Same as {@link extractComposedClasses} but takes raw CSS text, so callers
 * that only hold the file contents don't have to parse it themselves.
 */
export const extractComposedClassesFromContent = (
  cssContent: string
): string[] => extractComposedClasses(postcssScss.parse(cssContent));
