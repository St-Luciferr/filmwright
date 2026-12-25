import { relative } from "@/lib/format";

/**
 * "4m ago". The server and the browser read their clocks a moment apart, so the
 * two can disagree about the word; that is not a page that failed to load.
 */
export const Ago = ({ iso }: { iso?: string }) => <span suppressHydrationWarning>{relative(iso)}</span>;
