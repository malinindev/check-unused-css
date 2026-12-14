import styles from './Forward.module.scss';

// Reads `.button-primary`, which keeps its parent `.button` alive.
export const Forward = () => (
  <div className={styles.root}>
    <button type="button" className={styles['button-primary']} />
  </div>
);
