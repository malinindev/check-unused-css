import type { TSESTree } from '@typescript-eslint/typescript-estree';
import type { Node } from 'estree';
import { walk } from 'estree-walker';
import { contentToAst } from '../../findUnusedClasses/utils/contentToAst.js';

/** Where a dynamic `import()` call starts, 1-based. */
export type DynamicImportSite = {
  line: number;
  column: number;
};

/**
 * A CSS module import: `import styles from '...'` binds the module to
 * `importName`; `import('...')` loads it at `dynamicImport` without a binding
 * the tool can follow.
 */
export type CssImport =
  | { importName: string; importPath: string }
  | { dynamicImport: DynamicImportSite; importPath: string };

type IndexedImport = { index: number; cssImport: CssImport };

const CSS_IMPORT_REGEX =
  /import\s+(\w+)\s+from\s+['"]([^'"]+\.(?:css|scss|sass))['"];?/g;

const CSS_PATH_REGEX = /\.(?:css|scss|sass)$/;

// Block comments, such as `/* webpackChunkName: "x" */`. A comment body can't
// contain `*/`, which keeps every pattern built on it linear.
const BLOCK_COMMENTS = String.raw`(?:\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/\s*)*`;

// `import` followed by `(`, maybe with comments between, and not a method
// named `import`.
const IMPORT_CALL = String.raw`(?<![\w$.])import\s*${BLOCK_COMMENTS}\(`;

// A dynamic import and a quoted CSS path somewhere: files without both can't
// hold a dynamic CSS import, so they are not parsed.
const DYNAMIC_IMPORT_HINT_REGEX = new RegExp(IMPORT_CALL);
const CSS_PATH_HINT_REGEX = /\.(?:css|scss|sass)['"`]/;

// The text form of a dynamic CSS import, used only when the file does not
// parse: a string literal or a template literal without substitutions,
// optionally after block comments.
const DYNAMIC_CSS_IMPORT_REGEX = new RegExp(
  String.raw`${IMPORT_CALL}\s*${BLOCK_COMMENTS}(?:(['"])([^'"]+\.(?:css|scss|sass))\1|\`([^\`$]+\.(?:css|scss|sass))\`)\s*[,)]`,
  'g'
);

const toSite = (content: string, index: number): DynamicImportSite => {
  const before = content.slice(0, index);
  const lineStart = before.lastIndexOf('\n') + 1;
  return {
    line: before.split('\n').length,
    column: index - lineStart + 1,
  };
};

const staticSpecifier = (source: TSESTree.Expression): string | null => {
  if (source.type === 'Literal' && typeof source.value === 'string') {
    return source.value;
  }
  if (source.type === 'TemplateLiteral' && source.expressions.length === 0) {
    return source.quasis[0]?.value.cooked ?? null;
  }
  return null;
};

const matchDynamicCssImports = (content: string): IndexedImport[] =>
  [...content.matchAll(DYNAMIC_CSS_IMPORT_REGEX)].flatMap((match) => {
    const importPath = match[2] ?? match[3];
    if (!importPath) {
      return [];
    }
    return [
      {
        index: match.index,
        cssImport: {
          dynamicImport: toSite(content, match.index),
          importPath,
        },
      },
    ];
  });

/**
 * `import('./x.module.css')` calls found in the syntax tree, so text in
 * comments and strings and the type-only `typeof import('...')` don't count.
 * A file that does not parse falls back to the text form: ignoring a module
 * by mistake is safer than missing a dynamic import of it.
 */
const extractDynamicCssImports = (
  content: string,
  filePath?: string
): IndexedImport[] => {
  if (
    !DYNAMIC_IMPORT_HINT_REGEX.test(content) ||
    !CSS_PATH_HINT_REGEX.test(content)
  ) {
    return [];
  }

  let ast: TSESTree.Program;
  try {
    ast = contentToAst(content, filePath);
  } catch {
    return matchDynamicCssImports(content);
  }

  const imports: IndexedImport[] = [];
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
      imports.push({
        index: current.range[0],
        cssImport: {
          dynamicImport: { line, column: column + 1 },
          importPath,
        },
      });
    },
  });
  return imports;
};

/**
 * The CSS modules a source file imports, in source order. `filePath` picks
 * the parser's JSX setting for the dynamic-import pass (see `contentToAst`).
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

  imports.push(...extractDynamicCssImports(content, filePath));

  return imports
    .sort((a, b) => a.index - b.index)
    .map(({ cssImport }) => cssImport);
};
