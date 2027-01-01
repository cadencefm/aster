/** What went wrong, in words to show. */
export const whyOf = (error: unknown): string => error instanceof Error ? error.message : String(error);
