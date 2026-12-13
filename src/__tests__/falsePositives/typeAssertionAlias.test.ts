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

  test('AliasNameReused: one alias name for two modules is not read as both', () => {
    const result = run('AliasNameReused');

    expect(result.stderr).not.toMatch(/non-existent in CSS/);
    expect(result.stdout).not.toMatch(/ - \.(?:title|body)\n/);
    expect(result.exitCode).toBe(0);
  });

  test('AliasNonExistent: a missing class read through the alias is reported', () => {
    const result = run('AliasNonExistent');

    expect(result.stderr).toMatch(
      /Found 1 classes used in source files but non-existent/
    );
    expect(result.stdout).toMatch(/Card\.tsx:7:45 - \.missing\n/);
    expect(result.exitCode).toBe(1);
  });

  test('AliasDynamicKey: a dynamic key on the alias skips the non-existent check', () => {
    const result = run('AliasDynamicKey');

    expect(result.stderr).not.toMatch(/non-existent in CSS/);
    expect(result.stdout).not.toMatch(/ - \.missing\n/);
  });

  test('AliasNameAsParameter: an alias whose name a parameter reuses is not followed', () => {
    const result = run('AliasNameAsParameter');

    expect(result.stderr).not.toMatch(/non-existent in CSS/);
    expect(result.stdout).not.toMatch(/ - \.join\b/);
    expect(result.stderr).toMatch(/Warning: 1 CSS module\(s\) ignored/);
    expect(result.exitCode).toBe(0);
  });
});
