import styles from './SameName.module.scss';

// `.title` is defined both here and in `_shared.scss`, and is never read.
export const SameName = () => <div className={styles.body} />;
