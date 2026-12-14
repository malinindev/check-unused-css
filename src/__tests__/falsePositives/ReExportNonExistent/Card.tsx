import styles from './Card.module.css';

// `.missing` is not checked: index.ts re-exports the module, so it is
// ignored as a whole (#114).
export const Card = () => (
  <div className={`${styles.title} ${styles.missing}`} />
);
