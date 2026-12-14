import { describe, expect, test } from 'bun:test';
import { extractExtendedClasses } from './extractExtendedClasses.js';

describe('extractExtendedClasses', () => {
  test('returns the classes of every @extend target', () => {
    const css = [
      '.primary { @extend .btnBase; }',
      '.link { @extend .reset, .inline; }',
      '.soft { @extend .maybe !optional; }',
      '.card { @extend %placeholder; @extend a.anchor; }',
      '.mod { @extend .--base; }',
      '.flex { @extend .md\\:flex, %ph; }',
    ].join('\n');

    expect(extractExtendedClasses(css)).toEqual([
      'btnBase',
      'reset',
      'inline',
      'anchor',
      '--base',
      'md:flex',
    ]);
  });

  test('returns nothing without @extend', () => {
    expect(extractExtendedClasses('.a { color: red; }')).toEqual([]);
  });
});
