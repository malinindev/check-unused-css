import styles from './Foo.module.css';

// Same file name as `Foo/Foo.module.css`, but the unresolved import names
// `Foo/Foo.module.css`, so this module is checked as usual.
export const Baz = () => <h2 className={styles.title}>Baz</h2>;
