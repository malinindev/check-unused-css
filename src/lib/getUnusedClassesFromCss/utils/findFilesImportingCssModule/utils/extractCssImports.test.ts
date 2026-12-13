import { describe, expect, test } from 'bun:test';
import { extractCssImports } from './extractCssImports.js';

describe('extractCssImports', () => {
  test('records a default import with its name', () => {
    expect(
      extractCssImports(`import styles from './Card.module.css';`)
    ).toEqual([{ importName: 'styles', importPath: './Card.module.css' }]);
  });

  describe('dynamic import() of a CSS module (#113)', () => {
    test('records the call site, 1-based', () => {
      expect(
        extractCssImports(
          `const load = () =>\n  import('./Card.module.css').then((m) => m.default);`
        )
      ).toEqual([
        {
          dynamicImport: { line: 2, column: 3 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('accepts double quotes, whitespace and a trailing options argument', () => {
      expect(
        extractCssImports(
          `await import (\n  "./a.module.scss",\n);\nimport("./b.module.sass", { with: {} });`
        )
      ).toEqual([
        {
          dynamicImport: { line: 1, column: 7 },
          importPath: './a.module.scss',
        },
        {
          dynamicImport: { line: 4, column: 1 },
          importPath: './b.module.sass',
        },
      ]);
    });

    test('accepts a bundler magic comment before the specifier', () => {
      expect(
        extractCssImports(
          `import(/* webpackChunkName: "card" */ './Card.module.css');`
        )
      ).toEqual([
        {
          dynamicImport: { line: 1, column: 1 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('accepts a template literal without substitutions', () => {
      expect(extractCssImports('import(`./Card.module.css`);')).toEqual([
        {
          dynamicImport: { line: 1, column: 1 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('keeps static and dynamic imports in source order', () => {
      expect(
        extractCssImports(
          `import a from './a.module.css';\nconst b = import('./b.module.css');`
        )
      ).toEqual([
        { importName: 'a', importPath: './a.module.css' },
        {
          dynamicImport: { line: 2, column: 11 },
          importPath: './b.module.css',
        },
      ]);
    });

    test('ignores import() of a non-CSS module and a non-literal specifier', () => {
      expect(
        extractCssImports(
          `import('./Card.tsx');\nimport(\`./\${name}.module.css\`);\nimport(path);`
        )
      ).toEqual([]);
    });

    test('does not mistake a method named import for a dynamic import', () => {
      expect(extractCssImports(`loader.import('./Card.module.css');`)).toEqual(
        []
      );
    });
  });
});
