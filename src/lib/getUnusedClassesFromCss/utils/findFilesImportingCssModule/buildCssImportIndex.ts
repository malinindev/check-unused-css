import fs from 'node:fs';
import path from 'node:path';
import { glob } from 'glob';
import {
  type DynamicImportSite,
  extractCssImports,
  type ReExportSite,
} from './utils/extractCssImports.js';
import { extractModuleSpecifiers, followReExports } from './followReExports.js';
import { resolveImportCandidates } from './utils/resolveImportCandidates.js';

/**
 * A source file that imports a CSS module: by name (`import s from '...'`,
 * or `import { s } from` a barrel that re-exports the module), with a
 * dynamic `import('...')` whose result the tool can't follow, or by
 * re-exporting it (`export { default as s } from '...'`) when the files that
 * import the re-export can't be followed.
 */
export type CssModuleImporter =
  | { file: string; importName: string }
  | { file: string; dynamicImport: DynamicImportSite }
  | { file: string; reExport: ReExportSite };

/** Normalized CSS module path → the source files that import it. */
export type CssImportIndex = Map<string, CssModuleImporter[]>;

/**
 * Read every source file under `srcDir` once and record which CSS modules it
 * imports, so each module's importers are a map lookup instead of a fresh
 * scan of the whole source tree. A re-export is then followed to the files
 * that import it from the barrel, where possible (see `followReExports`).
 */
export const buildCssImportIndex = async (
  srcDir: string
): Promise<CssImportIndex> => {
  const sourceFiles = await glob('**/*.{ts,tsx,js,jsx}', {
    cwd: srcDir,
    nodir: true,
  });
  const index: CssImportIndex = new Map();
  const specifiersByFile = new Map<string, string[]>();
  let hasReExport = false;

  const projectRoot = process.cwd();
  const isSrcDirProjectRoot =
    path.resolve(srcDir) === path.resolve(projectRoot);

  for (const sourceFile of sourceFiles) {
    const sourcePath = path.join(srcDir, sourceFile);

    try {
      const sourceContent = fs.readFileSync(sourcePath, 'utf-8');
      const sourceDir = path.dirname(sourcePath);
      specifiersByFile.set(sourceFile, extractModuleSpecifiers(sourceContent));
      // A file importing the same module twice is listed once, under the
      // first import that resolves to it. A dynamic `import()` or a re-export
      // of it is listed besides, once per kind, so the module is still ignored
      // when the same file imports it statically too.
      const indexedKeys = new Set<string>();

      for (const cssImport of extractCssImports(sourceContent, sourcePath)) {
        hasReExport ||= 'reExport' in cssImport;
        const kind =
          'dynamicImport' in cssImport
            ? 'dynamic'
            : 'reExport' in cssImport
              ? 'reExport'
              : 'static';
        const importer: CssModuleImporter =
          'dynamicImport' in cssImport
            ? { file: sourceFile, dynamicImport: cssImport.dynamicImport }
            : 'reExport' in cssImport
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
          // Each name a module is re-exported under is followed separately.
          const key =
            'reExport' in cssImport
              ? `${kind}:${cssImport.reExport.exportedName}:${cssPath}`
              : `${kind}:${cssPath}`;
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

  if (hasReExport) {
    followReExports(index, specifiersByFile, {
      srcDir,
      projectRoot,
      isSrcDirProjectRoot,
    });
  }

  return index;
};
