import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { collectPartialCopies } from './collectPartialCopies.js';

let root: string;

const write = (relPath: string, content: string): string => {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
};

const classNamesOf = (module: string): Record<string, string[]> =>
  Object.fromEntries(
    collectPartialCopies(module).map((copy) => [
      path.relative(root, copy.file),
      copy.classes.map((info) => info.className),
    ])
  );

beforeEach(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'collect-partial-copies-'))
  );
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('collectPartialCopies', () => {
  test('returns each loaded partial with its classes, locations and load kind', () => {
    const partial = write(
      '_helpers.scss',
      '.hide {\n  display: none;\n}\n\n.show {\n  display: block;\n}\n'
    );
    const module = write('M.module.scss', `@use 'helpers';\n.local { a: b; }`);

    expect(collectPartialCopies(module)).toEqual([
      {
        file: partial,
        loadedWith: 'use',
        loadedFrom: module,
        classes: [
          { className: 'hide', line: 1, column: 1 },
          { className: 'show', line: 5, column: 1 },
        ],
        ancestry: new Map(),
        usedClasses: [],
      },
    ]);
  });

  test('names the directive that loaded each partial and the file it is in', () => {
    write('_leaf.scss', '.leaf { a: b; }');
    write('_mid.scss', `@forward 'leaf';\n.mid { a: b; }`);
    write('_old.scss', '.old { a: b; }');
    const module = write('M.module.scss', `@use 'mid';\n@import 'old';`);

    const kinds = Object.fromEntries(
      collectPartialCopies(module).map((copy) => [
        path.basename(copy.file),
        `${copy.loadedWith} in ${path.basename(copy.loadedFrom)}`,
      ])
    );
    expect(kinds).toEqual({
      '_mid.scss': 'use in M.module.scss',
      '_old.scss': 'import in M.module.scss',
      '_leaf.scss': 'forward in _mid.scss',
    });
  });

  test('returns a partial reached by two routes once, by the shorter route', () => {
    write('_base.scss', '.base { a: b; }');
    write('_a.scss', `@forward 'base';`);
    const module = write('M.module.scss', `@use 'a';\n@use 'base';`);

    const copies = collectPartialCopies(module);
    const base = copies.filter((copy) => copy.file.endsWith('_base.scss'));
    expect(base).toHaveLength(1);
    expect(base[0]?.loadedWith).toBe('use');
  });

  test('skips rules that @use does not emit', () => {
    write(
      '_tools.scss',
      [
        '@mixin m { .inMixin { a: b; } }',
        '@function f($x) { @return $x; }',
        '%ph { a: b; .inPlaceholder { a: b; } }',
        '@if $x { .inIf { a: b; } } @else { .inElse { a: b; } }',
        '@each $s in a, b { .inEach { a: b; } }',
        '@for $i from 1 through 2 { .inFor { a: b; } }',
        '@while $i > 0 { .inWhile { a: b; } }',
        '.empty {}',
        '.onlyEmptyChild { .emptyChild {} }',
        '@media (x) { .inMedia { a: b; } }',
        '@include mq { .inInclude { a: b; } }',
        '.withInclude { @include m; }',
        '.withExtend { @extend %ph; }',
        '.parent { .child { a: b; } }',
        '.outer { @at-root .moved { a: b; } }',
        '@at-root .emptyAtRoot {}',
        '.onlyVariable { $v: 1; }',
        '.placeholderChild { %ph2 { a: b; } }',
      ].join('\n')
    );
    const module = write('M.module.scss', `@use 'tools';`);

    expect(classNamesOf(module)).toEqual({
      '_tools.scss': [
        'inMedia',
        'inInclude',
        'withInclude',
        'withExtend',
        'parent',
        'child',
        'moved',
      ],
    });
  });

  test('honors ignore comments inside the partial', () => {
    write(
      '_a.scss',
      '/* check-unused-css-disable-next-line */\n.skipped { a: b; }\n.kept { a: b; }'
    );
    write('_b.scss', '/* check-unused-css-disable */\n.all { a: b; }');
    const module = write('M.module.scss', `@use 'a';\n@use 'b';`);

    expect(classNamesOf(module)).toEqual({
      '_a.scss': ['kept'],
      '_b.scss': [],
    });
  });

  test("returns the partial's ampersand ancestry", () => {
    write('_btn.scss', '.btn { a: b; &-primary { a: b; } }');
    const module = write('M.module.scss', `@use 'btn';`);

    const [copy] = collectPartialCopies(module);
    expect(copy?.ancestry.get('btn-primary')).toBe('btn');
  });

  test('returns nothing for a plain .css module', () => {
    write('_shared.scss', '.box { a: b; }');
    const module = write('M.module.css', `@import 'shared';\n.local {}`);

    expect(collectPartialCopies(module)).toEqual([]);
  });

  test('skips a partial that fails to parse and keeps the others', () => {
    write('_bad.scss', '.broken { a: b; ');
    write('_good.scss', '.ok { a: b; }');
    const module = write('M.module.scss', `@use 'bad';\n@use 'good';`);

    expect(classNamesOf(module)).toEqual({ '_good.scss': ['ok'] });
  });

  test('does not follow a cycle back to the module', () => {
    write('_a.scss', `@import 'M.module';\n.a { a: b; }`);
    const module = write('M.module.scss', `@import 'a';\n.local { a: b; }`);

    expect(classNamesOf(module)).toEqual({ '_a.scss': ['a'] });
  });

  test('a file-level ignore comment in the module skips its partials', () => {
    write('_shared.scss', '.box { a: b; }');
    const module = write(
      'M.module.scss',
      `/* check-unused-css-disable */\n@use 'shared';\n.local { a: b; }`
    );

    expect(collectPartialCopies(module)).toEqual([]);
  });

  test('a next-line ignore comment skips the directive below it', () => {
    write('_a.scss', '.a { a: b; }');
    write('_b.scss', '.b { a: b; }');
    write('_c.scss', '.c { a: b; }');
    write('_mid.scss', `// check-unused-css-disable-next-line\n@forward 'c';`);
    const module = write(
      'M.module.scss',
      `// check-unused-css-disable-next-line\n@use 'a';\n@use 'b';\n@use 'mid';`
    );

    expect(classNamesOf(module)).toEqual({ '_b.scss': ['b'], '_mid.scss': [] });
  });

  test('keeps ancestry only for classes the partial outputs', () => {
    write(
      '_p.scss',
      '.parent { a: b; }\n@mixin m { .parent { &-child { a: b; } } }\n.btn { a: b; &-primary { a: b; } }'
    );
    const module = write('M.module.scss', `@use 'p';`);

    const [copy] = collectPartialCopies(module);
    expect([...(copy?.ancestry ?? [])]).toEqual([['btn-primary', 'btn']]);
  });

  test('returns the classes a partial uses through composes or @extend', () => {
    write(
      '_p.scss',
      '.base { a: b; }\n.btn { composes: base; }\n.link { @extend .reset; }'
    );
    const module = write('M.module.scss', `@use 'p';`);

    expect(collectPartialCopies(module)[0]?.usedClasses).toEqual([
      'base',
      'reset',
    ]);
  });
});
