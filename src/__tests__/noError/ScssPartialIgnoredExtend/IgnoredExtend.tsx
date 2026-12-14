import styles from './IgnoredExtend.module.scss';

// `.btn` from `_base.scss` is not read, but `_variants.scss` extends it, so
// deleting it would break the build.
export const IgnoredExtend = () => <div className={styles.root} />;
