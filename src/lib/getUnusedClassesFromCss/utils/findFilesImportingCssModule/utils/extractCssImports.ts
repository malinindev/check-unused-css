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

const CSS_IMPORT_REGEX =
  /import\s+(\w+)\s+from\s+['"]([^'"]+\.(?:css|scss|sass))['"];?/g;

// `import('./x.module.css')` with a string literal or a template literal
// without substitutions as the specifier, optionally after block comments
// such as `/* webpackChunkName: "x" */`. The lookbehind keeps out
// `loader.import(...)` and identifiers ending in `import`.
const DYNAMIC_CSS_IMPORT_REGEX =
  /(?<![\w$.])import\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)*(?:(['"])([^'"]+\.(?:css|scss|sass))\1|`([^`$]+\.(?:css|scss|sass))`)\s*[,)]/g;

const toSite = (content: string, index: number): DynamicImportSite => {
  const before = content.slice(0, index);
  const lineStart = before.lastIndexOf('\n') + 1;
  return {
    line: before.split('\n').length,
    column: index - lineStart + 1,
  };
};

export const extractCssImports = (content: string): CssImport[] => {
  const imports: { index: number; cssImport: CssImport }[] = [];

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

  for (const match of content.matchAll(DYNAMIC_CSS_IMPORT_REGEX)) {
    const importPath = match[2] ?? match[3];

    if (importPath) {
      imports.push({
        index: match.index,
        cssImport: {
          dynamicImport: toSite(content, match.index),
          importPath,
        },
      });
    }
  }

  return imports
    .sort((a, b) => a.index - b.index)
    .map(({ cssImport }) => cssImport);
};
