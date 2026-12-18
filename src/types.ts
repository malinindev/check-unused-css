export type UnusedClassUsage = {
  className: string;
  line: number;
  column: number;
};

/** The Sass directive that loads a partial. */
export type ScssLoadKind = 'use' | 'forward' | 'import';

/**
 * A class the module gets a scoped copy of from a Sass partial and that the
 * module's importers never read (#117). `--check-partials` only.
 */
export type UnusedPartialClassUsage = UnusedClassUsage & {
  /** The partial, relative to the source directory, like `file`. */
  partialFile: string;
  loadedWith: ScssLoadKind;
  /**
   * The partial with the directive, relative to the source directory, when
   * the module loads the partial through another partial.
   */
  loadedFrom?: string;
};

export type UnusedClassResultWithClasses = {
  file: string;
  unusedClasses: UnusedClassUsage[];
  unusedPartialClasses?: UnusedPartialClassUsage[];
  status: 'correct';
};

export type DynamicClassUsage = {
  className: string;
  file: string;
  line: number;
  column: number;
};

export type UnusedClassResultNoClasses = {
  file: string;
  status: 'notImported';
};

export type DynamicClassResult = {
  file: string;
  dynamicUsages: DynamicClassUsage[];
  status: 'withDynamicImports';
};

export type ModuleIgnoredResult = {
  file: string;
  status: 'ignoredPassedToFunction';
  /**
   * The importing source file that handed the whole module on, loaded it
   * with `import()`, re-exported it, or imported it by a path the tool can't
   * resolve.
   */
  sourceFile: string;
  line: number;
  column: number;
} & (
  | {
      /** The name that was passed: the import (e.g. `s`) or a const alias of it. */
      importName: string;
    }
  | {
      /** Loaded with `import()`, whose result the tool can't follow (#113). */
      dynamicImport: true;
    }
  | {
      /**
       * The name the module is re-exported as (`x` in
       * `export { default as x } from`), whose importers the tool could not
       * follow (#114).
       */
      reExport: string;
    }
  | {
      /**
       * The specifier of an import the tool can't resolve, which may load
       * this module: its path ends like the specifier (#125).
       */
      unresolvedImport: string;
    }
);

export type NonExistentClassUsage = {
  className: string;
  file: string;
  line: number;
  column: number;
};

export type NonExistentClassResult = {
  file: string;
  nonExistentClasses: NonExistentClassUsage[];
  status: 'nonExistentClasses';
};

export type UnusedClassResult =
  | UnusedClassResultWithClasses
  | UnusedClassResultNoClasses
  | DynamicClassResult
  | ModuleIgnoredResult;

export type CssAnalysisResult = UnusedClassResult | NonExistentClassResult;

export type Args = {
  targetPath?: string;
  excludePatterns?: string[];
  noDynamic: boolean;
  checkPartials: boolean;
  mode: 'report' | 'remove';
  yes: boolean;
};
