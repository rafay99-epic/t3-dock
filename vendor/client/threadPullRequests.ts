// Hand-written shim (kept by scripts/sync-contracts.sh). Upstream builds this from source-control
// packages; T3 Dock v1 doesn't show pull requests, so link updates leave the thread unchanged.
export const applyThreadPullRequestLinkUpdate = <T>(thread: T, ..._rest: unknown[]): T => thread;
