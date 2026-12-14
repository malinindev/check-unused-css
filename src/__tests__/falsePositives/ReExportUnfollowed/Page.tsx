import * as card from './index.js';

// A namespace import of the barrel can't be followed, so the module stays
// ignored (#114).
export const Page = () => <h1 className={card.cardStyles.title}>Page</h1>;
