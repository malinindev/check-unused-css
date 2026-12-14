---
"check-unused-css": minor
---

Add `--check-partials` to report classes that a CSS module gets from a Sass partial but never uses (#117). Sass copies the rules of a partial loaded with `@use`, `@forward` or `@import` into each module that loads it. A copy that the module's importers never read is reported at the partial's line, with the module and the directive that loaded the partial. The tool skips rules that the load doesn't output (inside a mixin, function or `%placeholder`, and rules with nothing in them) and rules inside `@if`, `@each`, `@for` or `@while` or whose only output is inside one. A class used with `@extend` (without `!optional`) or `composes` counts as used. With the flag, a module's own class that shares its name with a partial class is no longer hidden by it. `--remove` doesn't delete these classes and lists them for manual review. Without the flag, nothing changes.
