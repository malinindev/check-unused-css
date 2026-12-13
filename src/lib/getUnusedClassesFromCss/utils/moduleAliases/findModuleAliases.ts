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

// Add every name a binding pattern declares: `y`, `{ a: y }`, `[y]`, `...y`,
// `y = 1`, and a constructor parameter property.
const addPatternNames = (
  pattern: TSESTree.Node,
  add: (name: string) => void
): void => {
  switch (pattern.type) {
    case 'Identifier':
      add(pattern.name);
      return;
    case 'ObjectPattern':
      for (const property of pattern.properties) {
        addPatternNames(
          property.type === 'RestElement' ? property : property.value,
          add
        );
      }
      return;
    case 'ArrayPattern':
      for (const element of pattern.elements) {
        if (element) {
          addPatternNames(element, add);
        }
      }
      return;
    case 'RestElement':
      addPatternNames(pattern.argument, add);
      return;
    case 'AssignmentPattern':
      addPatternNames(pattern.left, add);
      return;
    case 'TSParameterProperty':
      addPatternNames(pattern.parameter, add);
      return;
    default:
      return;
  }
};

// How many times each value name is declared anywhere in the file: variables,
// parameters, catch bindings, functions, classes, imports, enums and their
// members, namespaces.
const countDeclaredNames = (ast: TSESTree.Program): Map<string, number> => {
  const counts = new Map<string, number>();
  const add = (name: string): void => {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  };

  walk(ast as Node, {
    enter(node: Node): void {
      const current = node as unknown as TSESTree.Node;
      switch (current.type) {
        case 'VariableDeclarator':
          addPatternNames(current.id, add);
          return;
        case 'FunctionDeclaration':
        case 'FunctionExpression':
        case 'ArrowFunctionExpression':
        case 'TSDeclareFunction':
        case 'TSEmptyBodyFunctionExpression':
          if (current.id) {
            add(current.id.name);
          }
          for (const param of current.params) {
            addPatternNames(param, add);
          }
          return;
        case 'CatchClause':
          if (current.param) {
            addPatternNames(current.param, add);
          }
          return;
        case 'ClassDeclaration':
        case 'ClassExpression':
          if (current.id) {
            add(current.id.name);
          }
          return;
        case 'ImportDefaultSpecifier':
        case 'ImportNamespaceSpecifier':
        case 'ImportSpecifier':
          add(current.local.name);
          return;
        case 'TSImportEqualsDeclaration':
        case 'TSEnumDeclaration':
          add(current.id.name);
          return;
        case 'TSEnumMember':
          // A member name, quoted or not, is in scope in the enum's later
          // initializers.
          if (current.id.type === 'Identifier') {
            add(current.id.name);
          } else if (
            current.id.type === 'Literal' &&
            typeof current.id.value === 'string'
          ) {
            add(current.id.value);
          }
          return;
        case 'TSModuleDeclaration': {
          // `namespace y.z {}` declares `y`; `declare module 'x'` declares
          // nothing.
          let id: TSESTree.Node = current.id;
          while (id.type === 'TSQualifiedName') {
            id = id.left;
          }
          if (id.type === 'Identifier') {
            add(id.name);
          }
          return;
        }
        default:
          return;
      }
    },
  });
  return counts;
};

/**
 * Local names for the module object: `const y = x`, where the initializer is
 * the import `importName` or another alias, maybe behind `as`, `satisfies`,
 * `!` or parentheses (#115). Reads and hand-offs of an alias are reads and
 * hand-offs of the module.
 *
 * Only a top-level, unexported `const` with a plain name counts. A `let` or
 * `var` can be reassigned, an exported `const` hands the module to other
 * files, and a destructuring reads it as a whole, so those stay hand-offs.
 *
 * Names are matched without scope resolution, like the other AST passes
 * here. So an alias also has to be the only declaration of its name in the
 * file: a parameter or a local `const` of the same name elsewhere would be
 * read as the module too. Such a declaration stays a hand-off, which ignores
 * the module instead of reporting another value's properties as classes.
 */
export const findModuleAliases = (
  ast: TSESTree.Program,
  importName: string
): ModuleAliases => {
  const declaredNames = countDeclaredNames(ast);
  const candidates: TSESTree.VariableDeclarator[] = [];

  for (const statement of ast.body) {
    if (
      statement.type !== 'VariableDeclaration' ||
      statement.kind !== 'const'
    ) {
      continue;
    }
    for (const declarator of statement.declarations) {
      if (
        declarator.id.type === 'Identifier' &&
        declarator.init &&
        declaredNames.get(declarator.id.name) === 1
      ) {
        candidates.push(declarator);
      }
    }
  }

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
