import { describe, expect, test } from 'bun:test';
import { runCheckUnusedCss } from '../runCheckUnusedCss.js';

const run = (folder: string) =>
  runCheckUnusedCss(`src/__tests__/falsePositives/${folder}`);

describe('false positives — module object aliased through a type assertion (#115)', () => {
  test('TypeAssertionAlias: reads through the alias count, the unused class is reported', () => {
    const result = run('TypeAssertionAlias');

    expect(result.stderr).not.toMatch(/CSS module\(s\) ignored/);
    expect(result.stdout).toMatch(/Card\.module\.css:5:1 - \.unused\n/);
    expect(result.stdout).not.toMatch(/ - \.title\n/);
    expect(result.exitCode).toBe(1);
  });

  test('TypeAssertionAliasHandOff: handing the alias on still ignores the module', () => {
    const result = run('TypeAssertionAliasHandOff');

    expect(result.stdout).not.toMatch(/ - \.unused\n/);
    expect(result.stderr).toMatch(/Warning: 1 CSS module\(s\) ignored/);
    expect(result.stdout).toMatch(
      /Card\.tsx:8:46 - `styles` \(whole module\) passed to a function/
    );
    expect(result.exitCode).toBe(0);
  });
});
