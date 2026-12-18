import path from 'node:path';

/**
 * The CSS modules an import path the tool can't resolve may point to. An
 * alias or a package name replaces the start of the path and keeps the rest,
 * so these are the modules whose paths end in the longest run of the import
 * path's last segments, at least its file name (#125).
 */
export const modulesMatchingImportPath = (
  importPath: string,
  modulePaths: readonly string[]
): string[] => {
  const segments = importPath.split('/');
  let matches: string[] = [];
  let longest = 0;

  for (const modulePath of modulePaths) {
    const moduleSegments = modulePath.split(path.sep);
    let length = 0;
    while (
      length < segments.length &&
      length < moduleSegments.length &&
      segments[segments.length - 1 - length] ===
        moduleSegments[moduleSegments.length - 1 - length]
    ) {
      length++;
    }

    if (length === 0 || length < longest) {
      continue;
    }
    if (length > longest) {
      matches = [];
      longest = length;
    }
    matches.push(modulePath);
  }

  return matches;
};
