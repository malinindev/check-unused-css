import path from 'node:path';
import type {
  NonExistentClassResult,
  NonExistentClassUsage,
} from '../types.js';
import { getContentOfFiles } from '../utils/getContentOfFiles.js';
import { parseIgnoreComments } from '../utils/parseIgnoreComments.js';
import {
  extractCssClasses,
  extractKeyframeNames,
} from './getUnusedClassesFromCss/utils/extractCssClasses/index.js';
import { extractUsedClassesWithLocations } from './getUnusedClassesFromCss/utils/extractUsedClasses.js';
import {
  type CssImportIndex,
  type CssModuleImporter,
  findFilesImportingCssModule,
} from './getUnusedClassesFromCss/utils/findFilesImportingCssModule/index.js';
import { extractDynamicClassUsages } from './getUnusedClassesFromCss/utils/findUnusedClasses/utils/extractDynamicClassUsages.js';
import { findModuleAliasNames } from './getUnusedClassesFromCss/utils/moduleAliases/findModuleAliases.js';
import { detectModulePassedToFunction } from './getUnusedClassesFromCss/utils/passedToFunction/detectModulePassedToFunction.js';
import { collectPartialNames } from './getUnusedClassesFromCss/utils/scssImports/index.js';

type GetNonExistentClassesFromCssParams = {
  cssFile: string;
  srcDir: string;
  cssImportIndex: CssImportIndex;
};

export const getNonExistentClassesFromCss = async ({
  cssFile,
  srcDir,
  cssImportIndex,
}: GetNonExistentClassesFromCssParams): Promise<NonExistentClassResult | null> => {
  const importingFilesData = await findFilesImportingCssModule(
    cssFile,
    srcDir,
    cssImportIndex
  );

  // If no files import this CSS module, we can't have non-existent classes
  if (importingFilesData.length === 0) {
    return null;
  }

  const cssContent = getContentOfFiles({ files: [cssFile], srcDir });

  // Classes are real if they are defined in this file OR pulled into it via
  // `@use`/`@forward`/`@import` (those emit the partial's rules into the
  // module's compiled CSS), so both sets count as existing (issue #90).
  // Local `@keyframes` names are exported too, so `styles.spin` is valid
  // (issue #107). A Set keeps the per-usage lookup below O(1).
  const partialNames = collectPartialNames(path.join(srcDir, cssFile));
  const cssClasses = new Set<string>([
    ...extractCssClasses(cssContent),
    ...extractKeyframeNames(cssContent),
    ...partialNames.classNames,
    ...partialNames.keyframeNames,
  ]);

  // If any importer hands the whole module on (to a function, a prop, a
  // `let` or exported variable, a dynamic `import()` or a re-export), ignore
  // the module entirely (matching the unused path), not just that one file.
  const staticImporters: Extract<CssModuleImporter, { importName: string }>[] =
    [];
  for (const importingFileData of importingFilesData) {
    const sourceContent = getContentOfFiles({
      files: [importingFileData.file],
      srcDir,
    });

    const { isFileIgnored } = parseIgnoreComments(sourceContent);
    if (isFileIgnored) {
      continue;
    }

    if (
      'dynamicImport' in importingFileData ||
      'reExport' in importingFileData ||
      'unresolvedImport' in importingFileData
    ) {
      return null;
    }
    staticImporters.push(importingFileData);

    if (
      detectModulePassedToFunction(
        sourceContent,
        importingFileData.importName,
        importingFileData.file
      )
    ) {
      return null;
    }
  }

  const nonExistentClasses: NonExistentClassUsage[] = [];

  // Process each importing file separately to get precise location info
  for (const importingFileData of staticImporters) {
    const sourceContent = getContentOfFiles({
      files: [importingFileData.file],
      srcDir,
    });

    // Reads through a `const styles = rawStyles as T` alias are reads of the
    // module (#115).
    const moduleNames = [
      importingFileData.importName,
      ...findModuleAliasNames(
        sourceContent,
        importingFileData.importName,
        importingFileData.file
      ),
    ];

    // Skip analysis if dynamic usage is detected
    if (
      extractDynamicClassUsages(
        sourceContent,
        moduleNames,
        importingFileData.file
      ).length > 0
    ) {
      continue;
    }

    const usedClassesWithLocations = extractUsedClassesWithLocations({
      sourceContent,
      importNames: moduleNames,
      filePath: importingFileData.file,
    });

    // Find classes that are used in code but don't exist in CSS
    for (const usedClass of usedClassesWithLocations) {
      if (!cssClasses.has(usedClass.className)) {
        nonExistentClasses.push({
          className: usedClass.className,
          file: importingFileData.file,
          line: usedClass.line,
          column: usedClass.column,
        });
      }
    }
  }

  if (nonExistentClasses.length === 0) {
    return null;
  }

  return {
    file: cssFile,
    nonExistentClasses,
    status: 'nonExistentClasses',
  };
};
