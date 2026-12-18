import { describe, expect, test } from 'bun:test';
import path from 'node:path';
import { modulesMatchingImportPath } from './modulesMatchingImportPath.js';

const native = (modulePath: string): string =>
  modulePath.split('/').join(path.sep);

const richText = native('/app/src/components/RichText/styles.module.css');
const library = native('/app/src/views/Library/styles.module.css');
const viewRichText = native('/app/src/views/RichText/styles.module.css');
const card = native('/app/src/Card.module.css');
const modules = [richText, library, viewRichText, card];

describe('modulesMatchingImportPath', () => {
  test('keeps the modules with the longest matching tail', () => {
    expect(
      modulesMatchingImportPath('@alias/RichText/styles.module.css', modules)
    ).toEqual([richText, viewRichText]);
    expect(
      modulesMatchingImportPath(
        '@alias/components/RichText/styles.module.css',
        modules
      )
    ).toEqual([richText]);
  });

  test('needs more than the file name when the path has a folder after the alias', () => {
    expect(
      modulesMatchingImportPath('@shared/Card/styles.module.css', modules)
    ).toEqual([]);
    expect(modulesMatchingImportPath('@ui/styles.module.css', modules)).toEqual(
      [richText, library, viewRichText]
    );
  });

  test('matches nothing when no module has the file name', () => {
    expect(
      modulesMatchingImportPath('pkg/Missing.module.css', modules)
    ).toEqual([]);
  });
});
