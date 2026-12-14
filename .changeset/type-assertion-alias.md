---
'check-unused-css': patch
---

Follow a top-level `const` alias of a CSS module, such as `const styles = rawStyles as { title: string }` (#115). Reads through the alias now count as reads of the module, and handing the alias on still ignores the module. Before, the alias itself counted as handing the module on, so the whole module was ignored and its unused classes were never reported. The same applies to `satisfies`, `!`, parentheses and a plain `const styles = rawStyles`. A `let` or `var` alias, an exported alias, destructuring, an alias inside a function and an alias whose name is declared again elsewhere in the file still ignore the module.
