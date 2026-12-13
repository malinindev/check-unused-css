import rawStyles from './Card.module.css';

declare const cx: (classes: Record<string, string>) => string;

// Handing the alias on still hands the module on (#115).
const styles = rawStyles satisfies Record<string, string>;

export const Card = () => <div className={cx(styles)} />;
