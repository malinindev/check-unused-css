import styles from './RescueLeak.module.scss';

// Reads only `.item-active`. The module's own `.item` is its parent and stays,
// but the copy of `.item` from `_item.scss` is never read.
export const RescueLeak = () => <div className={styles['item-active']} />;
