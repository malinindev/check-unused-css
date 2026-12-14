import styles from './Coverage.module.scss';

export const Coverage = ({ size }: { size: 'small' | 'large' }) => (
  <div className={`${styles.root} ${styles[`size-${size}`]}`} />
);
