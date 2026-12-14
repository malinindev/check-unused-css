import { describe, expect, test } from 'bun:test';
import { extractExtendedClasses } from './extractExtendedClasses.js';

describe('extractExtendedClasses', () => {
  test('returns the classes of every @extend target', () => {
    const css = [
      '.primary { @extend .btnBase; }',
      '.link { @extend .reset, .inline !optional; }',
      '.card { @extend %placeholder; @extend a.anchor; }',
    ].join('\n');

    expect(extractExtendedClasses(css)).toEqual([
      'btnBase',
      'reset',
      'inline',
      'anchor',
    ]);
  });

  test('returns nothing without @extend', () => {
    expect(extractExtendedClasses('.a { color: red; }')).toEqual([]);
  });
});
