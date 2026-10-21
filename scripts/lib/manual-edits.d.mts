export const TIMING_ATTRS: string[];
export const LEDGER: string;

export type TimelineDiff = {
  pins: Record<string, Record<string, string | null>>;
  removed: string[];
  added: { id: string; after: string | null; html: string }[];
  changes: string[];
};

export type EditRecord = {
  at: string;
  jobId: string;
  /** Project-relative files the session changed. */
  files: string[];
  /** One readable line per timeline change. */
  changes: string[];
  /** Set once the agent or the platform check has been told about it. */
  reported?: boolean;
};

export type Ledger = {
  pins: TimelineDiff["pins"];
  removed: string[];
  added: TimelineDiff["added"];
  records: EditRecord[];
};

export function stripEditorIds(html: string): string;
export function sameMarkup(a: string, b: string): boolean;
export function timedElements(html: string): {
  id: string;
  tag: string;
  timing: Record<string, string | null>;
  html: string;
  start: number;
  end: number;
}[];
export function diffTimeline(before: string, after: string): TimelineDiff;
export function emptyLedger(): Ledger;
export function mergeLedger(ledger: Ledger, diff: TimelineDiff): Ledger;
export function applyLedger(html: string, ledger: Partial<Ledger>): { html: string; applied: string[] };
