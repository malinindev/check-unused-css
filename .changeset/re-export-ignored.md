---
'check-unused-css': patch
---

Follow a CSS module re-exported from a barrel, as in `export { default as cardStyles } from './Card.module.css'` (#114). Files that import `cardStyles` from the barrel (by a relative path, a tsconfig alias or a directory index) now count as importers of the module, so classes read through the re-export are no longer reported as unused or deleted by `--remove`, and a module that is only re-exported is no longer reported as not imported. When the barrel's importers can't be followed (a namespace import, a re-export of the name, `import()` or `require` of the barrel), when no file imports the name, or when the barrel belongs to a package whose package.json declares entry points (other packages may import it), the module is ignored with a warning instead (an error under `--no-dynamic`).
