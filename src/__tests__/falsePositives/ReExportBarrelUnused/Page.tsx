import { cardStyles as cs } from './index.js';

// `.icon` is read through the barrel; `.unused` is read nowhere (#114).
export const Page = () => <span className={cs.icon} />;
