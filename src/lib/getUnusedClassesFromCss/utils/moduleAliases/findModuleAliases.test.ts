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
    ['a const inside a function', 'function C() { const y = s as T; }'],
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
});
