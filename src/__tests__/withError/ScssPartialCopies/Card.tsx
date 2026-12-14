import styles from './Card.module.scss';

export const Card = () => (
  <div className={styles.title}>
    <span className={styles.hideOnMobile} />
  </div>
);
