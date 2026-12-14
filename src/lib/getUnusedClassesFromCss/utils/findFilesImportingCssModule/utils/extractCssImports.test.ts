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

  describe('re-export of a CSS module (#114)', () => {
    test.each([
      [
        'a renamed default',
        `export { default as cardStyles } from './Card.module.css';`,
        { exportedName: 'cardStyles', line: 1, column: 10 },
      ],
      [
        'the default',
        `export { default } from "./Card.module.scss";`,
        { exportedName: 'default', line: 1, column: 10 },
      ],
      [
        'a namespace',
        `export * as cardStyles from './Card.module.sass';`,
        { exportedName: 'cardStyles', line: 1, column: 1 },
      ],
      [
        'everything',
        `\nexport * from './Card.module.css';`,
        { exportedName: '*', line: 2, column: 1 },
      ],
    ])('records %s with the export site, 1-based', (_label, source, reExport) => {
      expect(extractCssImports(source, 'index.ts')).toEqual([
        { reExport, importPath: expect.stringMatching(/^\.\/Card\.module\./) },
      ]);
    });

    test('records each specifier of a multi-name re-export', () => {
      expect(
        extractCssImports(
          `export { default as a, title } from './Card.module.css';`,
          'index.ts'
        )
      ).toEqual([
        {
          reExport: { exportedName: 'a', line: 1, column: 10 },
          importPath: './Card.module.css',
        },
        {
          reExport: { exportedName: 'title', line: 1, column: 24 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('keeps imports and re-exports in source order', () => {
      expect(
        extractCssImports(
          `import styles from './Card.module.css';\nexport { default as cardStyles } from './Card.module.css';`,
          'index.ts'
        )
      ).toEqual([
        { importName: 'styles', importPath: './Card.module.css' },
        {
          reExport: { exportedName: 'cardStyles', line: 2, column: 10 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test.each([
      [
        'a type-only re-export',
        `export type { default as T } from './Card.module.css';`,
      ],
      [
        'a type-only specifier',
        `export { type default as T } from './Card.module.css';`,
      ],
      ['a re-export of a non-CSS module', `export { default } from './Card';`],
      [
        'a re-export in a comment',
        `// export { default } from './Card.module.css';`,
      ],
      ['a local export', `const s = 1;\nexport { s };`],
    ])('ignores %s', (_label, source) => {
      expect(extractCssImports(source, 'index.ts')).toEqual([]);
    });

    test('skips inline type-only specifiers when the file does not parse', () => {
      expect(
        extractCssImports(
          `export { type default as T } from './Card.module.css';\nconst = ;`,
          'index.ts'
        )
      ).toEqual([]);
    });

    test('keeps the value specifiers of a mixed re-export when the file does not parse', () => {
      expect(
        extractCssImports(
          `export { type default as T, default as cardStyles } from './Card.module.css';\nconst = ;`,
          'index.ts'
        )
      ).toEqual([
        {
          reExport: { exportedName: 'cardStyles', line: 1, column: 1 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('keeps a value export named type when the file does not parse', () => {
      expect(
        extractCssImports(
          `export { type as x } from './Card.module.css';\nconst = ;`,
          'index.ts'
        )
      ).toEqual([
        {
          reExport: { exportedName: 'x', line: 1, column: 1 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('finds a re-export with a comment after export', () => {
      expect(
        extractCssImports(
          `export /* styles */ { default as cardStyles } from './Card.module.css';`,
          'index.ts'
        )
      ).toEqual([
        {
          reExport: { exportedName: 'cardStyles', line: 1, column: 23 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('finds a re-export with a line comment after export', () => {
      expect(
        extractCssImports(
          `export // barrel\n{ default as cardStyles } from './Card.module.css';`,
          'index.ts'
        )
      ).toEqual([
        {
          reExport: { exportedName: 'cardStyles', line: 2, column: 3 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('falls back on export{ without a space when the file does not parse', () => {
      expect(
        extractCssImports(
          `export{ default as cardStyles } from './Card.module.css';\nconst = ;`,
          'index.ts'
        )
      ).toEqual([
        {
          reExport: { exportedName: 'cardStyles', line: 1, column: 1 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('reads many unclosed export { in linear time when the file does not parse', () => {
      const source = `${'export { '.repeat(20_000)}\nconst = ;\nconst s = './x.module.css';`;
      const started = performance.now();

      extractCssImports(source, 'index.ts');
      expect(performance.now() - started).toBeLessThan(1000);
    });

    test('drops the quotes of a string export name when the file does not parse', () => {
      expect(
        extractCssImports(
          `export { default as 'card-styles' } from './Card.module.css';\nconst = ;`,
          'index.ts'
        )
      ).toEqual([
        {
          reExport: { exportedName: 'card-styles', line: 1, column: 1 },
          importPath: './Card.module.css',
        },
      ]);
    });

    test('does not count a local export next to a CSS import', () => {
      expect(
        extractCssImports(
          `import s from './Card.module.css';\nexport { s };`,
          'index.ts'
        )
      ).toEqual([{ importName: 's', importPath: './Card.module.css' }]);
    });

    test('reads many re-exports in linear time when the file does not parse', () => {
      const source = `${"export * from './a.module.css';\n".repeat(20_000)}const = ;`;
      const started = performance.now();

      expect(extractCssImports(source, 'index.ts')).toHaveLength(20_000);
      expect(performance.now() - started).toBeLessThan(1000);
    });

    test('reads a long comment in a specifier in linear time when the file does not parse', () => {
      const source = `export { default /*${' '.repeat(50_000)}*/ as cardStyles } from './Card.module.css';\nconst = ;`;
      const started = performance.now();

      expect(
        extractCssImports(source, 'index.ts').map((entry) =>
          'reExport' in entry ? entry.reExport.exportedName : null
        )
      ).toEqual(['cardStyles']);
      expect(performance.now() - started).toBeLessThan(1000);
    });

    test.each([
      [
        'holding a brace',
        `export { default /* } */ as cardStyles } from './Card.module.css';`,
      ],
      [
        'before from',
        `export { default as cardStyles } /* lazy */ from './Card.module.css';`,
      ],
    ])('finds a re-export with a comment %s', (_label, source) => {
      expect(
        extractCssImports(source, 'index.ts').map((entry) =>
          'reExport' in entry ? entry.reExport.exportedName : null
        )
      ).toEqual(['cardStyles']);
    });

    test('falls back to the text match when the file does not parse', () => {
      expect(
        extractCssImports(
          `export { default as cardStyles } from './Card.module.css';\nconst = ;`,
          'index.ts'
        )
      ).toEqual([
        {
          reExport: { exportedName: 'cardStyles', line: 1, column: 1 },
          importPath: './Card.module.css',
        },
      ]);
    });
  });
});
