import { describe, expect, test } from 'bun:test';
import { findModuleAliasNames } from './findModuleAliases.js';

const aliases = (body: string, filePath = 'Card.tsx') =>
  findModuleAliasNames(
    `import s from './x.module.css';\n${body}`,
    's',
    filePath
  );

describe('findModuleAliasNames (#115)', () => {
  test.each([
    ['a plain const', 'const y = s;'],
    ['an as assertion', 'const y = s as { a: string };'],
    ['a satisfies check', 'const y = s satisfies Record<string, string>;'],
    ['a non-null assertion', 'const y = s!;'],
    ['parentheses', 'const y = (s);'],
    [
      'nested wrappers',
      'const y = ((s as unknown) as Record<string, string>)!;',
    ],
  ])('%s is an alias', (_label, body) => {
    expect(aliases(body)).toEqual(['y']);
  });

  test('an angle-bracket assertion in a .ts file is an alias', () => {
    expect(aliases('const y = <Record<string, string>>s;', 'Card.ts')).toEqual([
      'y',
    ]);
  });

  test('follows a chain of aliases in any order', () => {
    expect(aliases('const a = s!;\nconst b = a as T;\nconst c = (b);')).toEqual(
      ['a', 'b', 'c']
    );
  });

  test.each([
    ['a let', 'let y = s as T;'],
    ['a var', 'var y = s;'],
    ['an exported const', 'export const y = s as T;'],
    ['a destructuring', 'const { a } = s;'],
    ['a property read', 'const y = s.title;'],
    ['a call result', 'const y = wrap(s);'],
    ['another value', 'const y = other as T;'],
  ])('%s is not an alias', (_label, body) => {
    expect(aliases(body)).toEqual([]);
  });

  test.each([
    ['a const inside a function', 'function C() { const y = s as T; }'],
    ['a const inside a block', '{ const y = s as T; }'],
  ])('%s is not an alias: only top-level aliases are followed', (_label, body) => {
    expect(aliases(body)).toEqual([]);
  });

  test.each([
    ['another const', 'function C() { const y = 1; }'],
    ['a parameter', 'const f = (y) => y.join();'],
    ['a destructured parameter', 'function C({ y }) {}'],
    ['a destructuring target', 'const { a: [y] } = other;'],
    ['a catch binding', 'try {} catch (y) {}'],
    ['a function name', 'function y() {}'],
    ['a class name', 'class y {}'],
    ['an import', "import y from './other';"],
    ['a rest parameter', 'function f(...y) {}'],
    ['a parameter with a default', 'function f(y = 1) {}'],
    ['a parameter property', 'class A { constructor(private y: X) {} }'],
    ['a function expression name', 'const f = function y() {};'],
    ['a class expression name', 'const K = class y {};'],
    ['an enum', 'enum y { A }'],
    ['a namespace', 'namespace y { export const a = 1; }'],
    ['an import-equals name', "import y = require('./other');"],
    ['an enum member', 'enum E { y = 1, z = y + 1 }'],
    ['a quoted enum member', `enum E { 'y' = 1, z = y + 1 }`],
    [
      'the first name of a dotted namespace',
      'namespace y.z { export const k = 1; }',
    ],
  ])('a name declared again as %s is not an alias', (_label, other) => {
    expect(aliases(`const y = s as T;\n${other}`)).toEqual([]);
  });

  test('follows a chain written in reverse order', () => {
    expect(aliases('const c = b;\nconst b = a as T;\nconst a = s!;')).toEqual([
      'c',
      'b',
      'a',
    ]);
  });

  test('a chain through a reused name stops there', () => {
    expect(
      aliases('const a = s!;\nconst b = a;\nfunction f(b) {}\nconst c = b;')
    ).toEqual(['a']);
  });
});
