import path from 'node:path';

/**
 * The CSS modules an import path the tool can't resolve may point to. An
 * alias or a package name replaces the start of the path and keeps the rest,
 * so these are the modules whose paths end in the longest run of the import
 * path's last segments (#125). The run holds the file name and, when the
 * path has a folder after its first segment, that folder too: a module that
 * shares only the file name with `@shared/Card/styles.module.css` is not the
 * `Card` one, whose target likely sits outside the scanned directory.
 */
export const modulesMatchingImportPath = (
  importPath: string,
  modulePaths: readonly string[]
): string[] => {
  const segments = importPath.split('/');
  const shortest = Math.max(1, Math.min(2, segments.length - 1));
  let matches: string[] = [];
  let longest = shortest;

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

    if (length < longest) {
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
