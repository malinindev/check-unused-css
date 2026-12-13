import styles from './Card.module.css';

// Spreading the `styles` parameter does not hand the CSS module on (#116).
const withExtra = (styles: (string | undefined)[]) =>
  [...styles, 'extra'].join(' ');

export const Card = () => <div className={withExtra([styles.title])} />;
