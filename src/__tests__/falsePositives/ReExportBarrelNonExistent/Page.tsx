import { cardStyles } from './index.js';

// `.missing` read through the barrel is checked like a direct read (#114).
export const Page = () => (
  <h1 className={`${cardStyles.title} ${cardStyles.missing}`}>Page</h1>
);
