import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCheckUnusedCss } from '../runCheckUnusedCss.js';

const FIXTURES_DIR = path.dirname(fileURLToPath(import.meta.url));

const reportedLine = (cls: string): RegExp =>
  new RegExp(` - \\.${cls.replace(/[-]/g, '\\$&')}(?:\\n|$)`);

const write = (root: string, file: string, content: string): void => {
  const fullPath = path.join(root, file);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
};

describe('CSS modules imported by a non-relative path (#125)', () => {
  const tmpDirs: string[] = [];

  const tmpDir = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scuc-non-relative-'));
    tmpDirs.push(dir);
    return dir;
  };

  const copyFixture = (name: string): string => {
    const dir = tmpDir();
    fs.cpSync(path.join(FIXTURES_DIR, name), dir, { recursive: true });
    return dir;
  };

  afterEach(() => {
    while (tmpDirs.length > 0) {
      const dir = tmpDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('SelfReference: an import by the package name counts', () => {
    const result = runCheckUnusedCss({
      targetPath: 'src',
      noDynamic: true,
      cwd: path.join(FIXTURES_DIR, 'SelfReference'),
    });

    expect(result.stdout).not.toMatch(reportedLine('icon'));
    expect(result.stdout).not.toMatch(reportedLine('root'));
    expect(result.stdout).toMatch(/Foo\/Foo\.module\.css:9:1 - \.unused\n/);
    expect(result.stderr).not.toMatch(/CSS module\(s\) ignored/);
    expect(result.exitCode).toBe(1);
  });

  test('a workspace package linked into node_modules counts', () => {
    const dir = tmpDir();
    write(dir, 'package.json', '{ "name": "app", "private": true }');
    write(dir, 'src/ui/Card.module.css', '.title {}\n\n.unused {}\n');
    write(
      dir,
      'src/App.jsx',
      "import card from '@ws/ui/Card.module.css';\n\nexport const App = () => <h1 className={card.title} />;\n"
    );
    fs.mkdirSync(path.join(dir, 'node_modules/@ws'), { recursive: true });
    fs.symlinkSync(
      path.join(dir, 'src/ui'),
      path.join(dir, 'node_modules/@ws/ui'),
      'dir'
    );

    const result = runCheckUnusedCss({
      targetPath: 'src',
      noDynamic: true,
      cwd: dir,
    });

    expect(result.stdout).not.toMatch(/not imported CSS modules/);
    expect(result.stdout).not.toMatch(reportedLine('title'));
    expect(result.stdout).toMatch(/ui\/Card\.module\.css:3:1 - \.unused\n/);
    expect(result.exitCode).toBe(1);
  });

  test('Unresolved: a module with the imported file name is ignored with a warning', () => {
    const result = runCheckUnusedCss({
      targetPath: 'src',
      cwd: path.join(FIXTURES_DIR, 'Unresolved'),
    });

    expect(result.stderr).toMatch(/Warning: 1 CSS module\(s\) ignored/);
    expect(result.stdout).toMatch(
      /Bar\/Bar\.jsx:1:1 - .*@bundler-alias\/Foo\/Foo\.module\.css/
    );
    expect(result.stdout).toMatch(/module: Foo\/Foo\.module\.css/);
    expect(result.stdout).not.toMatch(reportedLine('icon'));
    expect(result.stdout).not.toMatch(reportedLine('unused'));
    expect(result.stdout).not.toMatch(/module: Baz\/Foo\.module\.css/);
    expect(result.stdout).toMatch(/Baz\/Foo\.module\.css:5:1 - \.stale\n/);
    expect(result.exitCode).toBe(1);
  });

  test('Unresolved: --no-dynamic makes the ignored module an error', () => {
    const result = runCheckUnusedCss({
      targetPath: 'src',
      noDynamic: true,
      cwd: path.join(FIXTURES_DIR, 'Unresolved'),
    });

    expect(result.stderr).toMatch(/Error: 1 CSS module\(s\) ignored/);
    expect(result.exitCode).toBe(1);
  });

  test('Unresolved: --remove leaves the module alone', () => {
    const dir = copyFixture('Unresolved');

    runCheckUnusedCss({
      targetPath: 'src',
      extraArgs: ['--remove', '--yes'],
      cwd: dir,
    });

    const after = fs.readFileSync(
      path.join(dir, 'src/Foo/Foo.module.css'),
      'utf-8'
    );
    expect(after).toContain('.icon {');
    expect(after).toContain('.unused {');
    expect(
      fs.readFileSync(path.join(dir, 'src/Baz/Foo.module.css'), 'utf-8')
    ).not.toContain('.stale');
  });

  test('a CSS module of an installed package does not affect a local one with its name', () => {
    const dir = tmpDir();
    write(dir, 'package.json', '{ "name": "app", "private": true }');
    write(dir, 'node_modules/some-lib/Card.module.css', '.title {}\n');
    write(dir, 'src/Card.module.css', '.title {}\n\n.unused {}\n');
    write(
      dir,
      'src/App.jsx',
      "import lib from 'some-lib/Card.module.css';\nimport card from './Card.module.css';\n\nexport const App = () => <h1 className={[lib.title, card.title].join(' ')} />;\n"
    );

    const result = runCheckUnusedCss({
      targetPath: 'src',
      noDynamic: true,
      cwd: dir,
    });

    expect(result.stderr).not.toMatch(/CSS module\(s\) ignored/);
    expect(result.stdout).toMatch(/Card\.module\.css:3:1 - \.unused\n/);
    expect(result.exitCode).toBe(1);
  });
  test('a barrel imported by the package name is followed', () => {
    const dir = tmpDir();
    write(dir, 'package.json', '{ "name": "@my/app", "private": true }');
    write(dir, 'src/Foo/Foo.module.css', '.a {}\n\n.b {}\n');
    write(
      dir,
      'src/Foo/index.js',
      "export { default as fooStyles } from './Foo.module.css';\n"
    );
    write(
      dir,
      'src/Bar/Bar.jsx',
      "import { fooStyles } from '@my/app/src/Foo';\n\nexport const Bar = () => <i className={fooStyles.b} />;\n"
    );
    write(
      dir,
      'src/Baz/Baz.jsx',
      "import { fooStyles } from '../Foo';\n\nexport const Baz = () => <i className={fooStyles.a} />;\n"
    );

    const result = runCheckUnusedCss({
      targetPath: 'src',
      noDynamic: true,
      cwd: dir,
    });

    expect(result.stdout).not.toMatch(reportedLine('b'));
    expect(result.stdout).not.toMatch(reportedLine('a'));
    expect(result.exitCode).toBe(0);
  });

  test('an installed package whose file sits elsewhere does not affect a local module', () => {
    const dir = tmpDir();
    write(dir, 'package.json', '{ "name": "app", "private": true }');
    write(
      dir,
      'node_modules/some-lib/package.json',
      '{ "name": "some-lib", "exports": { "./*": "./dist/*" } }'
    );
    write(dir, 'node_modules/some-lib/dist/Card.module.css', '.title {}\n');
    write(dir, 'src/Card/Card.module.css', '.title {}\n\n.unused {}\n');
    write(
      dir,
      'src/Card/App.jsx',
      "import lib from 'some-lib/Card.module.css';\nimport card from './Card.module.css';\n\nexport const App = () => <h1 className={[lib.title, card.title].join(' ')} />;\n"
    );

    const result = runCheckUnusedCss({
      targetPath: 'src',
      noDynamic: true,
      cwd: dir,
    });

    expect(result.stderr).not.toMatch(/CSS module\(s\) ignored/);
    expect(result.stdout).toMatch(/Card\.module\.css:3:1 - \.unused\n/);
    expect(result.exitCode).toBe(1);
  });

  test('an unresolved import in a comment is not an import', () => {
    const dir = tmpDir();
    write(dir, 'package.json', '{ "name": "app", "private": true }');
    write(dir, 'src/Foo/Foo.module.css', '.root {}\n\n.unused {}\n');
    write(
      dir,
      'src/Foo/Foo.jsx',
      "// import old from '@alias/Foo/Foo.module.css';\nimport styles from './Foo.module.css';\n\nexport const Foo = () => <i className={styles.root} />;\n"
    );

    const result = runCheckUnusedCss({
      targetPath: 'src',
      noDynamic: true,
      cwd: dir,
    });

    expect(result.stderr).not.toMatch(/CSS module\(s\) ignored/);
    expect(result.stdout).toMatch(/Foo\.module\.css:3:1 - \.unused\n/);
    expect(result.exitCode).toBe(1);
  });
});
