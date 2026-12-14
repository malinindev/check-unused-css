import styles from './Card.module.css';

// The `styles` parameter is a string array, not the CSS module (#116).
const join = (styles: (string | undefined)[]) => styles.join(' ');

export const Card = () => <div className={join([styles.title])} />;
