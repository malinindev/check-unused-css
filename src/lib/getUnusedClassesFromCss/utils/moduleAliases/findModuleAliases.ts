import type { TSESTree } from '@typescript-eslint/typescript-estree';
import type { Node } from 'estree';
import { walk } from 'estree-walker';
import { contentToAst } from '../findUnusedClasses/utils/contentToAst.js';

export type ModuleAliases = {
  /** Alias names, in source order. */
  names: string[];
  /** The `const y = x` declarators that create them. */
  declarators: ReadonlySet<TSESTree.Node>;
};

// `x as T`, `x satisfies T`, `x!` and `<T>x` change only the static type, not
// the value. Parentheses leave no node in the tree.
const unwrapTypeOnly = (node: TSESTree.Expression): TSESTree.Expression => {
  let current = node;
  while (
    current.type === 'TSAsExpression' ||
    current.type === 'TSSatisfiesExpression' ||
    current.type === 'TSNonNullExpression' ||
    current.type === 'TSTypeAssertion'
  ) {
    current = current.expression;
  }
  return current;
};

/**
 * Local names for the module object: `const y = x`, where the initializer is
 * the import `importName` or another alias, maybe behind `as`, `satisfies`,
 * `!` or parentheses (#115). Reads and hand-offs of an alias are reads and
 * hand-offs of the module.
 *
 * Only an unexported `const` with a plain name counts. A `let` or `var` can
 * be reassigned, an exported `const` hands the module to other files, and a
 * destructuring reads it as a whole, so those stay hand-offs.
 *
 * Like the other AST passes here, names are matched without scope resolution.
 */
export const findModuleAliases = (
  ast: TSESTree.Program,
  importName: string
): ModuleAliases => {
  const candidates: TSESTree.VariableDeclarator[] = [];

  walk(ast as Node, {
    enter(node: Node, parent: Node | null): void {
      const current = node as unknown as TSESTree.Node;
      if (
        current.type !== 'VariableDeclaration' ||
        current.kind !== 'const' ||
        (parent as unknown as TSESTree.Node | null)?.type ===
          'ExportNamedDeclaration'
      ) {
        return;
      }
      for (const declarator of current.declarations) {
        if (declarator.id.type === 'Identifier' && declarator.init) {
          candidates.push(declarator);
        }
      }
    },
  });

  // Repeat until nothing changes, so a chain is followed in any order.
  const known = new Set([importName]);
  const declarators = new Set<TSESTree.Node>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const declarator of candidates) {
      if (declarators.has(declarator) || !declarator.init) {
        continue;
      }
      const value = unwrapTypeOnly(declarator.init);
      if (value.type === 'Identifier' && known.has(value.name)) {
        declarators.add(declarator);
        known.add((declarator.id as TSESTree.Identifier).name);
        changed = true;
      }
    }
  }

  return {
    names: candidates
      .filter((declarator) => declarators.has(declarator))
      .map((declarator) => (declarator.id as TSESTree.Identifier).name),
    declarators,
  };
};

/** {@link findModuleAliases} for a source file; throws on unparseable input. */
export const findModuleAliasNames = (
  sourceContent: string,
  importName: string,
  filePath?: string
): string[] =>
  findModuleAliases(contentToAst(sourceContent, filePath), importName).names;
