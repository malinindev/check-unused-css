import fs from 'node:fs';
import path from 'node:path';
import { glob } from 'glob';
import postcssScss from 'postcss-scss';
import { CSS_MODULE_GLOB } from '../../../../consts.js';
import { extractComposesFromModules } from '../extractCssClasses/utils/extractComposedClasses.js';
import { modulesMatchingImportPath } from './utils/modulesMatchingImportPath.js';
import { resolveCssImport } from './utils/resolveCssImport.js';

/** Normalized CSS module path → the class names other modules compose from it. */
export type CssComposesIndex = Map<string, Set<string>>;

const addComposed = (
  index: CssComposesIndex,
  modulePath: string,
  classNames: string[]
): void => {
  const composed = index.get(modulePath);
  if (composed) {
    for (const className of classNames) composed.add(className);
  } else {
    index.set(modulePath, new Set(classNames));
  }
};

/**
 * Read every CSS module under `srcDir` once and record the classes it takes
 * from other modules with `composes: a b from './other.module.css'` (#125).
 * Composing a class uses it, and the module it comes from counts as imported.
 * A path the tool can't resolve may name any module whose path ends like it
 * (see `modulesMatchingImportPath`), so the classes count for each of them.
 */
export const buildCssComposesIndex = async (
  srcDir: string
): Promise<CssComposesIndex> => {
  const cssFiles = await glob(CSS_MODULE_GLOB, {
    cwd: srcDir,
    nodir: true,
  });
  const index: CssComposesIndex = new Map();
  const unresolved: { importPath: string; classNames: string[] }[] = [];

  const projectRoot = process.cwd();
  const isSrcDirProjectRoot =
    path.resolve(srcDir) === path.resolve(projectRoot);

  for (const cssFile of cssFiles) {
    const cssPath = path.join(srcDir, cssFile);

    try {
      const content = fs.readFileSync(cssPath, 'utf-8');
      // Most modules compose nothing: skip parsing them (a module this run
      // excludes or can't parse warns only when it may compose).
      if (!content.includes('composes')) {
        continue;
      }
      const root = postcssScss.parse(content);

      for (const { classNames, importPath } of extractComposesFromModules(
        root
      )) {
        const resolved = resolveCssImport({
          importPath,
          sourceDir: path.dirname(cssPath),
          projectRoot,
          srcDir,
          isSrcDirProjectRoot,
        });

        if (resolved.unresolved) {
          unresolved.push({ importPath, classNames });
        }
        for (const candidate of resolved.paths) {
          addComposed(index, candidate, classNames);
        }
      }
    } catch (error) {
      console.warn(
        `Warning: Could not read composes from "${cssPath}": ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  const modulePaths = cssFiles.map((cssFile) =>
    path.normalize(path.resolve(srcDir, cssFile))
  );
  for (const { importPath, classNames } of unresolved) {
    for (const modulePath of modulesMatchingImportPath(
      importPath,
      modulePaths
    )) {
      addComposed(index, modulePath, classNames);
    }
  }

  return index;
};
