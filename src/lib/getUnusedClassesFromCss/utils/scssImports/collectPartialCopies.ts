import fs from 'node:fs';
import path from 'node:path';
import {
  type ClassAncestry,
  type CssClassInfo,
  extractCssClassAncestry,
  extractEmittedCssClassesWithLocations,
} from '../extractCssClasses/index.js';
import {
  extractScssImports,
  type ScssLoadKind,
} from './extractScssImportPaths.js';
import { resolveScssImport } from './resolveScssImport.js';

export type PartialCopy = {
  /** Absolute path of the partial. */
  file: string;
  /** The directive that loaded the partial on the shortest route to it. */
  loadedWith: ScssLoadKind;
  /** The partial's classes that Sass puts into the module's output. */
  classes: CssClassInfo[];
  /** The partial's own `&-suffix` ancestry, to rescue a parent of a used child. */
  ancestry: ClassAncestry;
};

const SASS_EXTENSIONS = new Set(['.scss', '.sass']);

/**
 * Every partial a Sass module loads through `@use`, `@forward` or `@import`,
 * directly or through other partials, with the classes the module's compiled
 * CSS gets a scoped copy of (#117).
 *
 * The walk is breadth-first, so a partial reached by several routes is listed
 * once with the directive on its shortest route. It follows the same edges as
 * `collectPartialNames`, which reports a partial that fails to parse, so this
 * walk skips such a partial without a second warning.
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
  const queue: Array<{ file: string; loadedWith: ScssLoadKind }> = [];
  const enqueueImportsFrom = (content: string, fromDir: string): void => {
    for (const scssImport of extractScssImports(content)) {
      const resolved = resolveScssImport(scssImport.path, fromDir);
      if (resolved && !visited.has(resolved)) {
        visited.add(resolved);
        queue.push({ file: resolved, loadedWith: scssImport.kind });
      }
    }
  };

  enqueueImportsFrom(cssContent, path.dirname(cssFilePath));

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
      copies.push({
        file: entry.file,
        loadedWith: entry.loadedWith,
        classes: extractEmittedCssClassesWithLocations(partialContent),
        ancestry: extractCssClassAncestry(partialContent),
      });
    } catch {
      // `collectPartialNames` already warned about this partial.
    }

    enqueueImportsFrom(partialContent, path.dirname(entry.file));
  }

  return copies;
};
