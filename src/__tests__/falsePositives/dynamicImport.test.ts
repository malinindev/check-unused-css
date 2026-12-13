import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCheckUnusedCss } from '../runCheckUnusedCss.js';

const FIXTURES_DIR = path.dirname(fileURLToPath(import.meta.url));

const run = (folder: string) =>
  runCheckUnusedCss(`src/__tests__/falsePositives/${folder}`);

const reportedLine = (cls: string): RegExp =>
  new RegExp(` - \\.${cls.replace(/[-]/g, '\\$&')}(?:\\n|$)`);

describe('false positives — CSS module loaded with import() (#113)', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    while (tmpDirs.length > 0) {
      const dir = tmpDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('DynamicImport: a class read through import() is not reported; module ignored with a warning', () => {
    const result = run('DynamicImport');

    expect(result.stdout).not.toMatch(reportedLine('promo'));
    expect(result.stderr).not.toMatch(/classes defined in CSS but unused/);
    expect(result.stderr).toMatch(/Warning: 1 CSS module\(s\) ignored/);
    expect(result.stdout).toMatch(
      /Promo\.tsx:8:10 - `import\(\)` \(dynamic import\) loads the whole module/
    );
    expect(result.stdout).toMatch(/module: .*Card\.module\.css/);
    expect(result.exitCode).toBe(0);
  });

  test('DynamicImportOnly: a module loaded only with import() is not reported as not imported', () => {
    const result = run('DynamicImportOnly');

    expect(result.stderr).not.toMatch(/not imported CSS modules/);
    expect(result.stderr).toMatch(/Warning: 1 CSS module\(s\) ignored/);
    expect(result.stdout).toMatch(
      /Lazy\.tsx:4:37 - `import\(\)` \(dynamic import\)/
    );
    expect(result.exitCode).toBe(0);
  });

  test('DynamicImportNonExistent: a missing class is not reported for a module loaded with import()', () => {
    const result = run('DynamicImportNonExistent');

    expect(result.stderr).not.toMatch(/non-existent in CSS/);
    expect(result.stdout).not.toMatch(/ - \.missing\b/);
    expect(result.stderr).toMatch(/Warning: 1 CSS module\(s\) ignored/);
    expect(result.exitCode).toBe(0);
  });

  test('DynamicImport: --no-dynamic turns the ignored module into an error', () => {
    const result = runCheckUnusedCss({
      targetPath: 'src/__tests__/falsePositives/DynamicImport',
      noDynamic: true,
    });

    expect(result.stderr).toMatch(/Error: 1 CSS module\(s\) ignored/);
    expect(result.exitCode).toBe(1);
  });

  test('DynamicImport: --remove leaves the module untouched', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scuc-dynamic-import-'));
    tmpDirs.push(tmp);
    const targetSrc = path.join(tmp, 'src');
    fs.cpSync(path.join(FIXTURES_DIR, 'DynamicImport'), targetSrc, {
      recursive: true,
    });
    const cssPath = path.join(targetSrc, 'Card.module.css');
    const before = fs.readFileSync(cssPath, 'utf-8');

    const result = runCheckUnusedCss({
      cwd: tmp,
      extraArgs: ['--remove', '--yes'],
    });

    expect(result.exitCode).toBe(0);
    expect(fs.readFileSync(cssPath, 'utf-8')).toBe(before);
  });
});
