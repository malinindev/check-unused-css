import { useEffect, useState } from 'react';

// `.promo` is read through the module loaded by `import()`, which the tool
// can't follow, so the module is ignored instead of `.promo` reported (#113).
export const Promo = () => {
  const [styles, setStyles] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    void import('./Card.module.css').then((m) => setStyles(m.default));
  }, []);
  return <div className={styles?.promo} />;
};
