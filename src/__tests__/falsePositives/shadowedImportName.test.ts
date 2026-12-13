import { describe, expect, test } from 'bun:test';
import { runCheckUnusedCss } from '../runCheckUnusedCss.js';

const run = (folder: string) =>
  runCheckUnusedCss(`src/__tests__/falsePositives/${folder}`);

describe('false positives — a local variable named like the module import (#116)', () => {
  test('ShadowedMethodCall: a method call on a shadowing parameter is not a class', () => {
    const result = run('ShadowedMethodCall');

    expect(result.stderr).not.toMatch(/non-existent in CSS/);
    expect(result.stdout).not.toMatch(/ - \.join\b/);
    expect(result.exitCode).toBe(0);
  });

  test('ShadowedSpread: spreading a shadowing parameter does not ignore the module', () => {
    const result = run('ShadowedSpread');

    expect(result.stderr).not.toMatch(/CSS module\(s\) ignored/);
    expect(result.stdout).toMatch(/Card\.module\.css:5:1 - \.unused\n/);
    expect(result.stdout).not.toMatch(/ - \.title\n/);
    expect(result.exitCode).toBe(1);
  });
});
