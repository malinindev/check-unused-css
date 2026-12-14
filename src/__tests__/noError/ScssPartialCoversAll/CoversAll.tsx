import styles from './CoversAll.module.scss';

export const CoversAll = ({ name }: { name: string }) => (
  <div className={`${styles.root} ${styles[name]}`} />
);
