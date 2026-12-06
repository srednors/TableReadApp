export interface OutlineCleanProgress {
  removed: number;
  remaining: number;
  kept: number;
}

export interface OutlineHeadingIssue {
  label: string;
  expected: number;
  found: number;
  headingIds: string[];
  reason: 'missing' | 'ambiguous';
}

export interface OutlineCleanResult {
  status: 'complete' | 'stopped' | 'incomplete';
  progress?: OutlineCleanProgress;
  message?: string;
  headingIssues?: { tabId: string; entries: OutlineHeadingIssue[] };
}
