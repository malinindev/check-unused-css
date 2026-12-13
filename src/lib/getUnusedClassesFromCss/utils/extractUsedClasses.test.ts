import { describe, expect, test } from 'bun:test';
import {
  extractUsedClasses,
  extractUsedClassesWithLocations,
} from './extractUsedClasses.js';

// Every `s` below except the last is a local binding, not the import (#116).
const SHADOWED = `import s from './x.module.css';
const join = (s) => s.join(' ');
function f({ s }) { return s.fromDestructured; }
try {} catch (s) { s.message; }
{ const s = []; s.fromBlock; s['fromBlockBracket']; s[key]; fn(s); }
class K { m(s) { return s.fromMethod; } }
const real = () => s.inClosure;`;

describe('extractUsedClasses', () => {
  test('extracts classes used with dot notation', () => {
    const sourceContent = `
      import styles from './test.module.css';
      
      const Component = () => (
        <div className={styles.class1}>
          <div className={styles.class2} />
        </div>
      );
    `;

    const result = extractUsedClasses({
      sourceContent,
      importNames: ['styles'],
    });

    expect(result).toContain('class1');
    expect(result).toContain('class2');
  });

  test('extracts classes used with bracket notation', () => {
    const sourceContent = `
      import styles from './test.module.css';
      
      const Component = () => (
        <div className={styles['class-with-dashes']}>
          <div className={styles["class-with-quotes"]} />
        </div>
      );
    `;

    const result = extractUsedClasses({
      sourceContent,
      importNames: ['styles'],
    });

    expect(result).toContain('class-with-dashes');
    expect(result).toContain('class-with-quotes');
  });

  test('extracts classes from multiple import names', () => {
    const sourceContent = `
      import styles from './test.module.css';
      import otherStyles from './other.module.css';
      
      const Component = () => (
        <div className={styles.class1}>
          <div className={otherStyles.class2} />
        </div>
      );
    `;

    const result = extractUsedClasses({
      sourceContent,
      importNames: ['styles', 'otherStyles'],
    });

    expect(result).toContain('class1');
    expect(result).toContain('class2');
  });

  test('ignores classes from non-imported objects', () => {
    const sourceContent = `
      import styles from './test.module.css';
      
      const someObject = { class1: 'value' };
      
      const Component = () => (
        <div className={styles.class1}>
          <div className={someObject.class2} />
        </div>
      );
    `;

    const result = extractUsedClasses({
      sourceContent,
      importNames: ['styles'],
    });

    expect(result).toContain('class1');
    expect(result).not.toContain('class2');
  });

  test('handles complex expressions', () => {
    const sourceContent = `
      import styles from './test.module.css';
      
      const Component = () => {
        const condition = true;
        return (
          <div className={condition ? styles.class1 : styles.class2}>
            <div className={\`prefix \${styles.class3} suffix\`} />
          </div>
        );
      };
    `;

    const result = extractUsedClasses({
      sourceContent,
      importNames: ['styles'],
    });

    expect(result).toContain('class1');
    expect(result).toContain('class2');
    expect(result).toContain('class3');
  });

  test('returns empty array when no classes are used', () => {
    const sourceContent = `
      import styles from './test.module.css';
      
      const Component = () => (
        <div className="global-class">
          Static content
        </div>
      );
    `;

    const result = extractUsedClasses({
      sourceContent,
      importNames: ['styles'],
    });

    expect(result).toEqual([]);
  });

  describe('matches the import binding, not the name (#116)', () => {
    test('ignores reads of a local that shadows the import', () => {
      expect(
        extractUsedClasses({ sourceContent: SHADOWED, importNames: ['s'] })
      ).toEqual(['inClosure']);
    });

    test('reports locations only for reads of the import', () => {
      expect(
        extractUsedClassesWithLocations({
          sourceContent: SHADOWED,
          importNames: ['s'],
        }).map(({ className }) => className)
      ).toEqual(['inClosure']);
    });
  });
});
