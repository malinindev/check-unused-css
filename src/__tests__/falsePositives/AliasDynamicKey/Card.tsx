import rawStyles from './Card.module.css';

const styles = rawStyles as Record<string, string>;

// A dynamic key on the alias skips the non-existent check for this file (#115).
export const Card = ({ tone }: { tone: string }) => (
  <div className={`${styles[tone]} ${styles.missing}`} />
);
