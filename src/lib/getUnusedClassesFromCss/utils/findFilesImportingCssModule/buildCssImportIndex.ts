import fs from 'node:fs';
import path from 'node:path';
import { glob } from 'glob';
import {
  extractCssImports,
  type ReExportSite,
} from './utils/extractCssImports.js';
import { resolveImportCandidates } from './utils/resolveImportCandidates.js';

/**
 * A source file that imports a CSS module by name (`import s from '...'`), or
 * re-exports it (`export { default as s } from '...'`) to files the tool
 * does not follow.
 */
export type CssModuleImporter =
  | { file: string; importName: string }
  | { file: string; reExport: ReExportSite };

/** Normalized CSS module path → the source files that import it. */
export type CssImportIndex = Map<string, CssModuleImporter[]>;

/**
 * Read every source file under `srcDir` once and record which CSS modules it
 * imports, so each module's importers are a map lookup instead of a fresh
 * scan of the whole source tree.
 */
export const buildCssImportIndex = async (
  srcDir: string
): Promise<CssImportIndex> => {
  const sourceFiles = await glob('**/*.{ts,tsx,js,jsx}', {
    cwd: srcDir,
    nodir: true,
  });
  const index: CssImportIndex = new Map();

  const projectRoot = process.cwd();
  const isSrcDirProjectRoot =
    path.resolve(srcDir) === path.resolve(projectRoot);

  for (const sourceFile of sourceFiles) {
    const sourcePath = path.join(srcDir, sourceFile);

    try {
      const sourceContent = fs.readFileSync(sourcePath, 'utf-8');
      const sourceDir = path.dirname(sourcePath);
      // A file importing the same module twice is listed once, under the
      // first import that resolves to it. A re-export of it is listed
      // besides, also once, so the module is still ignored when the same
      // file imports it too.
      const indexedKeys = new Set<string>();

      for (const cssImport of extractCssImports(sourceContent, sourcePath)) {
        const isReExport = 'reExport' in cssImport;
        const importer: CssModuleImporter = isReExport
          ? { file: sourceFile, reExport: cssImport.reExport }
          : { file: sourceFile, importName: cssImport.importName };

        const candidates = resolveImportCandidates({
          importPath: cssImport.importPath,
          sourceDir,
          projectRoot,
          srcDir,
          isSrcDirProjectRoot,
        });

        for (const cssPath of candidates) {
          const key = `${isReExport ? 'reExport' : 'static'}:${cssPath}`;
          if (indexedKeys.has(key)) {
            continue;
          }
          indexedKeys.add(key);

          const importers = index.get(cssPath);
          if (importers) {
            importers.push(importer);
          } else {
            index.set(cssPath, [importer]);
          }
        }
      }
    } catch (error) {
      console.warn(
        `Warning: Could not read "${sourcePath}": ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  return index;
};
