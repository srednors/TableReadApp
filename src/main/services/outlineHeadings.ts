import type { OutlineHeadingIssue } from '../../shared/outlineClean';

export interface OutlineSceneHeading {
  label: string;
  headingId?: string;
  sharedLabel?: boolean;
}

export interface OutlineSource {
  tabId: string;
  sceneHeadings: OutlineSceneHeading[];
}

export function normalizeOutlineLabel(label: string): string {
  return label.normalize('NFC').replace(/[\u200B\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
}

// This comparison also runs in the Chrome tab, with the normalizer passed explicitly.
export function compareOutlineHeadings(
  expected: OutlineSceneHeading[],
  outlineLabels: string[],
  normalize: typeof normalizeOutlineLabel
) {
  const expectedKeys = expected.map(heading => normalize(heading.label));
  const expectedGroups = new Map<string, OutlineSceneHeading[]>();
  for (const [index, key] of expectedKeys.entries()) {
    const group = expectedGroups.get(key) ?? [];
    group.push(expected[index]);
    expectedGroups.set(key, group);
  }

  const protectedIndexes = new Set<number>();
  const foundKeys: string[] = [];
  const counts = new Map<string, number>();
  for (const [index, label] of outlineLabels.entries()) {
    const key = normalize(label);
    if (expectedGroups.has(key)) {
      protectedIndexes.add(index);
      foundKeys.push(key);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  const issues: OutlineHeadingIssue[] = [];
  for (const [key, group] of expectedGroups) {
    const found = counts.get(key) ?? 0;
    const ambiguous = found > group.length || (found > 0 && group.some(heading => heading.sharedLabel));
    if (ambiguous || found < group.length) {
      issues.push({
        label: group[0].label,
        expected: group.length,
        found,
        headingIds: group.flatMap(heading => heading.headingId ? [heading.headingId] : []),
        reason: ambiguous ? 'ambiguous' : 'missing'
      });
    }
  }

  return {
    protectedIndexes,
    issues,
    inOrder: expectedKeys.length === foundKeys.length && expectedKeys.every((key, index) => key === foundKeys[index])
  };
}
