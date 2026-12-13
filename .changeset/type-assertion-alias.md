---
'check-unused-css': patch
---

Follow a `const` alias of a CSS module, such as `const styles = rawStyles as { title: string }` (#115). Reads through the alias now count as reads of the module, and handing the alias on still ignores the module. Before, the alias itself counted as handing the module on, so the whole module was ignored and its unused classes were never reported. The same applies to `satisfies`, `!`, parentheses and a plain `const styles = rawStyles`. A `let` or `var` alias, an exported alias and destructuring still ignore the module.
