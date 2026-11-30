# Chartmaker backend (`server/`)

A thin ASP.NET Core minimal API (.NET 10, `net10.0`) that stores **definitions only** – charts, templates,
dashboards, report layouts, filter sets, check-threshold profiles, rebalancing scenarios, team-master edits,
user preferences, themes and styles. **It never stores uploaded data rows** (SPEC §2.4–2.5, §11; ADR-0004): every
body is size-limited, checked by a row-data heuristic and validated against the contract's JSON Schema.
Authentication is IT's job; this document shows exactly where it plugs in.

```
server/
  Chartmaker.sln
  Directory.Build.props        net10.0, nullable, analyzers, warnings as errors
  dotnet-tools.json            local tool manifest (dotnet-ef 10.0.15)
  Dockerfile                   optional multi-stage image (web app + API)
  src/Chartmaker.Api/
    Program.cs                 composition root (pipeline order, JSON, OpenAPI, CORS, limits)
    AuthSetup.cs               ALL authentication/authorization wiring  ← IT plugs in here
    Auth/                      ICurrentUser, claim mapping, DevStub + "Unconfigured" handlers, options
    Data/                      EF Core model, provider selection, Migrations/Sqlite, Migrations/SqlServer
    Domain/                    Definition, DefinitionVersion, DefinitionType, Visibility
    Endpoints/                 /api endpoints and DTOs
    Validation/                RowDataGuard, SchemaCatalog, DefinitionValidator, limits options
    Hosting/                   security headers, SPA static files + client-route fallback
  tests/Chartmaker.Api.Tests/  xUnit: Unit/ (pure logic) and Integration/ (WebApplicationFactory, temp SQLite)
    Fixtures/schemas/          PLACEHOLDER schemas used only by tests
```

## Run, build, test

```bash
cd server
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
dotnet build -warnaserror                       # clean build, analyzers on
dotnet test                                     # 129 tests (unit + integration)
dotnet run --project src/Chartmaker.Api         # http://localhost:5080, Development, SQLite file, dev user
dotnet tool restore                             # once, for `dotnet ef`
```

In Development the API creates/migrates `src/Chartmaker.Api/chartmaker.dev.db` (gitignored `*.db`), signs every
request in as `dev.user` (team admin), allows CORS from the Vite dev server (`http://localhost:5173`) and serves the
SPA from `apps/web/dist` if it has been built. Useful URLs: `/health`, `/openapi/v1.json`, `/api/me`.

Simulating other users locally (Development + `Auth:DevStub:AllowHeaderOverride=true` only):
`X-Dev-User: alice`, `X-Dev-Admin: true|false`, `X-Dev-Anonymous: true` (→ 401).

Docker (from the repo root, once `apps/web` exists): `docker build -f server/Dockerfile -t chartmaker .` – the image
serves the SPA from `/app/spa` on port 8080 and does **not** migrate the database (see below). The Dockerfile has
not been built in CI yet (no Docker daemon in the dev container). A root `.dockerignore` excluding `sample-data/`
and `node_modules/` is recommended (the Dockerfile itself only copies the paths it needs).

## Configuration

All keys can be set in `appsettings*.json` or as environment variables (`:` → `__`, e.g. `Auth__Scheme`).

| Key | Default | Meaning |
|---|---|---|
| `Database:Provider` | `Sqlite` | `Sqlite` or `SqlServer`. |
| `ConnectionStrings:Chartmaker` | `Data Source=chartmaker.dev.db` (SQLite) | Required for SQL Server. Relative SQLite paths resolve against the content root. |
| `Database:MigrateOnStartup` | `true` in Development, else `false` | Apply pending migrations at startup. |
| `Auth:Scheme` | DevStub in Development, else *none* | `DevStub` (Development only), `Negotiate`, `JwtBearer`, `OpenIdConnect`. None → every API call is 401 (fail closed) and a critical log line is written. |
| `Auth:TeamAdminRole` | `Chartmaker.TeamAdmin` | Role / AD group / Entra app role or group id granting the team-admin role. |
| `Auth:Claims:UserId` / `DisplayName` / `Email` / `Roles` | see `ChartmakerAuthOptions.cs` | Claim types tried in order. User id defaults: `oid`, objectidentifier, NameIdentifier, `sub`, then `Identity.Name` (Windows `DOMAIN\user`). |
| `Auth:DevStub:UserId` / `DisplayName` / `Email` / `IsTeamAdmin` / `AllowHeaderOverride` | `dev.user`, `Dev User`, `dev.user@localhost`, `false`, `false` | The Development stub user (appsettings.Development.json makes it admin and enables header override). |
| `Auth:Negotiate:*`, `Auth:JwtBearer:*`, `Auth:OpenIdConnect:*` | – | Bound onto the standard ASP.NET Core options of that scheme. |
| `Definitions:MaxBodyBytes` | `524288` (512 KB) | Max compact UTF-8 size of a body. |
| `Definitions:MaxBodyBytesByType:<type>` | `dashboard`, `report`, `template` = `2097152` (2 MB) | Per-type override. |
| `Definitions:MaxImportItems` | `100` | Envelopes per import request. |
| `Definitions:TeamDefaultTypes` | `checkProfile`, `template` | Types a team admin may mark as team default. |
| `Definitions:RowData:*` | see [row-data heuristic](#row-data-heuristic) | Thresholds. |
| `Schemas:Path` | *unset* → `<app>/schemas`, else nearest `packages/contracts/schemas` | Directory of `<type>.schema.json` + `definition-envelope.schema.json`. |
| `Schemas:RequireAll` | `false` | Fail startup if any type has no schema (turn on in production once contracts ship all schemas). |
| `Spa:Path` | `../../../apps/web/dist` (relative to `src/Chartmaker.Api`) | Built web app. Set `Spa__Path` in deployments. |
| `Spa:RequireAuthentication` | `false` | Require sign-in for the SPA shell (use with `OpenIdConnect`). Static assets are always public; they hold no data. |
| `Security:ContentSecurityPolicy` / `ReferrerPolicy` / `PermissionsPolicy` | strict defaults (below) | Response headers. |
| `Cors:AllowedOrigins` | none (CORS off); Development: `http://localhost:5173` | Origins allowed to call the API with credentials. |
| `Limits:MaxRequestBodyBytes` | `8388608` (8 MB) | Kestrel/IIS request body limit (imports can bundle several definitions). |
| `Logging:Console:FormatterName` | `json` | Structured JSON console logs (UTC timestamps, scopes). |

## Endpoints

All endpoints except `/health` require an authenticated user (fallback authorization policy). Errors are RFC 9457
problem details (`application/problem+json`); validation rejections carry `kind` (`body`, `size`, `rowData`,
`schema`, `envelope`) and an `errors` array of `{path, message, rule}`.

| Method & path | Who | Result |
|---|---|---|
| `GET /health` | anonymous | `Healthy` / 503 (includes a database check). |
| `GET /openapi/v1.json` | authenticated | OpenAPI 3.1 document. |
| `GET /api/me` | any user | `{id, displayName, email, isTeamAdmin, roles, authenticationType}` |
| `GET /api/definition-types` | any user | Per type: `maxBodyBytes`, `hasSchema`, `canBeTeamDefault`. |
| `GET /api/definitions` | any user | Paged list of visible definitions (no body unless `includeBody=true`). Query: `type` (comma list), `q` (name/description/tags, case-insensitive), `tag`, `owner=me\|all`, `visibility=private\|team`, `isTeamDefault`, `page` (1…), `pageSize` (1–200, default 50), `sort` (`name`, `type`, `createdAt`, `updatedAt`, `-` prefix = desc; default `-updatedAt`). Returns `{items, page, pageSize, total}`. |
| `GET /api/definitions/{id}` | visible | Definition with body; `ETag: "<version>"`; `If-None-Match` → 304. |
| `POST /api/definitions` | any user | `{type, name, description?, tags?, schemaVersion?, visibility?, body}` → 201 + `Location` + `ETag`. `visibility: team` needs team admin. |
| `PUT /api/definitions/{id}` | owner, or admin for team defs | Full replace (type immutable). Requires `If-Match: "<version>"` (→ 412 if stale) or body `version` (→ 409 if stale); neither → 428. Creates a new version. |
| `DELETE /api/definitions/{id}` | owner, or admin for team defs | Soft delete → 204 (optional `If-Match`). |
| `POST /api/definitions/{id}/duplicate` | visible | Optional `{name}`. New private copy owned by the caller, version 1 → 201. |
| `GET /api/definitions/{id}/versions` | visible | History, newest first (no bodies). |
| `GET /api/definitions/{id}/versions/{v}` | visible | One version with body. |
| `POST /api/definitions/{id}/restore/{v}` | owner, or admin for team defs | Copies version *v* into a new version (size + row-data checks re-applied, schema not – old bodies may predate the current schema; clients migrate by `schemaVersion`). |
| `GET /api/definitions/{id}/export` | visible | Envelope file `<slug>.<type>.chartmaker.json` (attachment). |
| `POST /api/definitions/import` | any user | One envelope, an array, or `{"format":"chartmaker.definitions","definitions":[…]}`. All-or-nothing: 422 lists `items[{index, errors}]`. Imports are private, owned by the caller → 201 `{items}`. |
| `POST /api/definitions/{id}/publish` | **team admin** | Visibility → team (preferences cannot be published). |
| `POST /api/definitions/{id}/unpublish` | **team admin** | Visibility → private (clears team default). |
| `POST /api/definitions/{id}/set-default` | **team admin** | Team default for its type (`checkProfile`, `template`); publishes it and clears the previous default. |
| `POST /api/definitions/{id}/clear-default` | **team admin** | Removes the team-default mark. |

Rules: private definitions are visible **only** to their owner (team admins included); team definitions are visible
to every authenticated user. Only the owner – or a team admin, for team definitions – can modify, delete or
restore. Invisible definitions answer 404 (not 403) so their existence is not revealed. Every change of `version`
writes a `DefinitionVersion` snapshot with `changeKind` (`created`, `updated`, `restored:<v>`, `duplicated`,
`imported`, `published`, `unpublished`, `setDefault`, `clearedDefault`). User preferences are simply a private
definition of type `preferences`.

### Export/import envelope

```json
{
  "format": "chartmaker.definition",
  "formatVersion": 1,
  "type": "chart",
  "name": "PSR / Weekly",
  "description": "…",
  "tags": ["psr"],
  "schemaVersion": 1,
  "body": { "…": "the definition" },
  "exportedAt": "2026-11-30T12:00:00Z",
  "exportedBy": "dev.user",
  "source": { "id": "…", "version": 3, "ownerId": "dev.user" }
}
```

On import only `type`, `name` and `body` are required; `format`, if present, must be `chartmaker.definition`. When
`definition-envelope.schema.json` exists it is applied to each envelope as well, so **the contracts stream's
envelope schema must accept the fields above** (or this format is aligned to it).

## Where IT plugs in authentication

Everything lives in **`server/src/Chartmaker.Api/AuthSetup.cs`, method `AuthSetup.AddChartmakerAuth`**, one
`switch` on `Auth:Scheme` with clearly marked blocks `IT PLUGS IN HERE (A)…(D)`. Application code only uses
`ICurrentUser` (`Auth/ICurrentUser.cs`); the team-admin role is the `TeamAdmin` policy (`AuthSetup.TeamAdminPolicy`)
backed by `UserClaims.IsTeamAdmin`, which checks `Auth:TeamAdminRole` via `ClaimsPrincipal.IsInRole` *and* the
configured role claim types (`role`, `roles`, `groups`).

The **DevStub** scheme (`Auth/StubAuthenticationHandlers.cs`) is registered only when the host environment is
`Development`; asking for it anywhere else **fails startup** (tested). Without any configured scheme outside
Development the API fails closed (401 everywhere except `/health`).

### (A) Windows Authentication – Negotiate (Kerberos/NTLM)

```json
{ "Auth": { "Scheme": "Negotiate", "TeamAdminRole": "CONTOSO\\Chartmaker-Admins" } }
```

* **IIS** (in-process hosting): enable *Windows Authentication*, disable *Anonymous Authentication* for the site
  (or allow anonymous only for `/health`). The user id becomes `CONTOSO\jdoe`.
* **Kestrel on Windows**: works as is. **Kestrel on Linux/containers**: needs a keytab
  (`KRB5_KTNAME`) and, for AD group checks, LDAP – uncomment the `options.EnableLdap(...)` sample in block (A):

```csharp
services.AddAuthentication(NegotiateDefaults.AuthenticationScheme)
    .AddNegotiate(options =>
    {
        config.GetSection("Auth:Negotiate").Bind(options);
        options.EnableLdap(ldap =>
        {
            ldap.Domain = "contoso.com";
            ldap.MachineAccountName = "chartmaker-svc";
            ldap.MachineAccountPassword = config["Auth:Ldap:Password"];   // from a secret store
        });
    });
```

### (B) Entra ID (Azure AD) / any OIDC provider – bearer tokens

```json
{
  "Auth": {
    "Scheme": "JwtBearer",
    "TeamAdminRole": "Chartmaker.TeamAdmin",
    "JwtBearer": {
      "Authority": "https://login.microsoftonline.com/<tenant-id>/v2.0",
      "Audience": "api://<api-client-id>"
    }
  }
}
```

The SPA must obtain an access token (e.g. MSAL) and send `Authorization: Bearer …`. Define an **app role**
`Chartmaker.TeamAdmin` in the app registration and assign it to the admins (or set `TeamAdminRole` to a group object
id and enable group claims). To use Microsoft.Identity.Web instead, add the package and replace the `AddJwtBearer`
call in block (B) with `services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddMicrosoftIdentityWebApi(config.GetSection("AzureAd"));`.

### (C) Entra ID / any OIDC provider – browser sign-in with a cookie (no SPA changes)

```json
{
  "Auth": {
    "Scheme": "OpenIdConnect",
    "OpenIdConnect": {
      "Authority": "https://login.microsoftonline.com/<tenant-id>/v2.0",
      "ClientId": "<client-id>",
      "ClientSecret": "<from a vault or env var – never committed>"
    }
  },
  "Spa": { "RequireAuthentication": true }
}
```

Register the redirect URI `https://<host>/signin-oidc`. Opening the app redirects to sign-in; `/api` calls get 401
instead of a redirect. Cookie: `chartmaker.auth`, HttpOnly, Secure, SameSite=Lax (the API is same-origin).

### (D) Anything else

Add a `case` to the switch that calls `services.AddAuthentication("<Name>").Add…(…)`. Any scheme that produces a
`ClaimsPrincipal` works; map its claim types with `Auth:Claims:*` (e.g. `"UserId": ["employeeId"]`).

Behind a reverse proxy that terminates TLS, also add `app.UseForwardedHeaders()` (with the proxy's address in
`ForwardedHeadersOptions.KnownProxies`) at the top of the pipeline in `Program.cs`.

## Database and migrations

* **Development/tests**: SQLite file (`Database:Provider=Sqlite`), migrated on startup.
* **Production**: SQL Server (`Database:Provider=SqlServer`, `ConnectionStrings:Chartmaker`), connection
  resiliency on, **not** migrated on startup by default.

The model (`Data/ChartmakerDbContext.cs`) is provider-neutral; two thin subclasses – `SqliteChartmakerDbContext` and
`SqlServerChartmakerDbContext` – each own a committed migration set (`Data/Migrations/Sqlite`,
`Data/Migrations/SqlServer`) with correct column types per provider. Design-time factories in the same file let
`dotnet ef` work without a running database. `MigrationTests` fail if either set lags behind the model.

Tables: `Definitions` (Id, Type, Name, Description, Tags (JSON array), BodyJson, SchemaVersion, OwnerId,
OwnerName, Visibility, IsTeamDefault, Version (concurrency token), CreatedAt, UpdatedAt, DeletedAt) and
`DefinitionVersions` (DefinitionId + Version PK, Name, Description, Tags, BodyJson, SchemaVersion, Visibility,
ChangeKind, ChangedBy, ChangedByName, ChangedAt). Times are UTC.

**Switching to SQL Server**

```bash
cd server && dotnet tool restore
# 1. Generate an idempotent script for the DBA (recommended):
dotnet ef migrations script --idempotent --project src/Chartmaker.Api \
  --context SqlServerChartmakerDbContext -o chartmaker-sqlserver.sql
# …or apply directly:
dotnet ef database update --project src/Chartmaker.Api --context SqlServerChartmakerDbContext \
  --connection "Server=sql01;Database=Chartmaker;Integrated Security=True;TrustServerCertificate=True"
# …or build a self-contained migration bundle for the release pipeline:
dotnet ef migrations bundle --project src/Chartmaker.Api --context SqlServerChartmakerDbContext -o efbundle
# 2. Configure the app:
#    Database__Provider=SqlServer
#    ConnectionStrings__Chartmaker="Server=sql01;Database=Chartmaker;Integrated Security=True;TrustServerCertificate=True"
```

The service account needs `db_datareader` + `db_datawriter` (plus DDL rights only if `Database:MigrateOnStartup` is
turned on).

**After changing the model** add a migration to **both** sets:

```bash
dotnet ef migrations add <Name> --project src/Chartmaker.Api --context SqliteChartmakerDbContext --output-dir Data/Migrations/Sqlite
dotnet ef migrations add <Name> --project src/Chartmaker.Api --context SqlServerChartmakerDbContext --output-dir Data/Migrations/SqlServer
```

## Body validation

`DefinitionValidator` runs, in order (first failure wins, all 422):

1. **Shape** – the body must be a JSON object.
2. **Size** – compact UTF-8 bytes ≤ the type's limit (512 KB; dashboard/report/template 2 MB). Logged (event 4000).
3. **Row-data heuristic** – see below. Logged (event 4001).
4. **JSON Schema** – `<type>.schema.json` from the schema directory (draft-07 or 2020-12 per the file's `$schema`,
   validated with JsonSchema.Net; cross-file `$ref`s between files in the directory resolve). Up to 50 errors with
   JSONPath-like locations (`$.panels[0].id`).

Schema files follow the contracts convention `packages/contracts/schemas/<type>.schema.json` (type names exactly as
on the wire: `chart`, `template`, `dashboard`, `report`, `filterSet`, `checkProfile`, `scenario`, `teamMaster`,
`preferences`, `theme`, `style`) plus `definition-envelope.schema.json`. They are copied into the build output
(`<app>/schemas/`) at build time. **A type without a schema is validated by shape, size and the row-data heuristic
only**, and a warning per missing schema is logged at startup (event 3001). The schemas in
`tests/Chartmaker.Api.Tests/Fixtures/schemas` are test placeholders only. `GET /api/definition-types` reports which
types have a schema.

## Row-data heuristic

`Validation/RowDataGuard.cs` walks the body once and rejects it when it looks like uploaded data rather than a
definition. Findings contain structure only (rule, JSONPath, count, limit); **logs never contain body content** –
only operation, type, user id, rule, path, counts and the body size (tested with a sentinel value).

| Rule (`errors[].rule`) | Rejects when … | Config key (`Definitions:RowData:`) | Default |
|---|---|---|---|
| `homogeneousObjects` | one array holds more than N objects with an identical key set | `MaxHomogeneousObjects` | 500 |
| `objectsPerArray` | one array holds more than N objects of any shape | `MaxObjectsPerArray` | 1000 |
| `homogeneousArrays` | one array holds more than N equally long arrays (rows as arrays) | `MaxHomogeneousArrays` | 500 |
| `numericArray` | one array holds more than M numbers | `MaxNumericArrayLength` | 5000 |
| `stringArray` | one array holds more than M strings (column-oriented data) | `MaxStringArrayLength` | 5000 |
| `sameShapeObjects` | the whole body holds more than N objects (≥ `MinKeysForShapeCount` keys) sharing one key set, even split across arrays | `MaxSameShapeObjectsInDocument`, `MinKeysForShapeCount` | 2500, 4 |
| `datasetColumns` | more than N objects look like dataset records: ≥ K raw column names (`taskrsrc_id`, `task_id`, `Budget Hrs`, `Period Actual`, `Report Week`, … – case/space/underscore-insensitive), or a planned + actual + week/period key triplet, or ≥ 10 `Week N` columns | `MaxRecordLikeObjects`, `MinSuspiciousKeysPerRecord`, `SuspiciousKeys` | 50, 2, built-in list (P6 Query2/Query3, PSR Raw Data) |
| `depth` | nesting deeper than N | `MaxDepth` | 64 |

A realistic 120-panel dashboard (> 50 KB) passes; a 2,000-row table, 5,001-number series, 800 rows-as-arrays,
60 raw P6 assignment rows or 10 × 400 split rows are rejected (`RowDataGuardTests`, `BodyValidationTests`).
Thresholds are exclusive (`> N` rejects) and unit-tested on both sides.

## Hosting and security

* **Static SPA**: files from `Spa:Path`; hashed `/assets/*` cached for a year (`immutable`), everything else
  `no-cache`; client routes (no file extension) fall back to `index.html`; unknown `/api/*`, `/openapi/*` and
  missing files are 404 problem details, never `index.html`. Non-JSON writes to `/api` get 415.
* **Headers on every response**: `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'
  'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self';
  object-src 'none'; frame-ancestors 'none'; base-uri 'self'`, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy` (camera, microphone, geolocation …
  disabled), `Cross-Origin-Opener-Policy` / `Cross-Origin-Resource-Policy: same-origin`; HSTS outside Development.
* **CORS** off unless `Cors:AllowedOrigins` is set; exposes `ETag`, `Location`, `Content-Disposition`.
* **Limits**: request body 8 MB; per-type body limits as above; max 100 envelopes per import; max 200 per page.
* **Logging**: JSON console. Event ids: 1000 migrated, 2000/2001 auth scheme (2001 = none configured, critical),
  3000–3003 schemas, 4000 size rejection, 4001 row-data rejection, 4002 schema rejection.

## Tests (`dotnet test`)

Unit: row-data heuristic (both sides of every threshold), schema catalog (draft-07, 2020-12, cross-file `$ref`,
missing directory, `RequireAll`), options, claim mapping (Windows name, Entra `oid`/`roles`/`groups`), migration
drift (both providers), helpers. Integration (real `Program`, temp SQLite per fixture, fixture schemas, fake SPA):
CRUD + ETag/If-Match/428/409/412, list/search/paging/sorting, visibility and ownership, publish/unpublish/defaults,
duplicate, versions/restore, export/import round trip and all-or-nothing import, schema pass/fail, size limit,
row-data rejection + structured log without content, no-schema mode, 401 when unauthenticated, DevStub only in
Development (startup fails otherwise; Production fails closed), Negotiate/JwtBearer/OIDC wiring, `TeamAdmin`
policy, anonymous `/health`, OpenAPI document, CSP and security headers on SPA, asset and API responses.
