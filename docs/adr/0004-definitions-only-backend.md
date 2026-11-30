# ADR-0004: Backend stores definitions only; auth via ICurrentUser

Status: accepted (2026-11-30)

Decision: one `Definitions` table (id, type, name, JSON body, owner, visibility, version, timestamps) plus
`DefinitionVersions` for history. Bodies are validated against the JSON Schemas generated from `packages/contracts`
and size-limited (default 512 KB; dashboards/reports up to 2 MB); a row-data heuristic rejects bodies containing
large homogeneous arrays of records/numbers and logs the attempt. Authentication is standard ASP.NET Core
`AddAuthentication`/`RequireAuthorization`; user lookup is isolated behind `ICurrentUser`. A `DevStub` scheme with a fixed
user is registered only in `Development`. IT plugs in Windows Authentication (Negotiate) or OIDC in `AuthSetup.cs`.
The web app falls back to an IndexedDB definition store when the API is unreachable (local development).
