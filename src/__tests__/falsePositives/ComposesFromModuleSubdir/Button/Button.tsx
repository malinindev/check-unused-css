import styles from './Button.module.scss';

export const Button = () => (
  <button type="button" className={styles.title}>
    <span className={styles.hint} />
  </button>
);
