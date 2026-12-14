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

describe('false positives — re-exported CSS module (#114)', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    while (tmpDirs.length > 0) {
      const dir = tmpDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('ReExportOnly: a class read through the barrel counts; no warning', () => {
    const result = run('ReExportOnly');

    expect(result.stderr).not.toMatch(/not imported CSS modules/);
    expect(result.stderr).not.toMatch(/CSS module\(s\) ignored/);
    expect(result.stdout).not.toMatch(reportedLine('title'));
    expect(result.exitCode).toBe(0);
  });

  test('ReExportAndImport: a class read only through the barrel is not reported', () => {
    const result = run('ReExportAndImport');

    expect(result.stdout).not.toMatch(reportedLine('icon'));
    expect(result.stderr).not.toMatch(/classes defined in CSS but unused/);
    expect(result.stderr).not.toMatch(/CSS module\(s\) ignored/);
    expect(result.exitCode).toBe(0);
  });

  test('ReExportBarrelUnused: a class read nowhere is still reported', () => {
    const result = run('ReExportBarrelUnused');

    expect(result.stdout).toMatch(/Card\.module\.css:9:1 - \.unused\n/);
    expect(result.stdout).not.toMatch(reportedLine('icon'));
    expect(result.stdout).not.toMatch(reportedLine('title'));
    expect(result.exitCode).toBe(1);
  });

  test('ReExportBarrelNonExistent: a missing class read through the barrel is reported', () => {
    const result = run('ReExportBarrelNonExistent');

    expect(result.stdout).toMatch(/Page\.tsx:\d+:\d+ - \.missing\n/);
    expect(result.exitCode).toBe(1);
  });

  test('ReExportBarrelAlias: a barrel imported by alias and directory passes --no-dynamic', () => {
    const result = runCheckUnusedCss({
      targetPath: 'src/__tests__/falsePositives/ReExportBarrelAlias',
      noDynamic: true,
    });

    expect(result.stderr).not.toMatch(/CSS module\(s\) ignored/);
    expect(result.stdout).not.toMatch(reportedLine('link'));
    expect(result.exitCode).toBe(0);
  });

  test('ReExportUnfollowed: a namespace import of the barrel keeps the module ignored', () => {
    const result = run('ReExportUnfollowed');

    expect(result.stderr).toMatch(/Warning: 1 CSS module\(s\) ignored/);
    expect(result.stdout).toMatch(
      /index\.ts:1:10 - `cardStyles` \(re-export\) passes the whole module on/
    );
    expect(result.exitCode).toBe(0);
  });

  test('ReExportNonExistent: a missing class is not reported for a re-exported module', () => {
    const result = run('ReExportNonExistent');

    expect(result.stderr).not.toMatch(/non-existent in CSS/);
    expect(result.stdout).not.toMatch(/ - \.missing\b/);
    expect(result.stderr).toMatch(/Warning: 1 CSS module\(s\) ignored/);
    expect(result.exitCode).toBe(0);
  });

  test('ReExportUnfollowed: --no-dynamic turns the ignored module into an error', () => {
    const result = runCheckUnusedCss({
      targetPath: 'src/__tests__/falsePositives/ReExportUnfollowed',
      noDynamic: true,
    });

    expect(result.stderr).toMatch(/Error: 1 CSS module\(s\) ignored/);
    expect(result.exitCode).toBe(1);
  });

  test('ReExportAndImport: --remove leaves the module untouched', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scuc-re-export-'));
    tmpDirs.push(tmp);
    const targetSrc = path.join(tmp, 'src');
    fs.cpSync(path.join(FIXTURES_DIR, 'ReExportAndImport'), targetSrc, {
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
