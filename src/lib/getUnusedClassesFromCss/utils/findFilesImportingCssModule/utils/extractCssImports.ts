import type { TSESTree } from '@typescript-eslint/typescript-estree';
import type { Node } from 'estree';
import { walk } from 'estree-walker';
import { contentToAst } from '../../findUnusedClasses/utils/contentToAst.js';

/** Where a dynamic `import()` call starts, 1-based. */
export type DynamicImportSite = {
  line: number;
  column: number;
};

/** A re-export of a CSS module: the name it is exported as, and where, 1-based. */
export type ReExportSite = {
  /** `x` in `export { default as x } from`, `*` in `export * from`. */
  exportedName: string;
  line: number;
  column: number;
};

/**
 * A CSS module import: `import styles from '...'` binds the module to
 * `importName`; `import('...')` loads it at `dynamicImport` without a binding
 * the tool can follow; `export { default as x } from '...'` hands it on to the
 * files that import `x` (followed later, see `followReExports`).
 */
export type CssImport =
  | { importName: string; importPath: string }
  | { dynamicImport: DynamicImportSite; importPath: string }
  | { reExport: ReExportSite; importPath: string };

type IndexedImport = { index: number; cssImport: CssImport };

const CSS_IMPORT_REGEX =
  /import\s+(\w+)\s+from\s+['"]([^'"]+\.(?:css|scss|sass))['"];?/g;

const CSS_PATH_REGEX = /\.(?:css|scss|sass)$/;

// A quoted CSS path somewhere in the file: without one, the file can't hold a
// dynamic import or a re-export of a CSS module, so it is not parsed.
const CSS_PATH_HINT_REGEX = /\.(?:css|scss|sass)['"`]/;

// `import` followed by `(`, or by `/` that may start a comment before it, and
// not a method named `import`. Each hint only looks a few characters past its
// keyword, which keeps the scan linear.
const DYNAMIC_IMPORT_HINT_REGEX = /(?<![\w$.])import\s*[(/]/;

// `export {` or `export *` (maybe `export type`), or `export` followed by `/`
// that may start a comment. A component with `export const` does not match;
// one with a local `export { Card }` does and is parsed, since text alone
// can't tell it from a re-export with comments in it.
const RE_EXPORT_HINT_REGEX = /\bexport\s*(?:type\s+)?[*{/]/;

// The text form of a dynamic CSS import, used only when the file does not
// parse: a string literal or a template literal without substitutions. A
// comment inside the call is not followed here, so a file that does not parse
// keeps the behaviour it had before dynamic imports were indexed.
const DYNAMIC_CSS_IMPORT_REGEX =
  /(?<![\w$.])import\s*\(\s*(?:(['"])([^'"]+\.(?:css|scss|sass))\1|`([^`$]+\.(?:css|scss|sass))`)\s*[,)]/g;

// The text form of a CSS re-export, used only when the file does not parse:
// `export * from`, `export * as x from` or `export { ... } from`, not
// `export type`. The braces can't hold `{`, so each match stops at the next
// brace and the scan stays linear.
const CSS_RE_EXPORT_REGEX =
  /\bexport\s*(?!type\b)(?:\*(?:\s+as\s+([\w$]+))?|\{([^{}]*)\})\s*from\s*(['"])([^'"]+\.(?:css|scss|sass))\3/g;

// Turns offsets into 1-based line and column. Offsets must not decrease, so
// each character is read once however many matches there are.
const siteLocator = (
  content: string
): ((index: number) => DynamicImportSite) => {
  let line = 1;
  let lineStart = 0;
  let scanned = 0;
  return (index) => {
    for (let i = scanned; i < index; i++) {
      if (content.charCodeAt(i) === 10) {
        line++;
        lineStart = i + 1;
      }
    }
    scanned = Math.max(scanned, index);
    return { line, column: index - lineStart + 1 };
  };
};

export const staticSpecifier = (source: TSESTree.Expression): string | null => {
  if (source.type === 'Literal' && typeof source.value === 'string') {
    return source.value;
  }
  if (source.type === 'TemplateLiteral' && source.expressions.length === 0) {
    return source.quasis[0]?.value.cooked ?? null;
  }
  return null;
};

const matchDynamicCssImports = (content: string): IndexedImport[] => {
  const toSite = siteLocator(content);
  return [...content.matchAll(DYNAMIC_CSS_IMPORT_REGEX)].flatMap((match) => {
    const importPath = match[2] ?? match[3];
    if (!importPath) {
      return [];
    }
    return [
      {
        index: match.index,
        cssImport: {
          dynamicImport: toSite(match.index),
          importPath,
        },
      },
    ];
  });
};

// The exported names of the value specifiers in `{ default as x, type T, y }`:
// `['x', 'y']`. A `type` specifier exports no value; `type as x` is the value
// export named `type`, exported as `x`.
const valueExportedNames = (specifiers: string): string[] =>
  specifiers
    .split(',')
    .map((specifier) => specifier.trim())
    .filter(
      (specifier) => specifier !== '' && !/^type\s+(?!as\b)/.test(specifier)
    )
    // The exported name is the last word: `default as x`, `x`.
    .map((specifier) => specifier.split(/\s+/).pop() ?? specifier)
    .map((name) => name.replace(/^(['"])(.*)\1$/, '$2'));

const matchCssReExports = (content: string): IndexedImport[] => {
  const toSite = siteLocator(content);
  return [...content.matchAll(CSS_RE_EXPORT_REGEX)].flatMap((match) => {
    const importPath = match[4];
    if (!importPath) {
      return [];
    }
    const exportedNames =
      match[2] === undefined ? [match[1] ?? '*'] : valueExportedNames(match[2]);
    const site = toSite(match.index);
    return exportedNames.map((exportedName) => ({
      index: match.index,
      cssImport: { reExport: { exportedName, ...site }, importPath },
    }));
  });
};

export const nameOf = (
  node: TSESTree.Identifier | TSESTree.StringLiteral
): string => (node.type === 'Identifier' ? node.name : node.value);

const toReExport = (
  node: TSESTree.Node,
  exportedName: string,
  importPath: string
): IndexedImport => ({
  index: node.range[0],
  cssImport: {
    reExport: {
      exportedName,
      line: node.loc.start.line,
      column: node.loc.start.column + 1,
    },
    importPath,
  },
});

/**
 * Dynamic imports and re-exports of CSS modules found in the syntax tree.
 * `import('./x.module.css')` counts when its specifier is a string or a
 * template literal without substitutions; each value specifier of
 * `export { default as x } from '...'` counts, and `export * (as x) from
 * '...'`. Text in comments and strings, the type-only `typeof import('...')`
 * and type-only re-exports don't count.
 *
 * The file is parsed once for both, and only when a hint says it may hold one.
 * A file that does not parse falls back to the text forms: ignoring a module
 * by mistake is safer than missing a dynamic import or a re-export of it.
 */
const extractOpaqueCssUses = (
  content: string,
  filePath?: string
): IndexedImport[] => {
  if (!CSS_PATH_HINT_REGEX.test(content)) {
    return [];
  }
  const wantsDynamic = DYNAMIC_IMPORT_HINT_REGEX.test(content);
  const wantsReExports = RE_EXPORT_HINT_REGEX.test(content);
  if (!wantsDynamic && !wantsReExports) {
    return [];
  }

  let ast: TSESTree.Program;
  try {
    ast = contentToAst(content, filePath);
  } catch {
    return [
      ...(wantsDynamic ? matchDynamicCssImports(content) : []),
      ...(wantsReExports ? matchCssReExports(content) : []),
    ];
  }

  const uses: IndexedImport[] = [];

  if (wantsDynamic) {
    walk(ast as Node, {
      enter(node: Node): void {
        const current = node as unknown as TSESTree.Node;
        if (current.type !== 'ImportExpression') {
          return;
        }
        const importPath = staticSpecifier(current.source);
        if (importPath === null || !CSS_PATH_REGEX.test(importPath)) {
          return;
        }
        const { line, column } = current.loc.start;
        uses.push({
          index: current.range[0],
          cssImport: {
            dynamicImport: { line, column: column + 1 },
            importPath,
          },
        });
      },
    });
  }

  if (wantsReExports) {
    for (const statement of ast.body) {
      if (
        (statement.type !== 'ExportNamedDeclaration' &&
          statement.type !== 'ExportAllDeclaration') ||
        statement.source === null ||
        statement.exportKind === 'type' ||
        !CSS_PATH_REGEX.test(statement.source.value)
      ) {
        continue;
      }
      const importPath = statement.source.value;

      if (statement.type === 'ExportAllDeclaration') {
        const exportedName = statement.exported
          ? nameOf(statement.exported)
          : '*';
        uses.push(toReExport(statement, exportedName, importPath));
        continue;
      }

      for (const specifier of statement.specifiers) {
        if (specifier.exportKind !== 'type') {
          uses.push(
            toReExport(specifier, nameOf(specifier.exported), importPath)
          );
        }
      }
    }
  }

  return uses;
};

/**
 * The CSS modules a source file imports, loads with `import()` or re-exports,
 * in source order. `filePath` picks the parser's JSX setting (see
 * `contentToAst`).
 */
export const extractCssImports = (
  content: string,
  filePath?: string
): CssImport[] => {
  const imports: IndexedImport[] = [];

  for (const match of content.matchAll(CSS_IMPORT_REGEX)) {
    const importName = match[1];
    const importPath = match[2];

    if (importName && importPath) {
      imports.push({
        index: match.index,
        cssImport: { importName, importPath },
      });
    }
  }

  imports.push(...extractOpaqueCssUses(content, filePath));

  return imports
    .sort((a, b) => a.index - b.index)
    .map(({ cssImport }) => cssImport);
};
