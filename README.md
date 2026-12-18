# check-unused-css

A **zero-config** tool to find unused CSS classes and non-existent class references in your TypeScript or JavaScript project. Scans `.ts`, `.tsx`, `.js`, and `.jsx` source files, and works with `.module.css`, `.module.scss`, and `.module.sass`.

No more dead styles in your codebase!

Fully tested - check the [tests folder](./src/__tests__/) for real-world scenarios.

## Example output

![Example output](./exampleOutput.png)

## Install

```bash
npm i --D check-unused-css
```

## Usage

Add script to package.json:

```json
{
  "scripts": {
    "check-unused-css": "check-unused-css"
  }
}
```

Run:

```bash
npm run check-unused-css
```

### Options

You can specify a custom folder path to check:

```bash
npx check-unused-css src/components
```

By default, it checks the `src` directory.

#### Exclude patterns

You can exclude certain files or directories from being checked using the `--exclude` or `-e` flag. Patterns are relative to your project root:

```bash
# Exclude specific directories
npx check-unused-css --exclude "src/components/SidePanel/**"
npx check-unused-css --exclude "./src/stories/**"

# Exclude test files using glob patterns
npx check-unused-css --exclude "**/test/**"
npx check-unused-css --exclude "**/__tests__/**"

# Exclude multiple patterns
npx check-unused-css --exclude "src/components/SidePanel/**" -e "**/stories/**"

# Combine with custom path
npx check-unused-css src/components --exclude "src/components/tests/**"

# Alternative syntax with equals
npx check-unused-css --exclude="src/components/SidePanel/**"
npx check-unused-css -e="./src/stories/**"
```

Exclude patterns support both specific paths and glob syntax:

**Specific paths (from project root):**
- `src/components/SidePanel/**` - exclude specific component folder
- `./src/stories/**` - exclude stories directory
- `src/legacy/**` - exclude legacy code

**Glob patterns (universal matching):**
- `**/test/**`, `**/__tests__/**` - test directories anywhere
- `**/stories/**` - story files anywhere
- `**/*.test.{css,scss}`, `**/*.spec.*` - test files by pattern
- `**/node_modules/**` - node modules (usually not needed)

*Note: Remember to wrap patterns in quotes to prevent shell expansion*

#### Strict mode for dynamic class access

By default, the tool shows warnings for dynamic class access but doesn't fail the process. Use the `--no-dynamic` flag to treat dynamic class usage as errors:

```bash
# Fail on dynamic class access
npx check-unused-css --no-dynamic

# Combine with other options
npx check-unused-css src/components --no-dynamic --exclude "**/test/**"
```

When `--no-dynamic` is used:
- Dynamic class access (e.g., `styles[variable]`) will be treated as errors instead of warnings
- The process will exit with code 1 if any dynamic usage is detected
- Error messages will be displayed in red instead of yellow warnings

This is useful in CI/CD pipelines where you want to enforce explicit class usage.

**[Read more about why dynamic class access should be avoided](./docs/avoid-dynamic-classes.md)**

#### Classes from Sass partials (`--check-partials`)

Sass copies the rules of a partial loaded with `@use`, `@forward` or `@import` into each module that loads it. In a CSS module those copies are scoped like the module's own classes, so a copy that the module's importers never read is dead CSS. By default the tool doesn't check them. Use `--check-partials` to report them:

```bash
npx check-unused-css --check-partials
```

```
Found 1 classes that CSS modules get from Sass partials but never use:

  _helpers.scss:5:1 - .showOnMobile (in Card.module.scss, loaded with @use)
```

Each finding points at the rule in the partial and names the module whose copy is unused. Delete a class that no module reads from the partial, or move it into the module that reads it.

The tool skips rules that the load doesn't output: rules inside a `@mixin`, `@function` or `%placeholder`, and rules with nothing in them. It also skips rules inside `@if`, `@each`, `@for` or `@while`, and rules whose only output is inside one, because that output depends on values it doesn't evaluate. A class that the module or a partial uses with `@extend` (without `!optional`) or `composes` counts as used, and so does a class that another module composes (see [Classes used with `composes`](#classes-used-with-composes)). With this flag, a module's own class that shares its name with a partial class is checked too. `--remove` doesn't delete these classes and lists them for manual review instead.

#### Removing unused classes (`--remove`)

Delete unused classes from CSS/SCSS files in place:

```bash
npx check-unused-css --remove          # preview + y/N prompt
npx check-unused-css --remove --yes    # skip prompt (required in CI)
```

The tool prints a plan, asks for confirmation, then rewrites files via PostCSS. Rule bodies and formatting outside edited selectors are preserved; trimmed selector lists are rejoined with `", "`.

**What gets removed:** a rule is auto-removed when the unused class is in the leading compound of the selector — `.unused`, `.unused:hover`, `.other.unused`, `.unused > .child`, `&.unused`, shared selector lists. Descendants (`.wrapper .unused`) go to a manual-review list; the tool won't touch them.

Commit before running — the tool makes no backups.

**Exit codes:** `0` ok · `1` issues or partial failures · `2` bad args · `4` declined · `5` internal error.

#### Ignoring files or lines with comments

You can ignore specific lines or entire files from CSS checking using special comments, similar to ESLint:

**For CSS files:**

```css
/* check-unused-css-disable */
.unusedClass { }
```

```css
.usedClass { }

/* check-unused-css-disable-next-line */
.unusedClass { }
```

**For TypeScript/TSX/JS/JSX files:**

```tsx
// check-unused-css-disable
import styles from './Component.module.css';

export const Component = () => (
  <div className={styles.unusedClass} />
);
```

```tsx
import styles from './Component.module.css';

export const Component = () => (
  <div>
    <div className={styles.usedClass} />
    {/* check-unused-css-disable-next-line */}
    <div className={styles.unusedClass} />
  </div>
);
```

**Supported comment formats:**
- `/* check-unused-css-disable */` - ignore entire CSS file
- `/* check-unused-css-disable-next-line */` - ignore next line in CSS
- `// check-unused-css-disable` - ignore entire TS/TSX/JS/JSX file
- `// check-unused-css-disable-next-line` - ignore next line in TS/TSX/JS/JSX
- `{/* check-unused-css-disable-next-line */}` - ignore next line in JSX/TSX

## Classes used with `composes`

A class that another class composes counts as used, whether it's in the same module (`composes: base;`) or in another one (`composes: base from './base.module.css';`). A module that other modules under the scanned directory compose from counts as imported, even when no source file imports it. `--remove` doesn't delete composed classes.

## TypeScript Path Aliases Support

`check-unused-css` automatically supports TypeScript path aliases defined in your `tsconfig.json`.

### Example

If you have path aliases in your TypeScript configuration:

```json
// tsconfig.json
{
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["src/*"],
      "@components/*": ["src/components/*"],
      "~/*": ["lib/*"]
    }
  }
}
```

Then imports using these aliases will be correctly resolved:

```typescript
import styles from '@/components/Button.module.css';
import styles from '@components/ui/Card.module.css';
import styles from '~/shared/theme.module.css';
```

### How it works

- Automatically finds and parses `tsconfig.json` in your project
- Supports `extends` for shared configurations
- Supports wildcard patterns (`*`)
- Falls back to regular path resolution if no aliases match
- No configuration needed - it just works!

### Supported features

- Simple aliases: `"@utils": ["src/utils"]`
- Wildcard aliases: `"@/*": ["src/*"]`
- Nested aliases: `"@components/ui/*": ["src/components/ui/*"]`
- Multiple path mappings (uses first match)
- Config inheritance via `extends`
- Project references (automatically resolves paths from referenced tsconfig files)

### Imports by package name

An import that starts with the name in the nearest `package.json` resolves to that package's own file: inside `@my-pkg`, `@my-pkg/src/Foo/Foo.module.css` is `src/Foo/Foo.module.css`. An import of a package in `node_modules` resolves there, and a workspace package linked into `node_modules` resolves to its own directory.

If the tool can't resolve an import, for example an alias that only your bundler knows, it can't tell which module the import loads. It assumes the alias replaces the start of the path, so it ignores the CSS modules whose paths end in the longest part of the import path they share, at least the file name and the folder before it: `@ui/Card/styles.module.css` matches `src/components/Card/styles.module.css`, not every `styles.module.css`, and matches nothing when no module sits in a `Card` folder. Only a path like `@ui/styles.module.css` matches by the file name alone. Those modules get a warning (an error under `--no-dynamic`), and `--remove` doesn't touch them. A class composed from such a path (`composes: x from '@ui/Card/styles.module.css'`) counts as used in the same modules. An alias that also renames directories at the end of the path, or an `exports` map of your own package, can point elsewhere, so add the alias to `paths` in `tsconfig.json` to have the import resolved.

## CI Integration

Set up automated checks for unused CSS in your pipeline.  
See **[CI integration examples](./docs/ci-integration.md)** for GitHub Actions and GitLab CI.

## Limitations

The tool only works when CSS classes are used directly, for example:

```tsx
import styles from './Component.module.css';

// ...
<div className={styles.yourClassName} />
```

Dynamic class access cannot be detected:

```tsx
import styles from './Component.module.css';

const dynamicClass = Math.random() * 10 >= 5 ? 'classOne' : 'classTwo';

// ...
// cannot detect usage
<div className={styles[dynamicClass]} />
```

In such cases, the tool will skip the check and mark it as passed. [Avoid dynamic access](./docs/avoid-dynamic-classes.md) and use explicit class names for clarity.

## FAQ

### Why not use [`typescript-plugin-css-modules`](https://www.npmjs.com/package/typescript-plugin-css-modules)?
First, it doesn't work in CI without generating `.d.ts` files.  
Second, even in IDEs it **often doesn't work reliably** due to caching, misconfigured TypeScript, or not using the workspace version.

---

### I use dynamic class access like `styles[size]` and don’t want to change that
In that case, this library is probably not a good fit for your project.  
I **[recommend](./docs/avoid-dynamic-classes.md)** not mixing concerns. Instead, you can:
- write explicit map functions to convert values to class names
- use [`class-variance-authority`](https://www.npmjs.com/package/class-variance-authority)

---

### This is too complex. Why not just use Tailwind?
If you like Tailwind - go for it!

---

### [`typed-scss-modules`](https://www.npmjs.com/package/typed-scss-modules) or [`typed-css-modules`](https://www.npmjs.com/package/typed-css-modules) solves this. Why do I need your lib?
These libs require:
- generating and committing `.d.ts` files to your repo
- developing in watch mode to keep them up to date  

`check-unused-css` works out of the box, supports `.css`, `.scss`, `.sass`, and requires zero config.

---

### Why not use [`eslint-plugin-css-modules`](https://www.npmjs.com/package/eslint-plugin-css-modules)?

Short answer: it's abandoned, requires ESLint, and slower.

Problems with `eslint-plugin-css-modules`:
- Not maintained (abandoned by author)
- Requires ESLint (doesn't work with Biome, oxlint, or without a linter)
- Slower (runs through ESLint on every file)
- Needs setup (config files, rules, ignores)

Why `check-unused-css` is better:
- Zero config - just run `npx check-unused-css`
- Works everywhere - no ESLint needed (great for Biome/oxlint users)
- Fast standalone tool, optimized for CSS modules
- Modern TypeScript path aliases and project references support
- Actively maintained with new features and bug fixes

Use `check-unused-css` if you want a simple, fast tool that works without ESLint.

## License

MIT
