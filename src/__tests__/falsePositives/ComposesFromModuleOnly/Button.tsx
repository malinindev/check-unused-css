import styles from './button.module.css';

// No source file imports `base.module.css`; `button.module.css` composes from
// it, so it is still in use.
export const Button = () => <button type="button" className={styles.btn} />;
