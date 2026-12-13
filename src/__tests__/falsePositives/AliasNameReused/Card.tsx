import rawA from './A.module.css';
import rawB from './B.module.css';

// Two components reuse the alias name `styles` for different modules (#115).
export const A = () => {
  const styles = rawA as { title: string };
  return <div className={styles.title} />;
};

export const B = () => {
  const styles = rawB as { body: string };
  return <div className={styles.body} />;
};
