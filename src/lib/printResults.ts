import { COLORS } from '../consts.js';
import type {
  CssAnalysisResult,
  DynamicClassResult,
  ModuleIgnoredResult,
  NonExistentClassResult,
  UnusedClassResultNoClasses,
  UnusedClassResultWithClasses,
} from '../types.js';
import {
  formatLocationLine,
  printPartialClassLines,
  withUnusedPartialClasses,
} from './printUtils.js';

export const printResults = (
  results: CssAnalysisResult[],
  noDynamic = false
): void => {
  const resultsWithUnusedClasses = results.filter(
    (result): result is UnusedClassResultWithClasses =>
      result.status === 'correct' && result.unusedClasses.length > 0
  );

  const resultsWithDynamicUsage = results.filter(
    (result): result is DynamicClassResult =>
      result.status === 'withDynamicImports'
  );

  const notImportedResults = results.filter(
    (result): result is UnusedClassResultNoClasses =>
      result.status === 'notImported'
  );

  const nonExistentClassResults = results.filter(
    (result): result is NonExistentClassResult =>
      result.status === 'nonExistentClasses'
  );

  const partialClassResults = withUnusedPartialClasses(results);

  const ignoredModuleResults = results.filter(
    (result): result is ModuleIgnoredResult =>
      result.status === 'ignoredPassedToFunction'
  );

  if (resultsWithDynamicUsage.length > 0) {
    if (noDynamic) {
      console.error(
        `${COLORS.red}Error: Dynamic class usage detected in ${resultsWithDynamicUsage.length} files.${COLORS.reset}`
      );
      console.error(
        `${COLORS.red}Cannot determine usability when using dynamic class access.${COLORS.reset}\n`
      );

      for (const result of resultsWithDynamicUsage) {
        for (const usage of result.dynamicUsages) {
          console.log(
            formatLocationLine(
              usage.file,
              usage.line,
              usage.column,
              usage.className,
              COLORS.red
            )
          );
        }

        console.log('');
      }
      console.log('');
    } else {
      console.warn(
        `${COLORS.yellow}Warning: Dynamic class usage detected in ${resultsWithDynamicUsage.length} files.${COLORS.reset}`
      );
      console.warn(
        `${COLORS.yellow}Cannot determine usability when using dynamic class access.${COLORS.reset}\n`
      );

      for (const result of resultsWithDynamicUsage) {
        for (const usage of result.dynamicUsages) {
          console.log(
            formatLocationLine(
              usage.file,
              usage.line,
              usage.column,
              usage.className,
              COLORS.yellow
            )
          );
        }

        console.log('');
      }
    }
  }

  if (ignoredModuleResults.length > 0) {
    // Modules handed on whole (to a function, a prop, another variable) or
    // imported by a path the tool can't resolve can't be analyzed; warn (naming the file) instead of reporting false positives.
    // --no-dynamic makes it an error.
    const color = noDynamic ? COLORS.red : COLORS.yellow;
    const label = noDynamic ? 'Error' : 'Warning';
    const emit = noDynamic ? console.error : console.warn;

    emit(
      `${color}${label}: ${ignoredModuleResults.length} CSS module(s) ignored — the whole module object is passed to a function or other code.${COLORS.reset}`
    );
    emit(
      `${color}Cannot determine class usage when the module object is used as a whole.${COLORS.reset}\n`
    );

    for (const result of ignoredModuleResults) {
      const reason =
        'dynamicImport' in result
          ? '`import()` (dynamic import) loads the whole module'
          : 'reExport' in result
            ? `\`${result.reExport}\` (re-export) passes the whole module on`
            : 'unresolvedImport' in result
              ? `\`${result.unresolvedImport}\` can't be resolved and may import this module`
              : `\`${result.importName}\` (whole module) passed to a function or other code`;
      console.log(
        `  ${COLORS.cyan}${result.sourceFile}:${result.line}:${result.column}${COLORS.reset} - ` +
          `${color}${reason}${COLORS.reset}`
      );
      console.log(`  ${COLORS.cyan}module: ${result.file}${COLORS.reset}`);
      console.log('');
    }
  }

  if (nonExistentClassResults.length > 0) {
    const totalNonExistentClasses = nonExistentClassResults.reduce(
      (sum, result) => sum + result.nonExistentClasses.length,
      0
    );

    console.error(
      `${COLORS.red}Found ${totalNonExistentClasses} classes used in source files but non-existent in CSS:${COLORS.reset}\n`
    );

    for (const result of nonExistentClassResults) {
      for (const usage of result.nonExistentClasses) {
        console.log(
          formatLocationLine(
            usage.file,
            usage.line,
            usage.column,
            usage.className,
            COLORS.red
          )
        );
      }

      console.log('');
    }
  }

  if (notImportedResults.length > 0) {
    console.log(
      `${COLORS.red}Found ${notImportedResults.length} not imported CSS modules:${COLORS.reset}\n`
    );

    for (const result of notImportedResults) {
      console.log(`  ${COLORS.cyan}${result.file}${COLORS.reset}`);
      console.log('');
    }
  }

  if (resultsWithUnusedClasses.length > 0) {
    const totalUnusedClasses = resultsWithUnusedClasses.reduce(
      (sum, result) => sum + result.unusedClasses.length,
      0
    );

    console.error(
      `${COLORS.red}Found ${totalUnusedClasses} classes defined in CSS but unused in source files:${COLORS.reset}\n`
    );

    for (const result of resultsWithUnusedClasses) {
      for (const unusedClass of result.unusedClasses) {
        console.log(
          formatLocationLine(
            result.file,
            unusedClass.line,
            unusedClass.column,
            unusedClass.className,
            COLORS.red
          )
        );
      }

      console.log('');
    }

    console.log(
      `${COLORS.cyan}Tip:${COLORS.reset} run ${COLORS.cyan}check-unused-css --remove${COLORS.reset} to delete the safely-removable ones automatically (preview + confirmation before any file is touched).\n`
    );
  }

  if (partialClassResults.length > 0) {
    const totalPartialClasses = partialClassResults.reduce(
      (sum, result) => sum + result.unusedPartialClasses.length,
      0
    );

    console.error(
      `${COLORS.red}Found ${totalPartialClasses} classes that CSS modules get from Sass partials but never use:${COLORS.reset}\n`
    );

    printPartialClassLines(partialClassResults, COLORS.red, (line) =>
      console.log(line)
    );

    console.log(
      `${COLORS.cyan}Tip:${COLORS.reset} each module that loads a partial gets its own copy of the partial's rules. Delete a class that no module reads from the partial, or move it into the module that reads it. ${COLORS.cyan}--remove${COLORS.reset} doesn't delete these.\n`
    );
  }

  if (
    resultsWithUnusedClasses.length === 0 &&
    partialClassResults.length === 0 &&
    notImportedResults.length === 0 &&
    nonExistentClassResults.length === 0
  ) {
    console.log(`${COLORS.green}✓ No unused CSS classes found!${COLORS.reset}`);
  }
};
