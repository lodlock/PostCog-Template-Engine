// Stage 2 closeout (PTE-AUD-010, owner decision): keyboard avoidance, Android Back (including
// predictive Back) and outer navigation belong to the host. PTE must not interfere, so its
// published sources may not register Back handlers, keyboard listeners or keyboard avoidance.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const packagesDir = path.resolve(__dirname, '../../packages');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const FORBIDDEN: Array<[RegExp, string]> = [
  [/\bBackHandler\b/, 'Android Back belongs to the host'],
  [/\bKeyboardAvoidingView\b/, 'keyboard avoidance belongs to the host'],
  [/\bKeyboard\s*\.\s*(addListener|dismiss|scheduleLayoutAnimation)\b/, 'keyboard handling belongs to the host'],
  [/\bLinking\s*\.\s*openURL\b/, 'navigation outside the module belongs to the host'],
];

describe('PTE leaves Back, keyboard and outer navigation to the host', () => {
  const files = fs
    .readdirSync(packagesDir)
    .map((p) => path.join(packagesDir, p, 'src'))
    .filter((p) => fs.existsSync(p))
    .flatMap(sourceFiles);

  it('scans every package source file', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('registers no Back handler, keyboard listener, keyboard avoidance or URL navigation', () => {
    const violations: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const [pattern, reason] of FORBIDDEN) {
        if (pattern.test(text)) violations.push(`${path.relative(packagesDir, file)}: ${pattern} (${reason})`);
      }
    }
    expect(violations).toEqual([]);
  });
});
