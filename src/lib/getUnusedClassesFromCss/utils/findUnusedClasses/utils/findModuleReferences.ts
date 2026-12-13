import { ScopeType } from '@typescript-eslint/scope-manager';
import type { TSESTree } from '@typescript-eslint/typescript-estree';
import type { SourceAnalysis } from './analyzeSource.js';

/**
 * The identifiers in an analyzed source that refer to a module-level binding named in
 * `names`: the CSS module import, or, in a fragment that has no such
 * declaration, an undeclared global of that name.
 *
 * A local that shadows the name (a parameter, a block-scoped variable, a
 * catch binding, a destructuring target) is a different binding, so its uses
 * are left out (#116). The passes over a file keep a node only when it is one
 * of these identifiers, instead of matching it by name.
 */
export const findModuleReferences = (
  { scopeManager }: SourceAnalysis,
  names: readonly string[]
): ReadonlySet<TSESTree.Node> => {
  const references = new Set<TSESTree.Node>();

  for (const scope of scopeManager.scopes) {
    for (const { identifier, resolved } of scope.references) {
      if (!names.includes(identifier.name)) {
        continue;
      }
      if (
        resolved === null ||
        resolved.scope.type === ScopeType.module ||
        resolved.scope.type === ScopeType.global
      ) {
        references.add(identifier);
      }
    }
  }

  return references;
};
