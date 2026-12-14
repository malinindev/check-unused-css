import { cardStyles } from './index.js';

// `.title` is read through the re-export in `index.ts` (#114).
export const Page = () => <h1 className={cardStyles.title}>Page</h1>;
