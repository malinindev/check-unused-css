import fs from 'node:fs';
import path from 'node:path';
import { parseIgnoreComments } from '../../../../utils/parseIgnoreComments.js';
import {
  type ClassAncestry,
  type CssClassInfo,
  extractComposedClassesFromContent,
  extractCssClassAncestry,
  extractEmittedCssClassesWithLocations,
  extractExtendedClasses,
} from '../extractCssClasses/index.js';
import {
  extractScssImports,
  type ScssLoadKind,
} from './extractScssImportPaths.js';
import { SASS_EXTENSIONS } from './collectPartialClasses.js';
import { resolveScssImport } from './resolveScssImport.js';

export type PartialCopy = {
  /** Absolute path of the partial. */
  file: string;
  /** The directive that loaded the partial on the shortest route to it. */
  loadedWith: ScssLoadKind;
  /** Absolute path of the file with that directive: the module or a partial. */
  loadedFrom: string;
  /** The partial's classes that Sass puts into the module's output. */
  classes: CssClassInfo[];
  /**
   * The `&-suffix` ancestry of those classes, to rescue the parent of a used
   * child within this partial.
   */
  ancestry: ClassAncestry;
  /** Classes the partial uses through `composes:` or `@extend`. */
  usedClasses: string[];
};

/**
 * Every partial a Sass module loads through `@use`, `@forward` or `@import`,
 * directly or through other partials, with the classes the module's compiled
 * CSS gets a scoped copy of (#117).
 *
 * The walk is breadth-first, so a partial reached by several routes is listed
 * once with the directive on its shortest route. It follows the same edges as
 * `collectPartialNames`, which reports a partial that fails to parse, so this
 * walk skips such a partial without a second warning. A file-level ignore
 * comment in the module or a partial, or a next-line one above a directive,
 * stops the walk there.
 */
export const collectPartialCopies = (cssFilePath: string): PartialCopy[] => {
  // A plain `.css` module can't load Sass partials (see `collectPartialNames`).
  if (!SASS_EXTENSIONS.has(path.extname(cssFilePath).toLowerCase())) {
    return [];
  }

  let cssContent: string;
  try {
    cssContent = fs.readFileSync(cssFilePath, 'utf-8');
  } catch {
    return [];
  }

  const visited = new Set<string>([path.resolve(cssFilePath)]);
  const queue: Array<{
    file: string;
    loadedWith: ScssLoadKind;
    loadedFrom: string;
  }> = [];
  const enqueueImportsFrom = (content: string, fromFile: string): void => {
    const { isFileIgnored, ignoredLines } = parseIgnoreComments(content);
    if (isFileIgnored) {
      return;
    }

    for (const scssImport of extractScssImports(content)) {
      if (ignoredLines.has(scssImport.line)) {
        continue;
      }
      const resolved = resolveScssImport(
        scssImport.path,
        path.dirname(fromFile)
      );
      if (resolved && !visited.has(resolved)) {
        visited.add(resolved);
        queue.push({
          file: resolved,
          loadedWith: scssImport.kind,
          loadedFrom: fromFile,
        });
      }
    }
  };

  enqueueImportsFrom(cssContent, path.resolve(cssFilePath));

  const copies: PartialCopy[] = [];

  // Index-based walk (not `queue.shift()`) keeps traversal O(n) on large graphs.
  for (let i = 0; i < queue.length; i++) {
    const entry = queue[i];
    if (!entry) {
      continue;
    }

    let partialContent: string;
    try {
      partialContent = fs.readFileSync(entry.file, 'utf-8');
    } catch {
      continue;
    }

    try {
      const classes = extractEmittedCssClassesWithLocations(partialContent);
      const classNames = new Set(classes.map((info) => info.className));
      // A child the partial doesn't output (one inside a mixin, say) must not
      // rescue the partial's parent when the module reads a class of that name.
      const ancestry: ClassAncestry = new Map(
        [...extractCssClassAncestry(partialContent)].filter(([child]) =>
          classNames.has(child)
        )
      );
      copies.push({
        ...entry,
        classes,
        ancestry,
        usedClasses: [
          ...extractComposedClassesFromContent(partialContent),
          ...extractExtendedClasses(partialContent),
        ],
      });
    } catch {
      // `collectPartialNames` already warned about this partial.
    }

    enqueueImportsFrom(partialContent, entry.file);
  }

  return copies;
};
