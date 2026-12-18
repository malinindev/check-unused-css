import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveCssImport } from './resolveCssImport.js';

describe('resolveCssImport', () => {
  const tmpDirs: string[] = [];

  // A package with `src/Foo.module.css`, its real path, and its `src` dir.
  const makePackage = (name: string): { root: string; srcDir: string } => {
    const root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'scuc-resolve-'))
    );
    tmpDirs.push(root);
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name }));
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src/Foo.module.css'), '.a {}');
    return { root, srcDir: path.join(root, 'src') };
  };

  const resolve = (importPath: string, root: string, srcDir: string) =>
    resolveCssImport({
      importPath,
      sourceDir: srcDir,
      projectRoot: root,
      srcDir,
      isSrcDirProjectRoot: false,
    });

  afterEach(() => {
    while (tmpDirs.length > 0) {
      const dir = tmpDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a relative path is never unresolved, even when missing', () => {
    const { root, srcDir } = makePackage('app');
    expect(resolve('./Missing.module.css', root, srcDir)).toEqual({
      paths: [path.join(srcDir, 'Missing.module.css')],
      unresolved: false,
    });
  });

  test('the package name resolves to the package’s own file', () => {
    const { root, srcDir } = makePackage('@scope/app');
    const result = resolve('@scope/app/src/Foo.module.css', root, srcDir);
    expect(result.unresolved).toBe(false);
    expect(result.paths).toContain(path.join(srcDir, 'Foo.module.css'));
  });

  test('a longer package name with the same prefix does not match', () => {
    const { root, srcDir } = makePackage('@scope/app');
    // Where `@scope/app-extra/...` would land if the prefix matched.
    fs.mkdirSync(path.join(root, 'extra/src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'extra/src/Foo.module.css'), '.a {}');
    expect(
      resolve('@scope/app-extra/src/Foo.module.css', root, srcDir).unresolved
    ).toBe(true);
  });

  test('a symlink in node_modules resolves to its target', () => {
    const { root, srcDir } = makePackage('app');
    fs.mkdirSync(path.join(root, 'node_modules/@ws'), { recursive: true });
    fs.symlinkSync(srcDir, path.join(root, 'node_modules/@ws/ui'), 'dir');
    const result = resolve('@ws/ui/Foo.module.css', root, srcDir);
    expect(result.unresolved).toBe(false);
    expect(result.paths).toContain(path.join(srcDir, 'Foo.module.css'));
  });

  test('a path from the root is unresolved, not an installed package', () => {
    const { root, srcDir } = makePackage('app');
    fs.mkdirSync(path.join(root, 'node_modules'));
    expect(resolve('/src/Foo.module.css', root, srcDir).unresolved).toBe(true);
  });

  test('a package installed inside the scanned directory is still external', () => {
    const { root } = makePackage('app');
    fs.mkdirSync(path.join(root, 'node_modules/lib'), { recursive: true });
    expect(resolve('lib/Foo.module.css', root, root).unresolved).toBe(false);
  });

  test('the package that holds the scanned directory, linked into node_modules, is not external', () => {
    const { root, srcDir } = makePackage('app');
    fs.mkdirSync(path.join(root, 'node_modules'));
    fs.symlinkSync(root, path.join(root, 'node_modules/app'), 'dir');
    expect(resolve('app/Foo.module.css', root, srcDir).unresolved).toBe(true);
  });

  test('a specifier that names no file is unresolved', () => {
    const { root, srcDir } = makePackage('app');
    expect(resolve('@alias/Foo.module.css', root, srcDir).unresolved).toBe(
      true
    );
  });
});
