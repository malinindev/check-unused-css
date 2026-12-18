import fs from 'node:fs';
import path from 'node:path';
import { glob } from 'glob';
import { CSS_MODULE_GLOB } from '../../../../consts.js';
import {
  type DynamicImportSite,
  extractCssImports,
  type ReExportSite,
} from './utils/extractCssImports.js';
import { contentToAst } from '../findUnusedClasses/utils/contentToAst.js';
import { extractModuleSpecifiers, followReExports } from './followReExports.js';
import { modulesMatchingImportPath } from './utils/modulesMatchingImportPath.js';
import { resolveCssImport } from './utils/resolveCssImport.js';

/**
 * Where a CSS import the tool can't resolve sits, 1-based, and its specifier.
 */
export type UnresolvedImportSite = {
  importPath: string;
  line: number;
  column: number;
};

/**
 * A source file that imports a CSS module: by name (`import s from '...'`,
 * or `import { s } from` a barrel that re-exports the module), with a
 * dynamic `import('...')` whose result the tool can't follow, or by
 * re-exporting it (`export { default as s } from '...'`) when the files that
 * import the re-export can't be followed. A file whose import the tool can't
 * resolve may import a module whose path ends like the import path
 * (`unresolvedImport`, see `modulesMatchingImportPath`).
 */
export type CssModuleImporter =
  | { file: string; importName: string }
  | { file: string; dynamicImport: DynamicImportSite }
  | { file: string; reExport: ReExportSite }
  | { file: string; unresolvedImport: UnresolvedImportSite };

type UnresolvedImporter = Extract<
  CssModuleImporter,
  { unresolvedImport: UnresolvedImportSite }
>;

type Site = { line: number; column: number };

// Where each `import … from '<specifier>'` of the file starts, 1-based, from
// the syntax tree; `null` when the file does not parse.
const importDeclarationSites = (
  content: string,
  filePath: string
): Map<string, Site> | null => {
  let ast: ReturnType<typeof contentToAst>;
  try {
    ast = contentToAst(content, filePath);
  } catch {
    return null;
  }
  const sites = new Map<string, Site>();
  for (const statement of ast.body) {
    if (
      statement.type === 'ImportDeclaration' &&
      statement.importKind !== 'type' &&
      !sites.has(statement.source.value)
    ) {
      const { line, column } = statement.loc.start;
      sites.set(statement.source.value, { line, column: column + 1 });
    }
  }
  return sites;
};

// Where the specifier of a static import first appears in the file, 1-based.
const specifierSite = (
  content: string,
  importPath: string
): { line: number; column: number } => {
  const index = Math.max(content.indexOf(importPath), 0);
  const lineStart = content.lastIndexOf('\n', index - 1) + 1;
  return {
    line: content.slice(0, index).split('\n').length,
    column: index - lineStart + 1,
  };
};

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
  const unresolvedImports: UnresolvedImporter[] = [];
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
      // Parsed only for an unresolved static import: the import regex also
      // matches text in comments and strings, which imports nothing.
      let declarationSites: Map<string, Site> | null | undefined;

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

        const { paths: candidates, unresolved } = resolveCssImport({
          importPath: cssImport.importPath,
          sourceDir,
          projectRoot,
          srcDir,
          isSrcDirProjectRoot,
        });

        let site: Site | undefined;
        if (unresolved) {
          if ('dynamicImport' in cssImport) {
            site = cssImport.dynamicImport;
          } else if ('reExport' in cssImport) {
            site = cssImport.reExport;
          } else {
            if (declarationSites === undefined) {
              declarationSites = importDeclarationSites(
                sourceContent,
                sourcePath
              );
            }
            site =
              declarationSites === null
                ? specifierSite(sourceContent, cssImport.importPath)
                : declarationSites.get(cssImport.importPath);
          }
        }
        if (site) {
          unresolvedImports.push({
            file: sourceFile,
            unresolvedImport: {
              importPath: cssImport.importPath,
              line: site.line,
              column: site.column,
            },
          });
        }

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

  if (unresolvedImports.length > 0) {
    await addUnresolvedImports(index, unresolvedImports, srcDir);
  }

  return index;
};

/**
 * An import the tool can't resolve (a bundler alias, a package it can't find)
 * may load a CSS module under `srcDir` whose path ends like the import path
 * (see `modulesMatchingImportPath`), so each such module gets the import as
 * an importer, which ignores it (#125).
 */
const addUnresolvedImports = async (
  index: CssImportIndex,
  unresolvedImports: UnresolvedImporter[],
  srcDir: string
): Promise<void> => {
  const cssFiles = await glob(CSS_MODULE_GLOB, {
    cwd: srcDir,
    nodir: true,
  });
  const modulePaths = cssFiles.map((cssFile) =>
    path.normalize(path.resolve(srcDir, cssFile))
  );

  for (const importer of unresolvedImports) {
    for (const modulePath of modulesMatchingImportPath(
      importer.unresolvedImport.importPath,
      modulePaths
    )) {
      const importers = index.get(modulePath);
      if (importers) {
        importers.push(importer);
      } else {
        index.set(modulePath, [importer]);
      }
    }
  }
};
