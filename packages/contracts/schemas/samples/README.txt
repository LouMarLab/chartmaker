Sample definition envelopes, one per definition type (<type>.sample.json), plus the backend's
export-file shape (export-envelope.sample.json). Every sample must validate against
definition-envelope.schema.json and its body against <type>.schema.json – enforced by
packages/contracts/test/schemas.test.ts. The C# backend may reuse them in its tests.
