---
'check-unused-css': patch
---

Ignore a CSS module, with a warning (an error under `--no-dynamic`), when a source file loads it with a dynamic `import('./x.module.css')` (#113). The tool can't follow which classes are read from the loaded module, so before, those classes were reported as unused and `--remove` deleted them, and a module loaded only this way was reported as not imported.
