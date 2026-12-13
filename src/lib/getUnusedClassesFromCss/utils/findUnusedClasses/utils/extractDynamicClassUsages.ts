import type { TSESTree } from '@typescript-eslint/typescript-estree';
import type { Node } from 'estree';
import { walk } from 'estree-walker';
import type { DynamicClassUsage } from '../../../../../types.js';
import { analyzeSource } from './analyzeSource.js';
import { findModuleReferences } from './findModuleReferences.js';

// A key that names one class as written: `s['foo']`, `s[0]`, s[`foo`]. Other
// literals (`s[null]`, `s[true]`) count as dynamic, as the text check did.
const isStaticKey = (key: TSESTree.Node): boolean =>
  (key.type === 'Literal' &&
    (typeof key.value === 'string' || typeof key.value === 'number')) ||
  (key.type === 'TemplateLiteral' && key.expressions.length === 0);

/**
 * Every `importName[expr]` whose key is computed at runtime (a variable, a
 * call, a template with substitutions, an operator), reported as
 * `importName[expr]` at the import identifier, 1-based.
 *
 * Only reads of the import binding count, not a local that shadows its name
 * (#116), and text in comments or strings is never a read. Throws on
 * unparseable input, like the other AST passes.
 */
export const extractDynamicClassUsages = (
  sourceContent: string,
  importNames: string[],
  filePath: string
): DynamicClassUsage[] => {
  const analysis = analyzeSource(sourceContent, filePath);
  const { ast } = analysis;
  const references = findModuleReferences(analysis, importNames);
  const dynamicUsages: DynamicClassUsage[] = [];

  walk(ast as Node, {
    enter(node: Node): void {
      const member = node as unknown as TSESTree.Node;
      if (
        member.type !== 'MemberExpression' ||
        !member.computed ||
        member.object.type !== 'Identifier' ||
        !references.has(member.object) ||
        isStaticKey(member.property)
      ) {
        return;
      }

      const [start, end] = member.property.range;
      const { line, column } = member.object.loc.start;
      dynamicUsages.push({
        className: `${member.object.name}[${sourceContent.slice(start, end).trim()}]`,
        file: filePath,
        line,
        column: column + 1,
      });
    },
  });

  return dynamicUsages;
};
