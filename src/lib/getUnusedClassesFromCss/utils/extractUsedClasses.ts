import type { Node } from 'estree';
import { walk } from 'estree-walker';
import { parseIgnoreComments } from '../../../utils/parseIgnoreComments.js';
import { analyzeSource } from './findUnusedClasses/utils/analyzeSource.js';
import { findModuleReferences } from './findUnusedClasses/utils/findModuleReferences.js';

type ExtractUsedClassesParams = {
  sourceContent: string;
  importNames: string[];
  filePath?: string;
};

export type UsedClassInfo = {
  className: string;
  line: number;
  column: number;
};

const isMemberExpressionWithClassName = (
  node: Node,
  references: ReadonlySet<unknown>
): node is Node & {
  type: 'MemberExpression';
  property: { name: string; loc: NonNullable<Node['loc']> };
} => {
  return (
    node.type === 'MemberExpression' &&
    !node.computed &&
    references.has(node.object) &&
    node.property.type === 'Identifier' &&
    !!node.property.loc
  );
};

const isMemberExpressionWithBracketNotation = (
  node: Node,
  references: ReadonlySet<unknown>
): node is Node & {
  type: 'MemberExpression';
  property: {
    value: string;
    loc: NonNullable<Node['loc']>;
  };
} => {
  return (
    node.type === 'MemberExpression' &&
    node.computed &&
    references.has(node.object) &&
    node.property.type === 'Literal' &&
    typeof node.property.value === 'string' &&
    !!node.property.loc
  );
};

export const extractUsedClasses = ({
  sourceContent,
  importNames,
  filePath,
}: ExtractUsedClassesParams): string[] => {
  const analysis = analyzeSource(sourceContent, filePath);
  const { ast } = analysis;
  const references = findModuleReferences(analysis, importNames);
  const usedClasses = new Set<string>();

  walk(ast as Node, {
    enter(node: Node): void {
      if (isMemberExpressionWithClassName(node, references)) {
        usedClasses.add(node.property.name);
      } else if (isMemberExpressionWithBracketNotation(node, references)) {
        usedClasses.add(node.property.value);
      }
    },
  });

  return Array.from(usedClasses);
};

export const extractUsedClassesWithLocations = ({
  sourceContent,
  importNames,
  filePath,
}: ExtractUsedClassesParams): UsedClassInfo[] => {
  const { ignoredLines } = parseIgnoreComments(sourceContent);

  const analysis = analyzeSource(sourceContent, filePath);
  const { ast } = analysis;
  const references = findModuleReferences(analysis, importNames);
  const usedClasses: UsedClassInfo[] = [];

  walk(ast as Node, {
    enter(node: Node): void {
      if (isMemberExpressionWithClassName(node, references)) {
        const lineNumber = node.property.loc.start.line;

        if (!ignoredLines.has(lineNumber)) {
          usedClasses.push({
            className: node.property.name,
            line: lineNumber,
            column: node.property.loc.start.column + 1, // AST columns are 0-based, but editors show 1-based
          });
        }
      } else if (isMemberExpressionWithBracketNotation(node, references)) {
        const lineNumber = node.property.loc.start.line;

        if (!ignoredLines.has(lineNumber)) {
          usedClasses.push({
            className: node.property.value,
            line: lineNumber,
            column: node.property.loc.start.column + 1, // AST columns are 0-based, but editors show 1-based
          });
        }
      }
    },
  });

  return usedClasses;
};
