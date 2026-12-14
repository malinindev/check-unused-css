import {
  afterEach,
  beforeEach,
  describe,
  expect,
  type Mock,
  spyOn,
  test,
} from 'bun:test';
import { COLORS } from '../consts.js';
import type { CssAnalysisResult } from '../types.js';
import { printResults } from './printResults.js';

describe('printResults', () => {
  let consoleLogSpy: Mock<typeof console.log>;
  let consoleWarnSpy: Mock<typeof console.warn>;
  let consoleErrorSpy: Mock<typeof console.error>;

  beforeEach(() => {
    consoleLogSpy = spyOn(console, 'log').mockImplementation(() => undefined);
    consoleWarnSpy = spyOn(console, 'warn').mockImplementation(() => undefined);
    consoleErrorSpy = spyOn(console, 'error').mockImplementation(
      () => undefined
    );
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  describe('when no issues found', () => {
    test('prints success message when no unused classes and no unimported files', () => {
      const results: CssAnalysisResult[] = [
        {
          file: 'components/Button.module.css',
          unusedClasses: [],
          status: 'correct',
        },
      ];

      printResults(results);

      expect(consoleLogSpy).toHaveBeenCalledWith(
        `${COLORS.green}✓ No unused CSS classes found!${COLORS.reset}`
      );
      expect(consoleWarnSpy).not.toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });

    test('does not print success message when there are unimported files', () => {
      const results: CssAnalysisResult[] = [
        {
          file: 'components/Button.module.css',
          status: 'notImported',
        },
      ];

      printResults(results);

      expect(consoleLogSpy).not.toHaveBeenCalledWith(
        `${COLORS.green}✓ No unused CSS classes found!${COLORS.reset}`
      );
    });
  });

  describe('when unused classes found', () => {
    test('prints information about unused classes with location', () => {
      const results: CssAnalysisResult[] = [
        {
          file: 'components/Button.module.css',
          unusedClasses: [{ className: 'unused', line: 5, column: 1 }],
          status: 'correct',
        },
      ];

      printResults(results);

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        `${COLORS.red}Found 1 classes defined in CSS but unused in source files:${COLORS.reset}\n`
      );
    });

    test('prints the --remove tip when unused classes are found', () => {
      const results: CssAnalysisResult[] = [
        {
          file: 'components/Button.module.css',
          unusedClasses: [{ className: 'unused', line: 5, column: 1 }],
          status: 'correct',
        },
      ];

      printResults(results);

      const tipCalls = consoleLogSpy.mock.calls
        .map((args) => String(args[0] ?? ''))
        .filter((s) => s.includes('check-unused-css --remove'));
      expect(tipCalls.length).toBeGreaterThan(0);
    });

    test('does NOT print the --remove tip when nothing was unused', () => {
      const results: CssAnalysisResult[] = [
        {
          file: 'components/Button.module.css',
          unusedClasses: [],
          status: 'correct',
        },
      ];

      printResults(results);

      const tipCalls = consoleLogSpy.mock.calls
        .map((args) => String(args[0] ?? ''))
        .filter((s) => s.includes('check-unused-css --remove'));
      expect(tipCalls.length).toBe(0);
    });
  });

  describe('when unread partial classes found (#117)', () => {
    const partialResult: CssAnalysisResult = {
      file: 'Card.module.scss',
      unusedClasses: [],
      unusedPartialClasses: [
        {
          className: 'showOnMobile',
          line: 5,
          column: 1,
          partialFile: '_helpers.scss',
          loadedWith: 'use',
        },
      ],
      status: 'correct',
    };

    test('prints each class at the partial line, with the module and directive', () => {
      printResults([partialResult]);

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        `${COLORS.red}Found 1 classes that CSS modules get from Sass partials but never use:${COLORS.reset}\n`
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(
        `  ${COLORS.cyan}_helpers.scss:5:1${COLORS.reset} - ${COLORS.red}.showOnMobile${COLORS.reset} (in Card.module.scss, loaded with @use)`
      );
    });

    test('does not print the success message or the --remove tip', () => {
      printResults([partialResult]);

      const logged = consoleLogSpy.mock.calls.map((call) => String(call[0]));
      expect(
        logged.some((line) => line.includes('No unused CSS classes'))
      ).toBe(false);
      expect(
        logged.some((line) => line.includes('to delete the safely-removable'))
      ).toBe(false);
    });

    test('an empty list counts as no finding', () => {
      printResults([{ ...partialResult, unusedPartialClasses: [] }]);

      expect(consoleLogSpy).toHaveBeenCalledWith(
        `${COLORS.green}✓ No unused CSS classes found!${COLORS.reset}`
      );
    });
  });

  describe('when non-existent classes found', () => {
    test('prints information about non-existent classes with location', () => {
      const results: CssAnalysisResult[] = [
        {
          file: 'components/Button.module.css',
          nonExistentClasses: [
            { className: 'missing', file: 'Button.tsx', line: 5, column: 28 },
          ],
          status: 'nonExistentClasses',
        },
      ];

      printResults(results);

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        `${COLORS.red}Found 1 classes used in source files but non-existent in CSS:${COLORS.reset}\n`
      );
    });
  });

  describe('when dynamic usage detected', () => {
    test('prints warning for dynamic usage', () => {
      const results: CssAnalysisResult[] = [
        {
          file: 'components/Button.module.css',
          status: 'withDynamicImports',
          dynamicUsages: [
            {
              className: 'styles[type]',
              file: 'components/Button.tsx',
              line: 5,
              column: 10,
            },
          ],
        },
      ];

      printResults(results);

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        `${COLORS.yellow}Warning: Dynamic class usage detected in 1 files.${COLORS.reset}`
      );
    });
  });

  describe('when a module is ignored because it was passed to a function', () => {
    test('prints a distinct yellow warning naming the source file and reason', () => {
      const results: CssAnalysisResult[] = [
        {
          file: 'components/View/View.module.css',
          status: 'ignoredPassedToFunction',
          sourceFile: 'components/View/View.tsx',
          importName: 's',
          line: 42,
          column: 10,
        },
      ];

      printResults(results);

      // Distinct yellow warning header (not the dynamic-usage one).
      const warnCalls = consoleWarnSpy.mock.calls.map((args) =>
        String(args[0] ?? '')
      );
      expect(
        warnCalls.some(
          (s) =>
            s.includes(COLORS.yellow) &&
            /passed to a function/i.test(s) &&
            !/Dynamic class usage detected/.test(s)
        )
      ).toBe(true);

      // Names the source file and the module somewhere in the output.
      const allOutput = [
        ...consoleWarnSpy.mock.calls,
        ...consoleLogSpy.mock.calls,
      ]
        .map((args) => String(args[0] ?? ''))
        .join('\n');
      expect(allOutput).toContain('View.tsx');
      expect(allOutput).toContain('View.module.css');

      // Not surfaced as a red error (it is a warning).
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });
  });

  describe('when unimported files found', () => {
    test('prints information about unimported files', () => {
      const results: CssAnalysisResult[] = [
        {
          file: 'components/Button.module.css',
          status: 'notImported',
        },
      ];

      printResults(results);

      expect(consoleLogSpy).toHaveBeenCalledWith(
        `${COLORS.red}Found 1 not imported CSS modules:${COLORS.reset}\n`
      );
    });
  });
});
