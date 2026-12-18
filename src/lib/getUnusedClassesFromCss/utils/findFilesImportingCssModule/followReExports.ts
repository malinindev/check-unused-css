import fs from 'node:fs';
import path from 'node:path';
import type { TSESTree } from '@typescript-eslint/typescript-estree';
import type { Node } from 'estree';
import { walk } from 'estree-walker';
import { contentToAst } from '../findUnusedClasses/utils/contentToAst.js';
import type {
  CssImportIndex,
  CssModuleImporter,
} from './buildCssImportIndex.js';
import { nameOf, staticSpecifier } from './utils/extractCssImports.js';
import { packageDirOf, resolvePackagePaths } from './utils/resolveCssImport.js';
import { resolveImportCandidates } from './utils/resolveImportCandidates.js';

export type ResolveContext = {
  srcDir: string;
  projectRoot: string;
  isSrcDirProjectRoot: boolean;
};

// Longer pieces are code between two strings, not a path.
const MAX_SPECIFIER_LENGTH = 300;
const QUOTES = ["'", '"', '`'];

/**
 * The strings in a source file that may be module specifiers: on each line,
 * every piece between two neighbouring quotes of one kind. Pairing quotes
 * across the file would let a stray quote or a template with `${}` shift the
 * pairs and hide a later specifier; taking every neighbouring pair on a line
 * takes both pairings, so a comment or such a template next to an import
 * can't hide it. The syntax tree decides later whether the file really
 * imports the barrel.
 */
export const extractModuleSpecifiers = (content: string): string[] => {
  const strings = new Set<string>();
  for (const line of content.split('\n')) {
    for (const quote of QUOTES) {
      const parts = line.split(quote);
      for (let i = 1; i < parts.length - 1; i++) {
        const part = parts[i];
        if (part && part.length <= MAX_SPECIFIER_LENGTH) {
          strings.add(part);
        }
      }
    }
  }
  return [...strings];
};

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];

// Every file a resolved specifier path may name: itself, with a source
// extension, its directory index, or the `.ts` file behind a `.js` specifier.
const fileCandidates = (resolved: string): string[] => {
  const withoutJs = resolved.replace(/\.(?:js|jsx)$/, '');
  return [
    resolved,
    ...SOURCE_EXTENSIONS.map((ext) => resolved + ext),
    ...SOURCE_EXTENSIONS.map((ext) => path.join(resolved, `index${ext}`)),
    ...(withoutJs === resolved
      ? []
      : SOURCE_EXTENSIONS.map((ext) => withoutJs + ext)),
  ].map((candidate) => path.normalize(candidate));
};

// A bare specifier may also name a file of the importing package by its
// package name, or of a package linked into `node_modules` (#125).
const resolveSpecifier = (
  specifier: string,
  fromFile: string,
  context: ResolveContext
): string[] => [
  ...resolveImportCandidates({
    // `.` and `..` name a directory relative to the file, like `./`.
    importPath: /^\.{1,2}$/.test(specifier) ? `${specifier}/` : specifier,
    sourceDir: path.dirname(fromFile),
    projectRoot: context.projectRoot,
    srcDir: context.srcDir,
    isSrcDirProjectRoot: context.isSrcDirProjectRoot,
  }),
  ...resolvePackagePaths(specifier, path.dirname(fromFile)),
];

const resolvesTo = (
  specifier: string,
  fromFile: string,
  target: string,
  context: ResolveContext
): boolean =>
  resolveSpecifier(specifier, fromFile, context).some((resolved) =>
    fileCandidates(resolved).includes(target)
  );

const specifierOf = (
  node: TSESTree.CallExpressionArgument | TSESTree.Expression | undefined
): string | null =>
  node && node.type !== 'SpreadElement' ? staticSpecifier(node) : null;

const parse = (filePath: string): TSESTree.Program | null => {
  try {
    return contentToAst(fs.readFileSync(filePath, 'utf-8'), filePath);
  } catch {
    return null;
  }
};

/**
 * The names a barrel gives the default export of a module: `x` for
 * `export { default as x } from './m.module.css'`, with the specifier it was
 * re-exported from. Only these names hand the module object on.
 */
type DefaultReExport = { exportedName: string; specifier: string };

const defaultReExportsOf = (ast: TSESTree.Program | null): DefaultReExport[] =>
  (ast?.body ?? []).flatMap((statement) =>
    statement.type === 'ExportNamedDeclaration' &&
    statement.source !== null &&
    statement.exportKind !== 'type'
      ? statement.specifiers
          .filter(
            (specifier) =>
              specifier.exportKind !== 'type' &&
              nameOf(specifier.local) === 'default'
          )
          .map((specifier) => ({
            exportedName: nameOf(specifier.exported),
            specifier: statement.source.value,
          }))
      : []
  );

/**
 * How one source file uses a barrel: the local names it imports each name
 * under, and whether it uses the barrel in a way the tool can't follow.
 */
type BarrelUse = {
  /** Imported name (`default` for a default import) → local names. */
  imports: Map<string, string[]>;
  /** Names it re-exports from the barrel; `export *` passes every name on. */
  passesOn: Set<string> | 'all';
  /**
   * A namespace import, `import()`, `require`, `import x = require()` or a
   * file that does not parse: any name could be read.
   */
  opaque: boolean;
};

const barrelUseOf = (
  filePath: string,
  ast: TSESTree.Program | null,
  barrelPath: string,
  context: ResolveContext
): BarrelUse => {
  const use: BarrelUse = {
    imports: new Map(),
    passesOn: new Set(),
    opaque: false,
  };
  if (!ast) {
    use.opaque = true;
    return use;
  }
  const isBarrel = (specifier: string | null): boolean =>
    specifier !== null && resolvesTo(specifier, filePath, barrelPath, context);
  const addImport = (imported: string, local: string): void => {
    const locals = use.imports.get(imported);
    if (locals) {
      locals.push(local);
    } else {
      use.imports.set(imported, [local]);
    }
  };

  walk(ast as Node, {
    enter(node: Node): void {
      const current = node as unknown as TSESTree.Node;
      switch (current.type) {
        case 'ImportDeclaration':
          if (
            current.importKind === 'type' ||
            !isBarrel(current.source.value)
          ) {
            return;
          }
          for (const specifier of current.specifiers) {
            if (specifier.type === 'ImportNamespaceSpecifier') {
              use.opaque = true;
            } else if (specifier.type === 'ImportDefaultSpecifier') {
              addImport('default', specifier.local.name);
            } else if (specifier.importKind !== 'type') {
              addImport(nameOf(specifier.imported), specifier.local.name);
            }
          }
          return;
        case 'ExportAllDeclaration':
          if (current.exportKind !== 'type' && isBarrel(current.source.value)) {
            use.passesOn = 'all';
          }
          return;
        case 'ExportNamedDeclaration':
          if (
            current.source &&
            current.exportKind !== 'type' &&
            use.passesOn !== 'all' &&
            isBarrel(current.source.value)
          ) {
            for (const specifier of current.specifiers) {
              if (specifier.exportKind !== 'type') {
                use.passesOn.add(nameOf(specifier.local));
              }
            }
          }
          return;
        case 'ImportExpression':
          if (isBarrel(specifierOf(current.source))) {
            use.opaque = true;
          }
          return;
        case 'CallExpression':
          if (
            current.callee.type === 'Identifier' &&
            current.callee.name === 'require' &&
            isBarrel(specifierOf(current.arguments[0]))
          ) {
            use.opaque = true;
          }
          return;
        case 'TSImportEqualsDeclaration':
          if (
            current.moduleReference.type === 'TSExternalModuleReference' &&
            isBarrel(specifierOf(current.moduleReference.expression))
          ) {
            use.opaque = true;
          }
          return;
        default:
          return;
      }
    },
  });
  return use;
};

/**
 * For each barrel, the source files whose specifiers resolve to it, found by
 * resolving every specifier once: a tsconfig alias may name a barrel with no
 * word of its path in it.
 */
const collectReferrers = (
  barrelPaths: ReadonlySet<string>,
  specifiersByFile: ReadonlyMap<string, readonly string[]>,
  context: ResolveContext
): Map<string, string[]> => {
  const referrers = new Map<string, string[]>();
  // A specifier that is not relative resolves the same from every file of a
  // package (its own name points into the package), unless a folder inside
  // the package has its own `node_modules`, which this cache doesn't tell
  // apart.
  const barrelsOfBareSpecifier = new Map<string, string[]>();
  const barrelsOf = (specifier: string, filePath: string): string[] => {
    const isRelative = /^\.{1,2}(?:\/|$)/.test(specifier);
    const cacheKey = `${packageDirOf(path.dirname(filePath))}\0${specifier}`;
    const cached = isRelative
      ? undefined
      : barrelsOfBareSpecifier.get(cacheKey);
    if (cached) {
      return cached;
    }
    const barrels = resolveSpecifier(specifier, filePath, context)
      .flatMap(fileCandidates)
      .filter((candidate) => barrelPaths.has(candidate));
    if (!isRelative) {
      barrelsOfBareSpecifier.set(cacheKey, barrels);
    }
    return barrels;
  };

  for (const [file, specifiers] of specifiersByFile) {
    const filePath = path.normalize(path.resolve(context.srcDir, file));
    const targets = new Set<string>();
    for (const specifier of specifiers) {
      for (const barrel of barrelsOf(specifier, filePath)) {
        if (barrel !== filePath) {
          targets.add(barrel);
        }
      }
    }
    for (const target of targets) {
      const files = referrers.get(target);
      if (files) {
        files.push(file);
      } else {
        referrers.set(target, [file]);
      }
    }
  }
  return referrers;
};

// Fields through which a package.json exposes files to other packages.
const ENTRY_FIELDS = [
  'main',
  'module',
  'types',
  'typings',
  'browser',
  'exports',
];

/**
 * Whether the barrel belongs to a package that other packages can import:
 * its nearest package.json declares an entry point. Which files an entry
 * exposes is not always visible from the sources (a compiled `dist/` path, an
 * `exports` pattern), so any barrel of such a package counts: its importers
 * may sit where the tool can't see them.
 */
const isInPublishedPackage = (barrelPath: string): boolean => {
  let dir = path.dirname(barrelPath);
  while (true) {
    const manifest = path.join(dir, 'package.json');
    if (fs.existsSync(manifest)) {
      try {
        const pkg: Record<string, unknown> = JSON.parse(
          fs.readFileSync(manifest, 'utf-8')
        );
        return ENTRY_FIELDS.some((field) => pkg[field] !== undefined);
      } catch {
        return true;
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return false;
    }
    dir = parent;
  }
};

/**
 * Replace each followable CSS re-export in the index with the files that
 * import the re-exported name from the barrel (#114).
 *
 * `export { default as cardStyles } from './Card.module.css'` in a barrel,
 * and `import { cardStyles as s } from './components/Card'` elsewhere, make
 * that file an ordinary importer of the module under the name `s`, so its
 * reads are analyzed. The re-export stays in the index, and so keeps the
 * module ignored, when no file imports the name, when the barrel belongs to
 * a package with entry points (other packages may import it), or when any
 * file uses the barrel in a way the tool can't follow.
 *
 * `specifiersByFile` maps each source file, relative to `srcDir`, to the
 * strings it mentions, so only files that may import a barrel are read. Each
 * barrel and each file that imports it is read and parsed once.
 */
export const followReExports = (
  index: CssImportIndex,
  specifiersByFile: ReadonlyMap<string, readonly string[]>,
  context: ResolveContext
): void => {
  const absolute = (file: string): string =>
    path.normalize(path.resolve(context.srcDir, file));

  const barrelPaths = new Set<string>();
  for (const importers of index.values()) {
    for (const importer of importers) {
      if ('reExport' in importer) {
        barrelPaths.add(absolute(importer.file));
      }
    }
  }
  const referrers = collectReferrers(barrelPaths, specifiersByFile, context);

  const barrels = new Map<
    string,
    { defaults: DefaultReExport[]; isEntry: boolean }
  >();
  const barrelInfo = (barrel: string) => {
    let info = barrels.get(barrel);
    if (!info) {
      info = {
        defaults: defaultReExportsOf(parse(barrel)),
        isEntry: isInPublishedPackage(barrel),
      };
      barrels.set(barrel, info);
    }
    return info;
  };
  // A file may import several barrels: parse it once for all of them.
  const asts = new Map<string, TSESTree.Program | null>();
  const astOf = (file: string): TSESTree.Program | null => {
    if (!asts.has(file)) {
      asts.set(file, parse(absolute(file)));
    }
    return asts.get(file) ?? null;
  };
  const uses = new Map<string, BarrelUse>();
  const useOf = (file: string, barrel: string): BarrelUse => {
    const key = `${file}\0${barrel}`;
    let use = uses.get(key);
    if (!use) {
      use = barrelUseOf(absolute(file), astOf(file), barrel, context);
      uses.set(key, use);
    }
    return use;
  };

  // The importers that stand in for the re-export, or `null` to keep it.
  const replacementFor = (
    barrel: string,
    exportedName: string,
    cssPath: string
  ): CssModuleImporter[] | null => {
    const { defaults, isEntry } = barrelInfo(barrel);
    const reExportsModule = defaults.some(
      (reExport) =>
        reExport.exportedName === exportedName &&
        resolveSpecifier(reExport.specifier, barrel, context).includes(cssPath)
    );
    if (!reExportsModule || isEntry) {
      return null;
    }

    const importers: CssModuleImporter[] = [];
    for (const file of referrers.get(barrel) ?? []) {
      const use = useOf(file, barrel);
      if (
        use.opaque ||
        use.passesOn === 'all' ||
        use.passesOn.has(exportedName)
      ) {
        return null;
      }
      for (const importName of use.imports.get(exportedName) ?? []) {
        importers.push({ file, importName });
      }
    }
    return importers.length > 0 ? importers : null;
  };

  for (const [cssPath, importers] of index) {
    const followed: CssModuleImporter[] = [];
    for (const importer of importers) {
      const replacement =
        'reExport' in importer
          ? replacementFor(
              absolute(importer.file),
              importer.reExport.exportedName,
              cssPath
            )
          : null;
      followed.push(...(replacement ?? [importer]));
    }
    index.set(cssPath, followed);
  }
};
