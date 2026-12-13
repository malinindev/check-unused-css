---
'check-unused-css': patch
---

Ignore a CSS module, with a warning (an error under `--no-dynamic`), when a source file re-exports it, as in `export { default as cardStyles } from './Card.module.css'` (#114). The tool does not follow the files that import the re-exported name, so before, a module that was only re-exported was reported as not imported, and classes read only through the re-export were reported as unused and deleted by `--remove`.
