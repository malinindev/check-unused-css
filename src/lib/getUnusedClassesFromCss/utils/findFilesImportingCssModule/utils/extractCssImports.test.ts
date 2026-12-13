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

    test('ignores import() text in a comment or a string', () => {
      expect(
        extractCssImports(
          `// import('./a.module.css');\n/* import('./b.module.css') */\nconst s = "import('./c.module.css')";`,
          'Card.tsx'
        )
      ).toEqual([]);
    });

    test('ignores the type-only typeof import()', () => {
      expect(
        extractCssImports(
          `type Styles = typeof import('./Card.module.css');`,
          'Card.ts'
        )
      ).toEqual([]);
    });

    test('accepts a comment after the specifier', () => {
      expect(
        extractCssImports(`import('./Card.module.css' /* lazy */);`, 'Card.ts')
      ).toEqual([
        {
          dynamicImport: { line: 1, column: 1 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('keeps a .ts generic arrow parseable (no JSX in .ts)', () => {
      expect(
        extractCssImports(
          `const id = <T,>(x: T) => x;\nconst y = <string>import('./Card.module.css');`,
          'Card.ts'
        )
      ).toEqual([
        {
          dynamicImport: { line: 2, column: 19 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('falls back to the text match when the file does not parse', () => {
      expect(
        extractCssImports(`import('./Card.module.css');\nconst = ;`, 'Card.ts')
      ).toEqual([
        {
          dynamicImport: { line: 1, column: 1 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('reads block comments in linear time when the file does not parse', () => {
      const comments = '/* a */ '.repeat(40);
      const source = `import(/* x */ './Page');\n${'*/ /* '.repeat(40)}\nconst = ;\n${comments}\nconst list = ['./x.module.css'];`;
      const started = performance.now();

      expect(extractCssImports(source, 'Card.ts')).toEqual([]);
      expect(performance.now() - started).toBeLessThan(1000);
    });

    test('does not join comments across code when the file does not parse', () => {
      expect(
        extractCssImports(
          `import(/* x */ './Page');\nconst list = [/* first */ './b.module.css', 'x'];\nconst = ;`,
          'Card.ts'
        )
      ).toEqual([]);
    });

    test('accepts a comment between import and the parenthesis', () => {
      expect(
        extractCssImports(`import /* lazy */ ('./Card.module.css');`, 'Card.ts')
      ).toEqual([
        {
          dynamicImport: { line: 1, column: 1 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('accepts a line comment between import and the parenthesis', () => {
      expect(
        extractCssImports(`import // lazy\n('./Card.module.css');`, 'Card.ts')
      ).toEqual([
        {
          dynamicImport: { line: 1, column: 1 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test.each([
      ['inside one comment', (body: string) => `/* ${body} */`],
      ['never closed', (body: string) => body],
    ])('scans many import /* starts %s in linear time', (_label, wrap) => {
      const source = `${wrap('import /* '.repeat(20_000))}\nconst s = './x.module.css';`;
      const started = performance.now();

      extractCssImports(source, 'Card.ts');
      expect(performance.now() - started).toBeLessThan(1000);
    });

    test('reads many dynamic imports in linear time when the file does not parse', () => {
      const source = `${"import('./a.module.css');\n".repeat(20_000)}const = ;`;
      const started = performance.now();

      expect(extractCssImports(source, 'Card.ts')).toHaveLength(20_000);
      expect(performance.now() - started).toBeLessThan(1000);
    });

    test('does not mistake a method named import for a dynamic import', () => {
      expect(extractCssImports(`loader.import('./Card.module.css');`)).toEqual(
        []
      );
    });
  });
});
