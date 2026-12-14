// The only importer loads the module with `import()`, so it is imported,
// just not in a way the tool can follow (#113).
export const loadLazyStyles = async () => {
  const { default: styles } = await import('./Lazy.module.css');
  return styles.panel;
};
