import { cardHoverStyles } from '~/components/CustomerStoryCard';

// `.link` is read only through the barrel, imported by alias (#114).
export const YourStoryCard = () => (
  <a className={cardHoverStyles.link} href="/">
    Story
  </a>
);
