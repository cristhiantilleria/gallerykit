# ADR-0003: S3-compatible storage with direct multipart uploads

**Context.** Galleries hold thousands of 10–50 MB originals. Proxying uploads through the app hits
serverless body limits and doubles bandwidth.

**Decision.** All binaries live in one private S3-compatible bucket (R2 recommended; B2, AWS S3,
Wasabi, self-hosted S3-compatible servers supported). Browsers upload directly using
server-issued presigned multipart part URLs. The server completes uploads using its own
`ListParts` and verifies with `HeadObject`; content is verified by the processing job.

**Alternatives.** Upload through app (limits, cost); local disk driver (one fewer account for
VPS installs but complicates backups, signed delivery and multi-instance; deferred, D2);
tus/resumable protocol server (extra component).

**Consequences.** Installers must configure bucket CORS and lifecycle rules — covered by guides
and a System page test. Provider quirks (R2/B2 S3-compat gaps) need an integration test matrix.
