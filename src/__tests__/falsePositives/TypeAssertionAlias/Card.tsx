import rawStyles from './Card.module.css';

// `styles` is the same module object, typed by hand (#115).
const styles = rawStyles as { title: string; unused: string };

export const Card = () => <div className={styles.title} />;
