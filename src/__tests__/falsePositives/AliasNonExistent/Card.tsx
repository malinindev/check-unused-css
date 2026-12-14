import rawStyles from './Card.module.css';

const styles = rawStyles as Record<string, string>;

// `.missing` is read through the alias, so it is checked like a direct read (#115).
export const Card = () => (
  <div className={`${styles.title} ${styles.missing}`} />
);
