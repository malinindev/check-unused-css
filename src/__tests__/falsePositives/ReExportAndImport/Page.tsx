import { cardStyles } from './index.js';

// `.icon` is read only through the re-export in `index.ts` (#114).
export const Page = () => <span className={cardStyles.icon} />;
