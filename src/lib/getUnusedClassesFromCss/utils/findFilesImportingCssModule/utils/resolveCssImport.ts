import fs from 'node:fs';
import path from 'node:path';
import {
  type ResolveOptions,
  resolveImportCandidates,
} from './resolveImportCandidates.js';

const isFile = (filePath: string): boolean => {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
};

type PackageScope = { dir: string; name: string | undefined };

const packageScopes = new Map<string, PackageScope | null>();

// The package a directory belongs to: the nearest package.json above it.
const packageScopeOf = (dir: string): PackageScope | null => {
  const cached = packageScopes.get(dir);
  if (cached !== undefined) {
    return cached;
  }

  let scope: PackageScope | null;
  const manifest = path.join(dir, 'package.json');
  if (isFile(manifest)) {
    let name: string | undefined;
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(manifest, 'utf-8'));
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'name' in parsed &&
        typeof parsed.name === 'string'
      ) {
        name = parsed.name;
      }
    } catch {
      // A package.json that doesn't parse names no package.
    }
    scope = { dir, name };
  } else {
    const parent = path.dirname(dir);
    scope = parent === dir ? null : packageScopeOf(parent);
  }

  packageScopes.set(dir, scope);
  return scope;
};

/** The directory of the package `dir` belongs to, or `''` outside one. */
export const packageDirOf = (dir: string): string =>
  packageScopeOf(dir)?.dir ?? '';

// `<name>/rest` in a file of the package `<name>`: the package's own file
// `rest`, as a workspace or a bundler resolves it.
const resolveSelfReference = (
  importPath: string,
  sourceDir: string
): string | null => {
  const scope = packageScopeOf(sourceDir);
  if (!scope?.name || !importPath.startsWith(`${scope.name}/`)) {
    return null;
  }
  return path.join(scope.dir, importPath.slice(scope.name.length + 1));
};

// `@scope/name` or `name`: the package a bare specifier names, and the rest.
const splitPackageName = (
  importPath: string
): { name: string; rest: string } => {
  const segments = importPath.split('/');
  const count = importPath.startsWith('@') ? 2 : 1;
  return {
    name: segments.slice(0, count).join('/'),
    rest: segments.slice(count).join('/'),
  };
};

// The directory of the package a bare specifier names, in the nearest
// `node_modules` that has it, with symlinks resolved: a workspace package
// links there to its own directory.
const findInstalledPackage = (
  importPath: string,
  sourceDir: string
): { dir: string; rest: string } | null => {
  const { name, rest } = splitPackageName(importPath);
  if (name === '' || name === '@' || path.isAbsolute(importPath)) {
    return null;
  }
  let dir = sourceDir;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(candidate)) {
      return { dir: fs.realpathSync(candidate), rest };
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
};

/**
 * Where a bare specifier points as a package path: the importing package's
 * own file (`<package name>/...`) and the file in the installed package. The
 * paths may not exist; a caller tries its own extensions on them.
 */
export const resolvePackagePaths = (
  importPath: string,
  sourceDir: string
): string[] => {
  if (importPath.startsWith('.') || path.isAbsolute(importPath)) {
    return [];
  }
  const paths: string[] = [];
  const selfReference = resolveSelfReference(importPath, sourceDir);
  if (selfReference) {
    paths.push(path.normalize(selfReference));
  }
  const installed = findInstalledPackage(importPath, sourceDir);
  if (installed) {
    paths.push(path.normalize(path.join(installed.dir, installed.rest)));
  }
  return paths;
};

export type ResolvedCssImport = {
  /** Every normalized path the specifier may point to. */
  paths: string[];
  /**
   * A non-relative specifier none of whose paths exists, and that names no
   * installed package apart from the scanned one: a bundler alias, a path
   * from the root, a package the tool can't find, or an `exports` path of
   * the importing package, so the module it imports is unknown.
   */
  unresolved: boolean;
};

/**
 * The paths a CSS import specifier may point to. On top of
 * `resolveImportCandidates`, a non-relative specifier that names no existing
 * file is looked up as the importing package's own file (`<package
 * name>/...`) and in `node_modules` (#125).
 */
export const resolveCssImport = (
  options: ResolveOptions
): ResolvedCssImport => {
  const { importPath, sourceDir } = options;
  const paths = resolveImportCandidates(options);

  if (
    importPath.startsWith('./') ||
    importPath.startsWith('../') ||
    paths.some(isFile)
  ) {
    return { paths, unresolved: false };
  }

  const packagePaths = resolvePackagePaths(importPath, sourceDir);
  if (packagePaths.some(isFile)) {
    return {
      paths: [...new Set([...paths, ...packagePaths])],
      unresolved: false,
    };
  }

  // An installed package loads none of the modules the tool checks, even
  // when its file sits elsewhere (an `exports` map, `dist/`): it sits in
  // `node_modules`, or is a workspace package beside the scanned directory.
  // The package that holds the scanned directory is not one of them.
  const installed = findInstalledPackage(importPath, sourceDir);
  const contains = (dir: string, inner: string): boolean =>
    `${inner}${path.sep}`.startsWith(`${dir}${path.sep}`);
  const scanned = path.resolve(options.srcDir);
  const isOutsidePackage =
    installed !== null &&
    (installed.dir.split(path.sep).includes('node_modules') ||
      (!contains(installed.dir, scanned) && !contains(scanned, installed.dir)));

  return { paths, unresolved: !isOutsidePackage };
};
