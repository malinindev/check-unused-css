import fooStyles from '@bundler-alias/Foo/Foo.module.css';

// `@bundler-alias` is set up in the bundler, not in tsconfig, so the tool
// can't tell which module this is.
export const Bar = () => <span className={fooStyles.icon} />;
