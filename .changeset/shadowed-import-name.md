---
'check-unused-css': patch
---

Match uses of a CSS module by its import binding, not by name (#116). A local variable or parameter named like the import, such as `(styles: string[]) => styles.join(' ')`, is no longer read as the module, so its method calls are not reported as non-existent classes and handing it on no longer ignores the module. The check that skips files with dynamic keys (`styles[key]`) now reads the syntax tree too, so text in comments and strings no longer counts as a dynamic key and `styles?.[key]` does. This adds a dependency on `@typescript-eslint/scope-manager`.
