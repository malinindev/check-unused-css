---
'check-unused-css': patch
---

Count `composes: x from './other.module.css'` as a use of `other.module.css` (#125). The composed classes are no longer reported as unused or deleted by `--remove`, and a module that other modules only compose from is no longer reported as not imported. Imports by the package's own name (`@my-pkg/src/Foo/Foo.module.css` inside `@my-pkg`) and through a workspace package linked into `node_modules` now resolve to the module. When an import can't be resolved, for example an alias that only the bundler knows, the CSS modules whose paths end like the import path are ignored with a warning (an error under `--no-dynamic`) instead of having the classes read through it reported as unused. A class composed from such a path counts as used in those modules.
