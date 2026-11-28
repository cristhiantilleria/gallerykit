# ADR-0006: Bulk downloads as pre-built split ZIP archives

**Context.** Whole-gallery downloads can be tens of GB. Serverless responses and durations cannot
stream that; client-side zipping is unreliable for multi-GB sets.

**Decision.** Build ZIP archives (STORE method, ZIP64) in the bucket as parts of ≤ 2 GB, one job
per part, keyed by gallery `content_version` and scope. Visitors download parts via signed URLs
as they become ready. Archives expire via lifecycle and are invalidated when content changes.

**Alternatives.** On-the-fly streaming ZIP from the app (works on Node only, ties up a process per
download, restarts break downloads); client-side ZIP (memory limits, mobile failures); single
huge ZIP (fragile downloads, serverless-incompatible).

**Consequences.** Extra storage while archives exist (bounded by expiry). First download has a
preparation delay (minutes); repeat downloads are instant. Multiple files instead of one, which
the UI must explain clearly.
