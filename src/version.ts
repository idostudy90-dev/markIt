/**
 * Build-time version stamp, injected by esbuild from package.json.
 *
 * Exists because the version was previously a literal repeated in two files.
 * They drifted at the first release and stayed wrong: /health still answered
 * "0.2.0" at release 1.0.0, which is precisely the question that endpoint is
 * there to answer — and it made a stale extension host impossible to spot.
 */
declare const __MARKIT_VERSION__: string;

export const VERSION: string = __MARKIT_VERSION__;
