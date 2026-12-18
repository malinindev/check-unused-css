import styles from './button.module.css';

// `.btn` composes `.shared` from `base.module.css`, so `.shared` is in use
// even though no source file reads `base.shared`.
export const Button = () => <button type="button" className={styles.btn} />;
