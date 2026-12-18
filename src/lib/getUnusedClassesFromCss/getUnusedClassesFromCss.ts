import path from 'node:path';
import type {
  DynamicClassUsage,
  UnusedClassResult,
  UnusedClassUsage,
  UnusedPartialClassUsage,
} from '../../types.js';
import { getContentOfFiles } from '../../utils/getContentOfFiles.js';
import { parseIgnoreComments } from '../../utils/parseIgnoreComments.js';
import {
  applyCoverage,
  type ClassAccess,
  extractClassAccesses,
} from './utils/coverage/index.js';
import {
  type ClassAncestry,
  extractComposedClassesFromContent,
  extractCssClassAncestry,
  extractCssClassesWithLocations,
  extractExtendedClasses,
} from './utils/extractCssClasses/index.js';
import { extractUsedClasses } from './utils/extractUsedClasses.js';
import {
  type CssComposesIndex,
  type CssImportIndex,
  findFilesImportingCssModule,
} from './utils/findFilesImportingCssModule/index.js';
import { findModuleAliasNames } from './utils/moduleAliases/findModuleAliases.js';
import { detectModulePassedToFunction } from './utils/passedToFunction/detectModulePassedToFunction.js';
import { rescueUsedAncestors } from './utils/rescueUsedAncestors.js';
import {
  collectPartialClasses,
  collectPartialCopies,
} from './utils/scssImports/index.js';

type GetUnusedClassesFromCssParams = {
  cssFile: string;
  srcDir: string;
  cssImportIndex: CssImportIndex;
  cssComposesIndex: CssComposesIndex;
  /** Also report unread copies of classes from Sass partials (#117). */
  checkPartials?: boolean;
};

export const getUnusedClassesFromCss = async ({
  cssFile,
  srcDir,
  cssImportIndex,
  cssComposesIndex,
  checkPartials = false,
}: GetUnusedClassesFromCssParams): Promise<UnusedClassResult | null> => {
  const cssContent = getContentOfFiles({ files: [cssFile], srcDir });
  const cssClassesWithLocations = extractCssClassesWithLocations(cssContent);
  const cssClasses = cssClassesWithLocations.map((info) => info.className);
  const ancestry: ClassAncestry = extractCssClassAncestry(cssContent);

  // Sass gives the module its own scoped copy of the rules of a loaded
  // partial, so with `--check-partials` those classes are candidates too, each
  // reported at the partial's line (#117).
  const cssFilePath = path.join(srcDir, cssFile);
  const partialCopies = checkPartials ? collectPartialCopies(cssFilePath) : [];
  const candidateClasses = [
    ...new Set([
      ...cssClasses,
      ...partialCopies.flatMap((copy) =>
        copy.classes.map((info) => info.className)
      ),
    ]),
  ];

  if (candidateClasses.length === 0) {
    return null;
  }

  // A class used only via `composes:` (never read in code) still counts as
  // used — seed it so it isn't reported as unused. So does a class another
  // module composes with `composes: x from './this.module.css'` (#125).
  const composedClasses = extractComposedClassesFromContent(cssContent);
  const composedByOtherModules =
    cssComposesIndex.get(path.normalize(cssFilePath)) ?? new Set<string>();
  // With `--check-partials`, so is a class that the module or a partial
  // `@extend`s (without `!optional`, the build fails without it), or that a
  // partial composes.
  const sassUsedClasses = checkPartials
    ? [
        ...extractExtendedClasses(cssContent),
        ...partialCopies.flatMap((copy) => copy.usedClasses),
      ]
    : [];

  const importingFilesData = await findFilesImportingCssModule(
    cssFile,
    srcDir,
    cssImportIndex
  );

  if (importingFilesData.length === 0 && composedByOtherModules.size === 0) {
    return {
      file: cssFile,
      status: 'notImported',
    };
  }

  // Without `--check-partials`, classes pulled in via `@use`/`@forward`/
  // `@import` belong to a shared partial this module does not own, so a local
  // class that merely shares a name with one of them must not be reported as
  // unused (issue #90). With it, both copies are checked like any other class.
  const partialClasses = checkPartials
    ? []
    : collectPartialClasses(cssFilePath);

  const usedClasses = new Set<string>([
    ...composedClasses,
    ...composedByOtherModules,
    ...sassUsedClasses,
    ...partialClasses,
  ]);
  const allAccesses: ClassAccess[] = [];

  for (const importingFileData of importingFilesData) {
    const sourceContent = getContentOfFiles({
      files: [importingFileData.file],
      srcDir,
    });

    const { isFileIgnored } = parseIgnoreComments(sourceContent);
    if (isFileIgnored) {
      // If file is ignored, treat all CSS classes as used from this file
      // This way ignored files don't cause false positives for unused classes
      for (const className of candidateClasses) {
        usedClasses.add(className);
      }
      continue;
    }

    // `import()` hands the whole module to code we can't follow (a promise, a
    // state setter), so ignore the module like any other hand-off (#113).
    if ('dynamicImport' in importingFileData) {
      return {
        file: cssFile,
        status: 'ignoredPassedToFunction',
        sourceFile: importingFileData.file,
        dynamicImport: true,
        line: importingFileData.dynamicImport.line,
        column: importingFileData.dynamicImport.column,
      };
    }

    // A re-export left in the index is one whose importers the tool can't
    // follow (see `followReExports`), so ignore the module like any other
    // hand-off (#114).
    if ('reExport' in importingFileData) {
      return {
        file: cssFile,
        status: 'ignoredPassedToFunction',
        sourceFile: importingFileData.file,
        reExport: importingFileData.reExport.exportedName,
        line: importingFileData.reExport.line,
        column: importingFileData.reExport.column,
      };
    }

    // An import the tool can't resolve may load this module, so its reads
    // can't be told apart from those of another module with this file name
    // (#125).
    if ('unresolvedImport' in importingFileData) {
      return {
        file: cssFile,
        status: 'ignoredPassedToFunction',
        sourceFile: importingFileData.file,
        unresolvedImport: importingFileData.unresolvedImport.importPath,
        line: importingFileData.unresolvedImport.line,
        column: importingFileData.unresolvedImport.column,
      };
    }

    // The whole module handed on (to a function, a prop, a `let`) → we
    // can't tell which classes it uses, so ignore the module (one hand-off in
    // any file is enough).
    const passedSite = detectModulePassedToFunction(
      sourceContent,
      importingFileData.importName,
      importingFileData.file
    );
    if (passedSite) {
      return {
        file: cssFile,
        status: 'ignoredPassedToFunction',
        sourceFile: importingFileData.file,
        importName: passedSite.name,
        line: passedSite.line,
        column: passedSite.column,
      };
    }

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

    // Static usages (importName.foo / importName['foo']) are collected via a
    // dedicated pass so the long-standing ignore semantics of that path are
    // preserved. Dynamic access sites (variables, templates, ternaries) are
    // gathered separately for coverage analysis. The Set dedupes overlaps.
    const fileUsedClasses = extractUsedClasses({
      sourceContent,
      importNames: moduleNames,
      filePath: importingFileData.file,
    });
    for (const className of fileUsedClasses) {
      usedClasses.add(className);
    }

    allAccesses.push(
      ...extractClassAccesses(
        sourceContent,
        moduleNames,
        importingFileData.file
      )
    );
  }

  // Aggregate coverage across the whole module after gathering every access
  // site, so a covers-all expression in any file suppresses unused-checking
  // even if another file would have left some class uncovered.
  const { coveredClasses, coversAll, coversAllAccesses } = applyCoverage(
    candidateClasses,
    allAccesses
  );

  if (coversAll) {
    const dynamicUsages: DynamicClassUsage[] = coversAllAccesses.map(
      (access) => ({
        className: access.display,
        file: access.file,
        line: access.line,
        column: access.column,
      })
    );

    return {
      file: cssFile,
      status: 'withDynamicImports',
      dynamicUsages,
    };
  }

  for (const className of coveredClasses) {
    usedClasses.add(className);
  }

  // A used child keeps its ampersand-family parent from looking unused. Runs
  // after every "used" signal (static, literal, dynamic coverage) is merged in.
  // The partial copies start from the classes used before this rescue, so a
  // parent rescued by the module's own nesting doesn't count for them.
  const usedBeforeRescue = new Set(usedClasses);
  rescueUsedAncestors(usedClasses, ancestry);

  const unusedClasses: string[] = [];
  for (const className of cssClasses) {
    if (!usedClasses.has(className)) {
      unusedClasses.push(className);
    }
  }

  // A read of `styles.x` reads every copy of `.x`, so a partial copy is used
  // when the name is. A used `&-child` rescues its parent only within the
  // partial that nests them.
  const unusedPartialClasses: UnusedPartialClassUsage[] = [];
  for (const copy of partialCopies) {
    const usedInCopy = new Set(usedBeforeRescue);
    rescueUsedAncestors(usedInCopy, copy.ancestry);
    for (const info of copy.classes) {
      if (!usedInCopy.has(info.className)) {
        unusedPartialClasses.push({
          ...info,
          partialFile: path.relative(srcDir, copy.file),
          loadedWith: copy.loadedWith,
          ...(copy.loadedFrom === path.resolve(cssFilePath)
            ? {}
            : { loadedFrom: path.relative(srcDir, copy.loadedFrom) }),
        });
      }
    }
  }

  if (unusedClasses.length === 0 && unusedPartialClasses.length === 0) {
    return null;
  }

  const locationMap = new Map(
    cssClassesWithLocations.map((info) => [info.className, info])
  );

  const unusedClassesWithLocations: UnusedClassUsage[] = unusedClasses.map(
    (className) => {
      const locationInfo = locationMap.get(className);
      if (!locationInfo) {
        console.warn(
          `Warning: Location information not found for unused class "${className}" in ${cssFile}. Using default location.`
        );
        return {
          className,
          line: -1,
          column: -1,
        };
      }

      return {
        className,
        line: locationInfo.line,
        column: locationInfo.column,
      };
    }
  );

  return {
    file: cssFile,
    unusedClasses: unusedClassesWithLocations,
    ...(checkPartials ? { unusedPartialClasses } : {}),
    status: 'correct',
  };
};
