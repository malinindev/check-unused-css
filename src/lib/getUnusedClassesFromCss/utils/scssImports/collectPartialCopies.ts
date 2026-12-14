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
  /**
   * The partial's classes that Sass puts into the module's output as scoped
   * copies; empty when no route to the partial gives the module such copies.
   */
  classes: CssClassInfo[];
  /**
   * The `&-suffix` ancestry of those classes, to rescue the parent of a used
   * child within this partial.
   */
  ancestry: ClassAncestry;
  /** Classes the partial uses through `composes:` or `@extend`. */
  usedClasses: string[];
};

type Loaded = {
  file: string;
  loadedWith: ScssLoadKind;
  loadedFrom: string;
  content: string;
};

/**
 * Every partial a Sass module loads through `@use`, `@forward` or `@import`,
 * directly or through other partials, with the classes the module's compiled
 * CSS gets a scoped copy of (#117).
 *
 * The walk is breadth-first, so a partial is listed once with the directive on
 * its shortest route. It follows the same edges as `collectPartialNames`,
 * which reports a partial that fails to parse, so a partial that fails here is
 * skipped without a second warning.
 *
 * A partial's classes are reported only when some route to it gives the
 * module scoped copies: a route through a file with a file-level ignore
 * comment, a directive under a next-line one, or one inside a bare `:global`
 * block or a `%placeholder` doesn't. Every reachable partial still lists the
 * classes it uses through `composes:` or `@extend`, since Sass builds it anyway.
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

  const modulePath = path.resolve(cssFilePath);
  const contents = new Map<string, string | null>([[modulePath, cssContent]]);
  const readOnce = (file: string): string | null => {
    let content = contents.get(file);
    if (content === undefined) {
      try {
        content = fs.readFileSync(file, 'utf-8');
      } catch {
        content = null;
      }
      contents.set(file, content);
    }
    return content;
  };

  const walk = (onlyScopedCopies: boolean): Loaded[] => {
    const visited = new Set<string>([modulePath]);
    const loaded: Loaded[] = [];
    const enqueueImportsFrom = (content: string, fromFile: string): void => {
      const { isFileIgnored, ignoredLines } = parseIgnoreComments(content);
      if (onlyScopedCopies && isFileIgnored) {
        return;
      }

      for (const scssImport of extractScssImports(content)) {
        if (
          onlyScopedCopies &&
          (ignoredLines.has(scssImport.line) || !scssImport.scoped)
        ) {
          continue;
        }
        const resolved = resolveScssImport(
          scssImport.path,
          path.dirname(fromFile)
        );
        if (!resolved || visited.has(resolved)) {
          continue;
        }
        visited.add(resolved);
        const partialContent = readOnce(resolved);
        if (partialContent === null) {
          continue;
        }
        loaded.push({
          file: resolved,
          loadedWith: scssImport.kind,
          loadedFrom: fromFile,
          content: partialContent,
        });
      }
    };

    enqueueImportsFrom(cssContent, modulePath);
    // Index-based walk (not `queue.shift()`) keeps traversal O(n) on large graphs.
    for (let i = 0; i < loaded.length; i++) {
      const entry = loaded[i];
      if (entry) {
        enqueueImportsFrom(entry.content, entry.file);
      }
    }
    return loaded;
  };

  const scoped = new Map(walk(true).map((entry) => [entry.file, entry]));
  const copies: PartialCopy[] = [];

  for (const reached of walk(false)) {
    const entry = scoped.get(reached.file) ?? reached;
    try {
      const usedClasses = [
        ...extractComposedClassesFromContent(entry.content),
        ...extractExtendedClasses(entry.content),
      ];
      if (!scoped.has(entry.file)) {
        copies.push({
          file: entry.file,
          loadedWith: entry.loadedWith,
          loadedFrom: entry.loadedFrom,
          classes: [],
          ancestry: new Map(),
          usedClasses,
        });
        continue;
      }

      const classes = extractEmittedCssClassesWithLocations(entry.content);
      const classNames = new Set(classes.map((info) => info.className));
      // A child the partial doesn't output (one inside a mixin, say) must not
      // rescue the partial's parent when the module reads a class of that name.
      const ancestry: ClassAncestry = new Map(
        [...extractCssClassAncestry(entry.content)].filter(([child]) =>
          classNames.has(child)
        )
      );
      copies.push({
        file: entry.file,
        loadedWith: entry.loadedWith,
        loadedFrom: entry.loadedFrom,
        classes,
        ancestry,
        usedClasses,
      });
    } catch {
      // `collectPartialNames` already warned about this partial.
    }
  }

  return copies;
};
