import type { TSESTree } from '@typescript-eslint/typescript-estree';
import { contentToAst } from '../../findUnusedClasses/utils/contentToAst.js';

/** A re-export of a CSS module: the name it is exported as, and where, 1-based. */
export type ReExportSite = {
  /** `x` in `export { default as x } from`, `*` in `export * from`. */
  exportedName: string;
  line: number;
  column: number;
};

/**
 * A CSS module import: `import styles from '...'` binds the module to
 * `importName`; `export { default as x } from '...'` hands it on to the files
 * that import `x`, which the tool does not follow.
 */
export type CssImport =
  | { importName: string; importPath: string }
  | { reExport: ReExportSite; importPath: string };

type IndexedImport = { index: number; cssImport: CssImport };

const CSS_IMPORT_REGEX =
  /import\s+(\w+)\s+from\s+['"]([^'"]+\.(?:css|scss|sass))['"];?/g;

const CSS_PATH_REGEX = /\.(?:css|scss|sass)$/;

// `export {` or `export *` (maybe `export type`), or `export` followed by `/`
// that may start a comment; and a quoted CSS path somewhere. Files without both
// can't re-export a CSS module, so they are not parsed. A component with
// `export const` does not match; one with a local `export { Card }` does and
// is parsed, since text alone can't tell it from a re-export with comments in
// it. The pattern only looks a few characters past `export`, which keeps the
// scan linear.
const RE_EXPORT_HINT_REGEX = /\bexport\s*(?:type\s+)?[*{/]/;
const CSS_PATH_HINT_REGEX = /\.(?:css|scss|sass)['"]/;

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
): ((index: number) => { line: number; column: number }) => {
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

const nameOf = (node: TSESTree.Identifier | TSESTree.StringLiteral): string =>
  node.type === 'Identifier' ? node.name : node.value;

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
 * Re-exports of a CSS module found in the syntax tree: each value specifier
 * of `export { default as x } from '...'`, and `export * (as x) from '...'`.
 * Type-only re-exports and text in comments don't count. A file that does not
 * parse falls back to the text form: ignoring a module by mistake is safer
 * than missing a re-export of it.
 */
const extractCssReExports = (
  content: string,
  filePath?: string
): IndexedImport[] => {
  if (
    !RE_EXPORT_HINT_REGEX.test(content) ||
    !CSS_PATH_HINT_REGEX.test(content)
  ) {
    return [];
  }

  let ast: TSESTree.Program;
  try {
    ast = contentToAst(content, filePath);
  } catch {
    return matchCssReExports(content);
  }

  const reExports: IndexedImport[] = [];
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
      reExports.push(toReExport(statement, exportedName, importPath));
      continue;
    }

    for (const specifier of statement.specifiers) {
      if (specifier.exportKind !== 'type') {
        reExports.push(
          toReExport(specifier, nameOf(specifier.exported), importPath)
        );
      }
    }
  }
  return reExports;
};

/**
 * The CSS modules a source file imports or re-exports, in source order.
 * `filePath` picks the parser's JSX setting (see `contentToAst`).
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

  imports.push(...extractCssReExports(content, filePath));

  return imports
    .sort((a, b) => a.index - b.index)
    .map(({ cssImport }) => cssImport);
};
