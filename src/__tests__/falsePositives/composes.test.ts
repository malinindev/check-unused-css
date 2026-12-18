import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCheckUnusedCss } from '../runCheckUnusedCss.js';

const FIXTURES_DIR = path.dirname(fileURLToPath(import.meta.url));

const run = (folder: string) =>
  runCheckUnusedCss(`src/__tests__/falsePositives/${folder}`);

// A reported finding renders as `  <file>:<line>:<col> - .<class>\n`. To assert
// a class is NOT reported we must anchor to the end of the token, otherwise
// ` - .base` would also match a longer ` - .baseButton` line.
const reportedLine = (cls: string): RegExp =>
  new RegExp(` - \\.${cls.replace(/[-]/g, '\\$&')}(?:\\n|$)`);

describe('false positives — CSS Modules composes (issue #83)', () => {
  test('ComposesLocalDirectUse: a directly-used composed target is not non-existent', () => {
    const result = run('ComposesLocalDirectUse');

    expect(result.exitCode).toBe(1);

    // `.definedClass` is a real local class also referenced by `composes`. A
    // direct `styles.definedClass` read must resolve — never "non-existent".
    expect(result.stderr).not.toMatch(/non-existent/);
    expect(result.stdout).not.toMatch(
      /ComposesLocalDirectUse\.tsx:\d+:\d+ - \.definedClass\b/
    );

    // `.composingClass` is never used in code → the only genuine unused class.
    expect(result.stdout).toMatch(
      /ComposesLocalDirectUse\.module\.css:\d+:\d+ - \.composingClass\b/
    );
  });

  test('ComposesLocalIndirectUse: a composed-only target is used, orphan still reported', () => {
    const result = run('ComposesLocalIndirectUse');

    expect(result.exitCode).toBe(1);

    // `.base` is referenced only via `composes` from the used `.button`. It must
    // count as used (not unused) and must exist (not non-existent).
    expect(result.stderr).not.toMatch(/non-existent/);
    expect(result.stdout).not.toMatch(reportedLine('base'));
    expect(result.stdout).not.toMatch(reportedLine('button'));

    // `.orphan` is genuinely unused.
    expect(result.stdout).toMatch(
      /ComposesLocalIndirectUse\.module\.css:\d+:\d+ - \.orphan\b/
    );
  });

  test('ComposesFromExternal: external/global composes targets do not leak', () => {
    const result = run('ComposesFromExternal');

    // `.card` is used directly; `base`/`highlight` are external and must not be
    // extracted as defined classes, so the run is clean.
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/No unused CSS classes found/);
    expect(result.stderr).not.toMatch(/non-existent/);
  });
});

describe('false positives — composes from another module (#125)', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    while (tmpDirs.length > 0) {
      const dir = tmpDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('ComposesFromModule: a class composed from another module is used', () => {
    const result = run('ComposesFromModule');

    expect(result.stdout).not.toMatch(reportedLine('shared'));
    expect(result.stdout).not.toMatch(reportedLine('used'));
    expect(result.stdout).not.toMatch(reportedLine('btn'));
    expect(result.stdout).toMatch(/base\.module\.css:5:1 - \.trulyUnused\n/);
    expect(result.stderr).not.toMatch(/non-existent/);
    expect(result.exitCode).toBe(1);
  });

  test('ComposesFromModuleOnly: a module only composed from is imported', () => {
    const result = run('ComposesFromModuleOnly');

    expect(result.stdout).not.toMatch(/not imported CSS modules/);
    expect(result.stdout).not.toMatch(reportedLine('shared'));
    expect(result.stdout).toMatch(/base\.module\.css:5:1 - \.orphan\n/);
    expect(result.exitCode).toBe(1);
  });

  test('ComposesFromModuleSubdir: several names, double quotes, a parent directory', () => {
    const result = run('ComposesFromModuleSubdir');

    expect(result.stdout).not.toMatch(reportedLine('heading'));
    expect(result.stdout).not.toMatch(reportedLine('caps'));
    expect(result.stdout).not.toMatch(reportedLine('muted'));
    expect(result.stdout).not.toMatch(/not imported CSS modules/);
    expect(result.stdout).toMatch(
      /typography\.module\.scss:13:1 - \.unusedText\n/
    );
    expect(result.exitCode).toBe(1);
  });

  test('--remove keeps a class composed from another module', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scuc-composes-'));
    tmpDirs.push(tmp);
    fs.cpSync(path.join(FIXTURES_DIR, 'ComposesFromModuleOnly'), tmp, {
      recursive: true,
    });

    const result = runCheckUnusedCss({
      targetPath: '.',
      extraArgs: ['--remove', '--yes'],
      cwd: tmp,
    });

    const after = fs.readFileSync(path.join(tmp, 'base.module.css'), 'utf-8');
    expect(after).toContain('.shared {');
    expect(after).not.toContain('.orphan');
    expect(result.exitCode).toBe(0);
  });
});
