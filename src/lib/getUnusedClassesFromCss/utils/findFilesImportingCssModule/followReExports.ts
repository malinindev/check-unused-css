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
import { resolveImportCandidates } from './utils/resolveImportCandidates.js';

export type ResolveContext = {
  srcDir: string;
  projectRoot: string;
  isSrcDirProjectRoot: boolean;
};

// `from '...'`, `import('...')` and `require('...')` specifiers: enough to
// find the files that may import a barrel, without parsing every file.
const SPECIFIER_REGEX =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)(['"])([^'"\n]+)\1/g;

/** The module specifiers a source file mentions, from its text. */
export const extractModuleSpecifiers = (content: string): string[] => [
  ...new Set(
    [...content.matchAll(SPECIFIER_REGEX)].flatMap((match) =>
      match[2] ? [match[2]] : []
    )
  ),
];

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

const resolveSpecifier = (
  specifier: string,
  fromFile: string,
  context: ResolveContext
): string[] =>
  resolveImportCandidates({
    // `.` and `..` name a directory relative to the file, like `./`.
    importPath: /^\.{1,2}$/.test(specifier) ? `${specifier}/` : specifier,
    sourceDir: path.dirname(fromFile),
    projectRoot: context.projectRoot,
    srcDir: context.srcDir,
    isSrcDirProjectRoot: context.isSrcDirProjectRoot,
  });

const resolvesTo = (
  specifier: string,
  fromFile: string,
  target: string,
  context: ResolveContext
): boolean =>
  resolveSpecifier(specifier, fromFile, context).some((resolved) =>
    fileCandidates(resolved).includes(target)
  );

const stringValue = (node: TSESTree.Node | null | undefined): string | null =>
  node?.type === 'Literal' && typeof node.value === 'string'
    ? node.value
    : null;

const nameOf = (node: TSESTree.Identifier | TSESTree.StringLiteral): string =>
  node.type === 'Identifier' ? node.name : node.value;

/**
 * Whether the barrel re-exports the CSS module's default export as
 * `exportedName` (`export { default as x } from '...'` or
 * `export { default } from '...'`). Only then does importing that name from
 * the barrel give the module object.
 */
const reExportsDefaultAs = (
  barrelPath: string,
  exportedName: string,
  cssPath: string,
  context: ResolveContext
): boolean => {
  let ast: TSESTree.Program;
  try {
    ast = contentToAst(fs.readFileSync(barrelPath, 'utf-8'), barrelPath);
  } catch {
    return false;
  }
  return ast.body.some(
    (statement) =>
      statement.type === 'ExportNamedDeclaration' &&
      statement.source !== null &&
      statement.exportKind !== 'type' &&
      resolveImportCandidates({
        importPath: statement.source.value,
        sourceDir: path.dirname(barrelPath),
        projectRoot: context.projectRoot,
        srcDir: context.srcDir,
        isSrcDirProjectRoot: context.isSrcDirProjectRoot,
      }).includes(cssPath) &&
      statement.specifiers.some(
        (specifier) =>
          specifier.exportKind !== 'type' &&
          nameOf(specifier.local) === 'default' &&
          nameOf(specifier.exported) === exportedName
      )
  );
};

/**
 * The local names under which a source file imports `exportedName` from the
 * barrel, or `null` when the file uses the barrel in a way the tool can't
 * follow: a namespace import, a re-export, a dynamic import, a `require`, or
 * a file that does not parse.
 */
const importedLocalNames = (
  filePath: string,
  barrelPath: string,
  exportedName: string,
  context: ResolveContext
): string[] | null => {
  let ast: TSESTree.Program;
  try {
    ast = contentToAst(fs.readFileSync(filePath, 'utf-8'), filePath);
  } catch {
    return null;
  }
  const isBarrel = (specifier: string | null): boolean =>
    specifier !== null && resolvesTo(specifier, filePath, barrelPath, context);

  const localNames: string[] = [];
  let followable = true;

  walk(ast as Node, {
    enter(node: Node): void {
      const current = node as unknown as TSESTree.Node;
      switch (current.type) {
        case 'ImportDeclaration': {
          if (
            current.importKind === 'type' ||
            !isBarrel(current.source.value)
          ) {
            return;
          }
          for (const specifier of current.specifiers) {
            if (specifier.type === 'ImportNamespaceSpecifier') {
              followable = false;
            } else if (specifier.type === 'ImportDefaultSpecifier') {
              if (exportedName === 'default') {
                localNames.push(specifier.local.name);
              }
            } else if (
              specifier.importKind !== 'type' &&
              nameOf(specifier.imported) === exportedName
            ) {
              localNames.push(specifier.local.name);
            }
          }
          return;
        }
        case 'ExportAllDeclaration':
          // `export * from` the barrel passes the name on.
          if (current.exportKind !== 'type' && isBarrel(current.source.value)) {
            followable = false;
          }
          return;
        case 'ExportNamedDeclaration':
          // Re-exporting the name itself passes it on; other names don't.
          if (
            current.source &&
            current.exportKind !== 'type' &&
            current.specifiers.some(
              (specifier) =>
                specifier.exportKind !== 'type' &&
                nameOf(specifier.local) === exportedName
            ) &&
            isBarrel(current.source.value)
          ) {
            followable = false;
          }
          return;
        case 'ImportExpression':
          if (isBarrel(stringValue(current.source))) {
            followable = false;
          }
          return;
        case 'CallExpression':
          if (
            current.callee.type === 'Identifier' &&
            current.callee.name === 'require' &&
            isBarrel(stringValue(current.arguments[0]))
          ) {
            followable = false;
          }
          return;
        case 'TSImportEqualsDeclaration':
          if (
            current.moduleReference.type === 'TSExternalModuleReference' &&
            isBarrel(stringValue(current.moduleReference.expression))
          ) {
            followable = false;
          }
          return;
        default:
          return;
      }
    },
  });

  return followable ? localNames : null;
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
  for (const [file, specifiers] of specifiersByFile) {
    const filePath = path.normalize(path.resolve(context.srcDir, file));
    const targets = new Set<string>();
    for (const specifier of specifiers) {
      for (const resolved of resolveSpecifier(specifier, filePath, context)) {
        for (const candidate of fileCandidates(resolved)) {
          if (barrelPaths.has(candidate) && candidate !== filePath) {
            targets.add(candidate);
          }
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

/**
 * Replace each followable CSS re-export in the index with the files that
 * import the re-exported name from the barrel (#114).
 *
 * `export { default as cardStyles } from './Card.module.css'` in a barrel,
 * and `import { cardStyles as s } from './components/Card'` elsewhere, make
 * that file an ordinary importer of the module under the name `s`, so its
 * reads are analyzed. The re-export stays in the index, and so keeps the
 * module ignored, when no file imports the name (the barrel may be a public
 * API) or when any file uses the barrel in a way the tool can't follow.
 *
 * `specifiersByFile` maps each source file, relative to `srcDir`, to the
 * specifiers it mentions, so only files that may import the barrel are read.
 */
export const followReExports = (
  index: CssImportIndex,
  specifiersByFile: ReadonlyMap<string, readonly string[]>,
  context: ResolveContext
): void => {
  const barrelPath = (file: string): string =>
    path.normalize(path.resolve(context.srcDir, file));

  const barrelPaths = new Set<string>();
  for (const importers of index.values()) {
    for (const importer of importers) {
      if ('reExport' in importer) {
        barrelPaths.add(barrelPath(importer.file));
      }
    }
  }
  const referrers = collectReferrers(barrelPaths, specifiersByFile, context);

  for (const [cssPath, importers] of index) {
    const followed: CssModuleImporter[] = [];

    for (const importer of importers) {
      if (!('reExport' in importer)) {
        followed.push(importer);
        continue;
      }
      const { exportedName } = importer.reExport;
      const barrel = barrelPath(importer.file);
      const replacement = reExportsDefaultAs(
        barrel,
        exportedName,
        cssPath,
        context
      )
        ? barrelImporters(
            barrel,
            exportedName,
            referrers.get(barrel) ?? [],
            context
          )
        : null;

      if (replacement && replacement.length > 0) {
        followed.push(...replacement);
      } else {
        followed.push(importer);
      }
    }

    index.set(cssPath, followed);
  }
};

// The importers that stand in for the barrel's re-export, or `null` when one
// of the files that import the barrel can't be followed.
const barrelImporters = (
  barrelPath: string,
  exportedName: string,
  referrerFiles: readonly string[],
  context: ResolveContext
): CssModuleImporter[] | null => {
  const importers: CssModuleImporter[] = [];

  for (const file of referrerFiles) {
    const localNames = importedLocalNames(
      path.normalize(path.resolve(context.srcDir, file)),
      barrelPath,
      exportedName,
      context
    );
    if (localNames === null) {
      return null;
    }
    for (const importName of localNames) {
      importers.push({ file, importName });
    }
  }
  return importers;
};
