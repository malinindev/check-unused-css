import type { TSESTree } from '@typescript-eslint/typescript-estree';
import type { Node } from 'estree';
import { walk } from 'estree-walker';
import { analyzeSource } from '../findUnusedClasses/utils/analyzeSource.js';
import { findModuleReferences } from '../findUnusedClasses/utils/findModuleReferences.js';
import { findModuleAliases } from '../moduleAliases/findModuleAliases.js';

export type PassedToFunctionSite = {
  line: number;
  column: number;
  /** The name handed on: the import, or an alias of it (#115). */
  name: string;
};

// Children under these keys are TypeScript types, never runtime values, so
// `keyof typeof s` or `x as typeof s` does not hand the module anywhere.
const TYPE_KEYS = new Set([
  'typeAnnotation',
  'returnType',
  'typeParameters',
  'typeArguments',
  'superTypeArguments',
  'implements',
]);

// Nodes with no runtime value inside: type declarations, overload signatures,
// index signatures and `typeof` in a type.
const TYPE_ONLY_NODES = new Set([
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
  'TSTypeQuery',
  'TSDeclareFunction',
  'TSEmptyBodyFunctionExpression',
  'TSIndexSignature',
]);

/**
 * Whether an identifier at `parent[key]` does not hand a value on: a property
 * read (`s.foo`, `s[key]`), a declared name (variables, parameters,
 * destructuring targets, enums, namespaces), a non-computed key, a label, an
 * export alias, or `typeof s` / `void s`. `patternProperties` holds the
 * `Property` nodes of object destructuring patterns.
 */
const isNotHandOff = (
  parent: TSESTree.Node,
  key: string,
  patternProperties: WeakSet<TSESTree.Node>
): boolean => {
  // In ESTree an `id`, `label` or `params` child always declares or names
  // something, and so does a non-computed `key`.
  if (key === 'id' || key === 'label' || key === 'params') {
    return true;
  }
  if (key === 'key' && !('computed' in parent && parent.computed)) {
    return true;
  }

  switch (parent.type) {
    case 'MemberExpression':
      // `s.foo` / `s[key]` reads a property; `x.s` is not `s` at all. In
      // `lookup[s]` the object itself is used as a value.
      return key === 'object' || !parent.computed;
    case 'UnaryExpression':
      return parent.operator === 'typeof' || parent.operator === 'void';
    case 'Property':
      // In `{ a: s } = x` the value is a target; in `{ a: s }` it is a value.
      return key === 'value' && patternProperties.has(parent);
    case 'ExportSpecifier':
      return key === 'exported';
    case 'AssignmentPattern':
      return key === 'left';
    // `namespace A.s {}` or `import x = s.a`: a dotted name or a property
    // read, never the object itself.
    case 'TSQualifiedName':
    case 'ArrayPattern':
    case 'RestElement':
    case 'TSParameterProperty':
    case 'CatchClause':
      return true;
    default:
      return false;
  }
};

/**
 * Whether a node and everything under it can be skipped: imports, re-exports
 * from another module, type-only exports and type-only nodes.
 */
const isSkippedSubtree = (node: TSESTree.Node): boolean => {
  switch (node.type) {
    case 'ImportDeclaration':
    case 'ExportAllDeclaration':
    case 'MetaProperty':
      return true;
    case 'ExportNamedDeclaration':
      // `export { s } from './other'` names another module's export.
      return node.source !== null || node.exportKind === 'type';
    case 'ExportSpecifier':
      return node.exportKind === 'type';
    default:
      return TYPE_ONLY_NODES.has(node.type);
  }
};

/**
 * Find where the imported module object (`importName`) is handed on whole,
 * e.g. `responsiveClassNames(s, "--x", v)` or
 * `transitionProps={{ classNames: s }}`. The receiver reads classes we can't
 * see, so the caller uses this to ignore the module instead of reporting false
 * positives.
 *
 * Any value reference to `importName` counts, except a property read (`s.foo`,
 * `s["foo"]`, `s[key]`), which the access passes analyze. That covers call and
 * `new` arguments, object property values and shorthands, JSX props, spreads,
 * array elements, assignments (but not a const alias, below), returns, type
 * assertions and re-exports (issue #108). The import itself, `typeof s`,
 * `void s`, declared names that only shadow it (`function C({ s })`) and
 * type-only uses (`keyof typeof s`, `export type { s }`) do not count.
 *
 * A `const y = s as T` alias is followed instead (#115): the declaration is
 * not a hand-off, and any hand-off of `y` counts as one of `s`.
 *
 * Like the other AST passes here, it follows the import binding, not the
 * name: a local that shadows `s` (a parameter, a block-scoped variable) is a
 * different value, so handing it on does not count (#116).
 *
 * Returns the first such reference, or `null`. Throws on unparseable input.
 */
export const detectModulePassedToFunction = (
  sourceContent: string,
  importName: string,
  filePath?: string
): PassedToFunctionSite | null => {
  const analysis = analyzeSource(sourceContent, filePath);
  const { ast } = analysis;
  const aliases = findModuleAliases(ast, importName);
  const references = findModuleReferences(analysis, [
    importName,
    ...aliases.names,
  ]);

  let site: PassedToFunctionSite | null = null;
  const patternProperties = new WeakSet<TSESTree.Node>();

  walk(ast as Node, {
    enter(
      node: Node,
      parent: Node | null,
      key: PropertyKey | null | undefined
    ): void {
      if (site) {
        this.skip();
        return;
      }

      const current = node as unknown as TSESTree.Node;
      const parentNode = parent as unknown as TSESTree.Node | null;

      if (
        isSkippedSubtree(current) ||
        (typeof key === 'string' && TYPE_KEYS.has(key)) ||
        (key === 'init' && parentNode && aliases.declarators.has(parentNode))
      ) {
        this.skip();
        return;
      }

      if (current.type === 'Property' && parentNode?.type === 'ObjectPattern') {
        patternProperties.add(current);
      }

      if (
        current.type !== 'Identifier' ||
        !references.has(current) ||
        !parentNode ||
        typeof key !== 'string'
      ) {
        return;
      }

      if (isNotHandOff(parentNode, key, patternProperties)) {
        return;
      }

      const loc = current.loc;
      site = {
        line: loc ? loc.start.line : -1,
        // AST columns are 0-based; editors show 1-based.
        column: loc ? loc.start.column + 1 : -1,
        name: current.name,
      };
    },
  });

  return site;
};
