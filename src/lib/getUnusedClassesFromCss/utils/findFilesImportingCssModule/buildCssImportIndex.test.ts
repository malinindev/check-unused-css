import type { Mock } from 'bun:test';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getNonExistentClassesFromCss } from '../../../getNonExistentClassesFromCss.js';
import { getUnusedClassesFromCss } from '../../getUnusedClassesFromCss.js';
import { buildCssImportIndex } from './buildCssImportIndex.js';
import { findFilesImportingCssModule } from './findFilesImportingCssModule.js';

describe('buildCssImportIndex', () => {
  let testDir: string;
  let readSpy: Mock<typeof fs.readFileSync> | null = null;

  beforeEach(() => {
    testDir = fs.mkdtempSync(path.join(tmpdir(), 'buildCssImportIndex-'));
  });

  afterEach(() => {
    readSpy?.mockRestore();
    readSpy = null;
    fs.rmSync(testDir, { recursive: true, force: true });
  });

  const createFile = (filePath: string, content: string): void => {
    const fullPath = path.join(testDir, filePath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf-8');
  };

  const countReads = (spy: Mock<typeof fs.readFileSync>, file: string) =>
    spy.mock.calls.filter(
      ([readPath]) =>
        typeof readPath === 'string' &&
        path.resolve(readPath) === path.resolve(testDir, file)
    ).length;

  test('lists a file under every module it imports', async () => {
    createFile(
      'Card.tsx',
      `import a from './a.module.css';
import b from './b.module.css';`
    );
    createFile('a.module.css', '.a {}');
    createFile('b.module.css', '.b {}');

    const index = await buildCssImportIndex(testDir);

    expect(
      await findFilesImportingCssModule('a.module.css', testDir, index)
    ).toEqual([{ file: 'Card.tsx', importName: 'a' }]);
    expect(
      await findFilesImportingCssModule('b.module.css', testDir, index)
    ).toEqual([{ file: 'Card.tsx', importName: 'b' }]);
  });

  test('keeps the first import when one file imports a module twice', async () => {
    createFile(
      'app/Card.tsx',
      `import first from './Card.module.css';
import second from '../app/Card.module.css';`
    );
    createFile('app/Card.module.css', '.card {}');

    const index = await buildCssImportIndex(testDir);

    expect(
      await findFilesImportingCssModule('app/Card.module.css', testDir, index)
    ).toEqual([{ file: 'app/Card.tsx', importName: 'first' }]);
  });

  test('lists a dynamic import() with its call site (#113)', async () => {
    createFile(
      'Promo.tsx',
      `export const load = () =>
  import('./Card.module.css');`
    );
    createFile('Card.module.css', '.card {}');

    const index = await buildCssImportIndex(testDir);

    expect(
      await findFilesImportingCssModule('Card.module.css', testDir, index)
    ).toEqual([{ file: 'Promo.tsx', dynamicImport: { line: 2, column: 3 } }]);
  });

  test('keeps a dynamic import() beside a static import of the same module (#113)', async () => {
    createFile(
      'Card.tsx',
      `import styles from './Card.module.css';
const lazy = import('./Card.module.css');
const again = import('./Card.module.css');`
    );
    createFile('Card.module.css', '.card {}');

    const index = await buildCssImportIndex(testDir);

    expect(
      await findFilesImportingCssModule('Card.module.css', testDir, index)
    ).toEqual([
      { file: 'Card.tsx', importName: 'styles' },
      { file: 'Card.tsx', dynamicImport: { line: 2, column: 14 } },
    ]);
  });

  test('keeps a re-export beside an import of the same module in one file (#114)', async () => {
    createFile(
      'index.ts',
      `import styles from './Card.module.css';
export { default as cardStyles } from './Card.module.css';
export * as again from './Card.module.css';`
    );
    createFile('Card.module.css', '.card {}');

    const index = await buildCssImportIndex(testDir);

    expect(
      await findFilesImportingCssModule('Card.module.css', testDir, index)
    ).toEqual([
      { file: 'index.ts', importName: 'styles' },
      {
        file: 'index.ts',
        reExport: { exportedName: 'cardStyles', line: 2, column: 10 },
      },
      {
        file: 'index.ts',
        reExport: { exportedName: 'again', line: 3, column: 1 },
      },
    ]);
  });

  describe('follows a CSS re-export to the files that import it (#114)', () => {
    // Sorted, since the glob that lists source files has no fixed order.
    const importers = async (css = 'components/Card/Card.module.css') =>
      (
        await findFilesImportingCssModule(
          css,
          testDir,
          await buildCssImportIndex(testDir)
        )
      ).sort((a, b) =>
        `${a.file}\0${'importName' in a ? a.importName : ''}`.localeCompare(
          `${b.file}\0${'importName' in b ? b.importName : ''}`
        )
      );

    const barrel = (
      body = `export { default as cardStyles } from './Card.module.css';`
    ) => {
      createFile('components/Card/Card.module.css', '.card {}');
      createFile('components/Card/index.ts', body);
    };

    test('a named import from the barrel becomes an importer of the module', async () => {
      barrel();
      createFile('Page.tsx', `import { cardStyles } from './components/Card';`);

      expect(await importers()).toEqual([
        { file: 'Page.tsx', importName: 'cardStyles' },
      ]);
    });

    test.each([
      [
        'a renamed import',
        `import { cardStyles as cs } from './components/Card/index.js';`,
        'cs',
      ],
      [
        'an import of the index file',
        `import { cardStyles } from './components/Card/index';`,
        'cardStyles',
      ],
      [
        'a mixed import',
        `import Other, { cardStyles, other } from './components/Card';`,
        'cardStyles',
      ],
    ])('follows %s', async (_label, source, importName) => {
      barrel();
      createFile('Page.tsx', source);

      expect(await importers()).toEqual([{ file: 'Page.tsx', importName }]);
    });

    test.each([
      ['./index.js'],
      ['./index'],
      ['.'],
    ])('follows an import of %s next to the barrel', async (specifier) => {
      barrel();
      createFile(
        'components/Card/Page.tsx',
        `import { cardStyles } from '${specifier}';`
      );

      expect(await importers()).toEqual([
        { file: 'components/Card/Page.tsx', importName: 'cardStyles' },
      ]);
    });

    test('follows a default re-export to a default import', async () => {
      barrel(`export { default } from './Card.module.css';`);
      createFile('Page.tsx', `import cardStyles from './components/Card';`);

      expect(await importers()).toEqual([
        { file: 'Page.tsx', importName: 'cardStyles' },
      ]);
    });

    test('follows an import through a tsconfig path alias', async () => {
      createFile(
        'tsconfig.json',
        JSON.stringify({
          compilerOptions: { baseUrl: '.', paths: { '~/*': ['./*'] } },
        })
      );
      barrel();
      createFile(
        'views/Page.tsx',
        `import { cardStyles } from '~/components/Card';`
      );

      expect(await importers()).toEqual([
        { file: 'views/Page.tsx', importName: 'cardStyles' },
      ]);
    });

    test('lists every importer of the barrel', async () => {
      barrel();
      createFile('A.tsx', `import { cardStyles } from './components/Card';`);
      createFile(
        'B.tsx',
        `import { cardStyles as b } from './components/Card';`
      );
      createFile('C.tsx', `import { other } from './components/Card';`);
      createFile(
        'D.tsx',
        `import type { cardStyles } from './components/Card';`
      );

      expect(await importers()).toEqual([
        { file: 'A.tsx', importName: 'cardStyles' },
        { file: 'B.tsx', importName: 'b' },
      ]);
    });

    test('follows every name the barrel re-exports the module under', async () => {
      barrel(
        `export { default as cardStyles, default as legacyStyles } from './Card.module.css';`
      );
      createFile('A.tsx', `import { cardStyles } from './components/Card';`);
      createFile(
        'B.tsx',
        `import { legacyStyles as l } from './components/Card';`
      );

      expect(await importers()).toEqual([
        { file: 'A.tsx', importName: 'cardStyles' },
        { file: 'B.tsx', importName: 'l' },
      ]);
    });

    test('follows an exact tsconfig alias to the barrel file', async () => {
      createFile(
        'tsconfig.json',
        JSON.stringify({
          compilerOptions: {
            baseUrl: '.',
            paths: { '@ui': ['./components/Card/index.ts'] },
          },
        })
      );
      barrel();
      createFile('Page.tsx', `import { cardStyles } from '@ui';`);

      expect(await importers()).toEqual([
        { file: 'Page.tsx', importName: 'cardStyles' },
      ]);
    });

    test('follows the barrel when another file re-exports an unrelated name', async () => {
      barrel(
        `export { default as cardStyles } from './Card.module.css';\nexport const Card = 1;`
      );
      createFile('A.tsx', `import { cardStyles } from './components/Card';`);
      createFile('B.ts', `export { Card } from './components/Card';`);

      expect(await importers()).toEqual([
        { file: 'A.tsx', importName: 'cardStyles' },
      ]);
    });

    test('follows an import of a path with a space in it', async () => {
      createFile('Design System/Card.module.css', '.card {}');
      createFile(
        'Design System/index.ts',
        `export { default as cardStyles } from './Card.module.css';`
      );
      createFile(
        'Design System/A.tsx',
        `import { cardStyles } from './index';`
      );
      createFile(
        'Page.tsx',
        `import { cardStyles as p } from './Design System';`
      );

      const found = await importers('Design System/Card.module.css');
      expect(found).toHaveLength(2);
      expect(found).toEqual(
        expect.arrayContaining([
          { file: 'Design System/A.tsx', importName: 'cardStyles' },
          { file: 'Page.tsx', importName: 'p' },
        ])
      );
    });

    test.each([
      ['main', { main: 'components/Card/index.ts' }],
      ['exports', { exports: { '.': './components/Card/index.ts' } }],
      ['a wildcard export', { exports: { './*': './components/*/index.ts' } }],
      [
        'a compiled main',
        { main: './dist/index.js', types: './dist/index.d.ts' },
      ],
    ])('keeps a barrel of a package with entry points (%s) ignored: other packages may import it', async (_label, fields) => {
      createFile('package.json', JSON.stringify({ name: 'ui', ...fields }));
      barrel();
      createFile('Page.tsx', `import { cardStyles } from './components/Card';`);

      expect(await importers()).toEqual([reExportEntry]);
    });

    test('reads the barrel and each of its importers once more, however many names it re-exports', async () => {
      createFile('components/Card/Card.module.css', '.card {}');
      createFile(
        'components/Card/index.ts',
        `export { default as a, default as b, default as c } from './Card.module.css';`
      );
      createFile('A.tsx', `import { a, b } from './components/Card';`);
      createFile('B.tsx', `import { c } from './components/Card';`);
      readSpy = spyOn(fs, 'readFileSync');

      await buildCssImportIndex(testDir);

      expect(
        ['components/Card/index.ts', 'A.tsx', 'B.tsx'].map((file) => ({
          file,
          reads: countReads(readSpy as Mock<typeof fs.readFileSync>, file),
        }))
      ).toEqual([
        { file: 'components/Card/index.ts', reads: 2 },
        { file: 'A.tsx', reads: 2 },
        { file: 'B.tsx', reads: 2 },
      ]);
    });

    test('finds an importer between template literals with substitutions', async () => {
      barrel();
      createFile(
        'A.tsx',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: template literal inside test input
        "const a = `x ${y}`;\nimport { cardStyles } from './components/Card';\nconst b = `z ${w}`;"
      );

      expect(await importers()).toEqual([
        { file: 'A.tsx', importName: 'cardStyles' },
      ]);
    });

    test('sees an unfollowable import between template literals with substitutions', async () => {
      barrel();
      createFile('A.tsx', `import { cardStyles } from './components/Card';`);
      createFile(
        'B.tsx',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: template literal inside test input
        "const a = `x ${y}`;\nconst card = import('./components/Card');\nconst b = `z ${w}`;"
      );

      expect(await importers()).toEqual([reExportEntry]);
    });

    test.each([
      ['braces', 'routes/{-$lang}'],
      ['a semicolon and an equals sign', 'a;b=c'],
    ])('follows an import of a path with %s in it', async (_label, dir) => {
      createFile(`${dir}/Card.module.css`, '.card {}');
      createFile(
        `${dir}/index.ts`,
        `export { default as cardStyles } from './Card.module.css';`
      );
      createFile('Page.tsx', `import { cardStyles } from './${dir}';`);

      expect(await importers(`${dir}/Card.module.css`)).toEqual([
        { file: 'Page.tsx', importName: 'cardStyles' },
      ]);
    });

    test('reads a file that imports several barrels once more in all', async () => {
      for (const name of ['A', 'B', 'C']) {
        createFile(`components/${name}/${name}.module.css`, '.x {}');
        createFile(
          `components/${name}/index.ts`,
          `export { default as ${name.toLowerCase()} } from './${name}.module.css';`
        );
      }
      createFile(
        'Page.tsx',
        `import { a } from './components/A';\nimport { b } from './components/B';\nimport { c } from './components/C';`
      );
      readSpy = spyOn(fs, 'readFileSync');

      await buildCssImportIndex(testDir);

      expect(
        countReads(readSpy as Mock<typeof fs.readFileSync>, 'Page.tsx')
      ).toBe(2);
    });

    const reExportEntry = {
      file: 'components/Card/index.ts',
      reExport: { exportedName: 'cardStyles', line: 1, column: 10 },
    };

    test.each([
      ['a namespace import', `import * as card from './components/Card';`],
      [
        'a re-export of the name',
        `export { cardStyles } from './components/Card';`,
      ],
      ['a re-export of everything', `export * from './components/Card';`],
      ['a dynamic import', `const card = import('./components/Card');`],
      ['a require', `const card = require('./components/Card');`],
      ['an import-equals', `import card = require('./components/Card');`],
      [
        'a template-literal dynamic import',
        'const card = import(`./components/Card`);',
      ],
      [
        'a dynamic import with a chunk comment',
        `const card = import(/* webpackChunkName: "card" */ './components/Card');`,
      ],
      [
        'a re-export with a comment before the path',
        `export { cardStyles } from /* card */ './components/Card';`,
      ],
    ])('keeps the module ignored when another file has %s', async (_label, source) => {
      barrel();
      createFile('A.tsx', `import { cardStyles } from './components/Card';`);
      createFile('Page.tsx', source);

      expect(await importers()).toEqual([reExportEntry]);
    });

    test('keeps the module ignored when one importer can not be followed', async () => {
      barrel();
      createFile('A.tsx', `import { cardStyles } from './components/Card';`);
      createFile('B.tsx', `import * as card from './components/Card';`);

      expect(await importers()).toEqual([reExportEntry]);
    });

    test('keeps the module ignored when no file imports the name', async () => {
      barrel();
      createFile('Page.tsx', `const x = 1;`);

      expect(await importers()).toEqual([reExportEntry]);
    });

    test('follows an import with a comment before the path', async () => {
      barrel();
      createFile(
        'A.tsx',
        `import { cardStyles } from /* card */ './components/Card';`
      );

      expect(await importers()).toEqual([
        { file: 'A.tsx', importName: 'cardStyles' },
      ]);
    });

    test('keeps the module ignored when an importer does not parse', async () => {
      barrel();
      createFile('B.tsx', `import { cardStyles } from './components/Card';`);
      createFile(
        'A.tsx',
        `import { cardStyles } from './components/Card';\nconst = ;`
      );

      expect(await importers()).toEqual([reExportEntry]);
    });

    test('keeps a re-export of a named CSS export ignored', async () => {
      barrel(`export { card as cardStyles } from './Card.module.css';`);
      createFile('Page.tsx', `import { cardStyles } from './components/Card';`);

      expect(await importers()).toEqual([reExportEntry]);
    });

    test('keeps a namespace re-export ignored', async () => {
      barrel(`export * as cardStyles from './Card.module.css';`);
      createFile('Page.tsx', `import { cardStyles } from './components/Card';`);

      expect(await importers()).toEqual([
        {
          file: 'components/Card/index.ts',
          reExport: { exportedName: 'cardStyles', line: 1, column: 1 },
        },
      ]);
    });
  });

  test('reads each source file once while analyzing several modules', async () => {
    const modules = ['A', 'B', 'C'];
    for (const name of modules) {
      createFile(`${name}.module.css`, `.${name.toLowerCase()} {}`);
      createFile(
        `${name}.tsx`,
        `import styles from './${name}.module.css';
export const ${name} = () => styles.${name.toLowerCase()};`
      );
    }
    const unrelatedFiles = ['util.ts', 'deep/helper.js', 'deep/View.jsx'];
    for (const file of unrelatedFiles) {
      createFile(file, 'export const x = 1;');
    }

    readSpy = spyOn(fs, 'readFileSync');

    const cssImportIndex = await buildCssImportIndex(testDir);
    for (const name of modules) {
      const params = {
        cssFile: `${name}.module.css`,
        srcDir: testDir,
        cssImportIndex,
        cssComposesIndex: new Map(),
      };
      expect(await getUnusedClassesFromCss(params)).toBeNull();
      expect(await getNonExistentClassesFromCss(params)).toBeNull();
    }

    for (const file of unrelatedFiles) {
      expect({ file, reads: countReads(readSpy, file) }).toEqual({
        file,
        reads: 1,
      });
    }
  });
});
