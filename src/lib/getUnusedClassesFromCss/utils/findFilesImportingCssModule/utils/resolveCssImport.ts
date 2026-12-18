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

// `node_modules/<importPath>` in the nearest directory that has it, with
// symlinks resolved: a workspace package links there to its own directory.
const resolveFromNodeModules = (
  importPath: string,
  sourceDir: string
): string | null => {
  let dir = sourceDir;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', importPath);
    if (isFile(candidate)) {
      return fs.realpathSync(candidate);
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
};

export type ResolvedCssImport = {
  /** Every normalized path the specifier may point to. */
  paths: string[];
  /**
   * A non-relative specifier none of whose paths exists: a bundler alias or a
   * package the tool can't find, so the module it imports is unknown.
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

  const found = [
    resolveSelfReference(importPath, sourceDir),
    resolveFromNodeModules(importPath, sourceDir),
  ].filter(
    (filePath): filePath is string => filePath !== null && isFile(filePath)
  );

  if (found.length === 0) {
    return { paths, unresolved: true };
  }

  return {
    paths: [...new Set([...paths, ...found.map((p) => path.normalize(p))])],
    unresolved: false,
  };
};
