import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCssComposesIndex } from './buildCssComposesIndex.js';

describe('buildCssComposesIndex', () => {
  const tmpDirs: string[] = [];

  const makeSrcDir = (files: Record<string, string>): string => {
    const dir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'scuc-composes-index-'))
    );
    tmpDirs.push(dir);
    for (const [file, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), content);
    }
    return dir;
  };

  afterEach(() => {
    while (tmpDirs.length > 0) {
      const dir = tmpDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('maps each composed-from module to the classes taken from it', async () => {
    const srcDir = makeSrcDir({
      'base.module.css': '.a {} .b {} .c {}',
      'one.module.css': ".x { composes: a from './base.module.css'; }",
      'nested/two.module.scss':
        '.y { composes: b c from "../base.module.css"; }',
    });

    const index = await buildCssComposesIndex(srcDir);

    expect(index.get(path.join(srcDir, 'base.module.css'))).toEqual(
      new Set(['a', 'b', 'c'])
    );
  });

  test('counts a class composed from an unresolved path for the modules that end like it', async () => {
    const srcDir = makeSrcDir({
      'Card/base.module.css': '.a {}',
      'Other/base.module.css': '.a {}',
      'one.module.css':
        ".x { composes: a from '@alias/Card/base.module.css'; }",
    });

    const index = await buildCssComposesIndex(srcDir);

    expect(index.get(path.join(srcDir, 'Card/base.module.css'))).toEqual(
      new Set(['a'])
    );
    expect(
      index.get(path.join(srcDir, 'Other/base.module.css'))
    ).toBeUndefined();
  });

  test('skips a module that composes nothing without parsing it', async () => {
    const srcDir = makeSrcDir({
      'broken.module.css': '.a { color: red',
      'indented.module.sass': '.a\n  color: red\n',
    });
    const warn = spyOn(console, 'warn').mockImplementation(() => undefined);

    try {
      expect((await buildCssComposesIndex(srcDir)).size).toBe(0);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
