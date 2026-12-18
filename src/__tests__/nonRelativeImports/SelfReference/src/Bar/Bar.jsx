import fooStyles from '@my-pkg/app/src/Foo/Foo.module.css';

// The package imports its own module by its package name.
export const Bar = () => <span className={fooStyles.icon} />;
