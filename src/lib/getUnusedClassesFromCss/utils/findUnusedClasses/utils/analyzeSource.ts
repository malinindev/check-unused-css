import { analyze, type ScopeManager } from '@typescript-eslint/scope-manager';
import type { TSESTree } from '@typescript-eslint/typescript-estree';
import { contentToAst } from './contentToAst.js';

export type SourceAnalysis = {
  ast: TSESTree.Program;
  scopeManager: ScopeManager;
};

// The passes over one importing file run back to back, and a module usually
// has only a few importers. With more than this many, the non-existent-class
// check reaches each file again after it was dropped and parses it again.
const CACHE_SIZE = 8;
const cache = new Map<string, SourceAnalysis>();

/**
 * The syntax tree of a source file and its resolved scopes, which the passes
 * need to tell the module import from a local of the same name (#116).
 *
 * Each pass over an importing file asks for the same tree, so the last few
 * results are kept (least recently used dropped first): passes that run back
 * to back share one parse and analysis instead of making one each. Callers
 * only read the tree.
 *
 * Throws on unparseable input (see `contentToAst`); a failure is not cached.
 */
export const analyzeSource = (
  content: string,
  filePath?: string
): SourceAnalysis => {
  const key = `${filePath ?? ''}\0${content}`;
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }

  const ast = contentToAst(content, filePath);
  const analysis = {
    ast,
    scopeManager: analyze(ast, { sourceType: 'module' }),
  };

  cache.set(key, analysis);
  if (cache.size > CACHE_SIZE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      cache.delete(oldest);
    }
  }
  return analysis;
};
