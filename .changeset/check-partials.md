---
"check-unused-css": minor
---

Add `--check-partials` to report classes that a CSS module gets from a Sass partial but never uses (#117). Sass copies the rules of a partial loaded with `@use`, `@forward` or `@import` into each module that loads it. A copy that the module's importers never read is reported at the partial's line, with the module and the directive that loaded the partial. Rules that the load doesn't output are skipped: rules inside a mixin, function, `@if`, `@each`, `@for`, `@while` or `%placeholder`, and empty rules. With the flag, a module's own class that shares its name with a partial class is no longer hidden by it. `--remove` never edits a partial and lists these classes for manual review. Without the flag, nothing changes.
