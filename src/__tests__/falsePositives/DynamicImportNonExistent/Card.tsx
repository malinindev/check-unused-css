import styles from './Card.module.css';

// `.missing` is not checked: Lazy.tsx loads the module with `import()`, so
// the module is ignored as a whole (#113).
export const Card = () => (
  <div className={`${styles.title} ${styles.missing}`} />
);
