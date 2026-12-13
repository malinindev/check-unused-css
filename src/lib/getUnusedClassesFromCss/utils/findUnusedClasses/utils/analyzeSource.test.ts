import { describe, expect, test } from 'bun:test';
import { analyzeSource } from './analyzeSource.js';

describe('analyzeSource', () => {
  test('parses a file once for every pass over it', () => {
    const content = `import s from './x.module.css';\nexport const a = s.foo;`;

    expect(analyzeSource(content, 'Card.tsx')).toBe(
      analyzeSource(content, 'Card.tsx')
    );
  });

  test('parses again when the content or the path differs', () => {
    const content = 'const a = 1;';
    const first = analyzeSource(content, 'a.tsx');

    expect(analyzeSource(`${content} `, 'a.tsx')).not.toBe(first);
    expect(analyzeSource(content, 'b.ts')).not.toBe(first);
  });

  test('keeps the analysis of a file while a few others are analyzed', () => {
    const content = 'export const kept = 1;';
    const kept = analyzeSource(content, 'kept.ts');
    for (let i = 0; i < 4; i++) {
      analyzeSource(`export const other${i} = 1;`, `other${i}.ts`);
    }

    expect(analyzeSource(content, 'kept.ts')).toBe(kept);
  });

  test('throws on unparseable input and does not cache the failure', () => {
    expect(() => analyzeSource('const = ;', 'broken.ts')).toThrow(
      /Failed to parse source content "broken.ts"/
    );
    expect(() => analyzeSource('const = ;', 'broken.ts')).toThrow(
      /Failed to parse source content "broken.ts"/
    );
  });
});
