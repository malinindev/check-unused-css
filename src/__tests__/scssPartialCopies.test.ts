import { describe, expect, test } from 'bun:test';
import { runCheckUnusedCss } from './runCheckUnusedCss.js';

/**
 * Issue #117: Sass copies the rules of a `@use`d partial into each module
 * that loads it, scoped like the module's own classes. With
 * `--check-partials`, a copy that the module's importers never read is
 * reported, pointing at the partial's line.
 */

const FLAG = '--check-partials';

const run = (fixture: string, extraArgs: string[] = [FLAG]) =>
  runCheckUnusedCss({
    targetPath: `src/__tests__/${fixture}`,
    extraArgs,
  });

/** A reported partial copy: `<partial>:<line>:<col> - .<class> (in <module>, loaded with @<kind>)`. */
const partialLine = (
  partial: string,
  location: string,
  className: string,
  module: string,
  kind: string
): RegExp =>
  new RegExp(
    `^\\s+${partial}:${location} - \\.${className} \\(in ${module}, loaded with @${kind}\\)$`,
    'm'
  );

const mentions = (className: string): RegExp =>
  new RegExp(`- \\.${className}(?:\\s|$)`, 'm');

describe('--check-partials reports unread copies of partial classes', () => {
  test('reports each module whose importers do not read a partial class (issue example)', () => {
    const result = run('withError/ScssPartialCopies');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(
      /Found 3 classes that CSS modules get from Sass partials but never use/
    );
    expect(result.stdout).toMatch(
      partialLine(
        '_helpers.scss',
        '5:1',
        'showOnMobile',
        'Card.module.scss',
        'use'
      )
    );
    expect(result.stdout).toMatch(
      partialLine(
        '_helpers.scss',
        '1:1',
        'hideOnMobile',
        'Other.module.scss',
        'use'
      )
    );
    expect(result.stdout).toMatch(
      partialLine(
        '_helpers.scss',
        '5:1',
        'showOnMobile',
        'Other.module.scss',
        'use'
      )
    );
    // Card reads its copy of `.hideOnMobile`.
    expect(result.stdout).not.toMatch(/\.hideOnMobile \(in Card\.module\.scss/);
    // `.title` is read by both modules.
    expect(result.stdout).not.toMatch(mentions('title'));
  });

  test('without the flag, partial classes are not reported', () => {
    const result = run('withError/ScssPartialCopies', []);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/No unused CSS classes found/);
  });

  test('a local class named like a partial class is reported when unread', () => {
    const result = run('withError/ScssPartialSameName');

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/^\s+SameName\.module\.scss:3:1 - \.title$/m);
    expect(result.stdout).toMatch(
      partialLine('_shared.scss', '1:1', 'title', 'SameName.module.scss', 'use')
    );
    expect(result.stdout).not.toMatch(mentions('body'));
  });

  test('rules that the load does not output, or that depend on Sass values, are not reported', () => {
    const result = run('withError/ScssPartialNotEmitted');

    expect(result.exitCode).toBe(1);
    for (const className of [
      'inMixin',
      'inPlaceholder',
      'inIf',
      'inEach',
      'empty',
      'ignoredInPartial',
    ]) {
      expect(result.stdout).not.toMatch(mentions(className));
    }
    expect(result.stdout).toMatch(
      partialLine(
        '_tools.scss',
        '48:3',
        'inMedia',
        'NotEmitted.module.scss',
        'use'
      )
    );
    expect(result.stdout).toMatch(
      partialLine(
        '_tools.scss',
        '54:3',
        'inInclude',
        'NotEmitted.module.scss',
        'use'
      )
    );
    expect(result.stdout).toMatch(
      partialLine(
        '_tools.scss',
        '59:1',
        'withInclude',
        'NotEmitted.module.scss',
        'use'
      )
    );
  });

  test('follows @forward and keeps the parent of a read `&-child`', () => {
    const result = run('withError/ScssPartialForward');

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(
      partialLine(
        'styles/_buttons.scss',
        '9:1',
        'legacyLink',
        'Forward.module.scss',
        'forward in styles/_index.scss'
      )
    );
    expect(result.stdout).not.toMatch(mentions('button'));
    expect(result.stdout).not.toMatch(mentions('button-primary'));
  });

  test('a template key covers the partial classes it can match', () => {
    const result = run('withError/ScssPartialCoverage');

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(
      partialLine(
        '_sizes.scss',
        '9:1',
        'unrelated',
        'Coverage.module.scss',
        'use'
      )
    );
    expect(result.stdout).not.toMatch(mentions('size-small'));
    expect(result.stdout).not.toMatch(mentions('size-large'));
  });

  test('a key that can be any class skips the partial classes too', () => {
    const result = run('noError/ScssPartialCoversAll');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toMatch(mentions('unrelated'));
  });

  test('an importer with a file-level ignore comment covers the partial classes too', () => {
    const result = run('noError/ScssPartialIgnoredImporter');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toMatch(mentions('unreadHelper'));
  });

  test("a parent rescued by the module's own nesting does not cover the partial copy", () => {
    const result = run('withError/ScssPartialRescueLeak');

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(
      partialLine('_item.scss', '1:1', 'item', 'RescueLeak.module.scss', 'use')
    );
    expect(result.stdout).not.toMatch(/^\s+RescueLeak\.module\.scss:/m);
  });

  test('a partial class that is @extend-ed or composed is not reported', () => {
    const result = run('noError/ScssPartialExtend');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toMatch(mentions('btnBase'));
    expect(result.stdout).not.toMatch(mentions('base'));
  });

  test('an @extend in a partial behind an ignored directive keeps its target', () => {
    const result = run('noError/ScssPartialIgnoredExtend');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toMatch(mentions('btn'));
  });

  test('the flag does not change the non-existent class check', () => {
    const result = run('withError/ScssUseNonExistent');

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/ScssUseNonExistent\.tsx:\d+:\d+ - \.ghost/);
  });
});
