import rawStyles from './Card.module.css';

const styles = rawStyles as Record<string, string>;

// The parameter reuses the alias name, so the alias is not followed and its
// declaration stays a hand-off (#115): `.join` is not a class.
const join = (styles: (string | undefined)[]) => styles.join(' ');

export const Card = () => <div className={join([styles.title])} />;
