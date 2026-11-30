using System.Globalization;
using System.Text;
using System.Text.Json;
using Chartmaker.Api.Auth;
using Chartmaker.Api.Data;
using Chartmaker.Api.Domain;
using Chartmaker.Api.Validation;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Chartmaker.Api.Endpoints;

/// <summary>Query string of <c>GET /api/definitions</c>.</summary>
/// <param name="Type">One or more types, comma separated (e.g. <c>chart,template</c>).</param>
/// <param name="Q">Case-insensitive substring of name, description or a tag.</param>
/// <param name="Tag">Exact tag (case-insensitive).</param>
/// <param name="Owner"><c>me</c> = only my definitions; <c>all</c> (default) = mine plus team definitions.</param>
/// <param name="Visibility"><c>private</c> or <c>team</c>.</param>
/// <param name="IsTeamDefault">Only team defaults (true) or only non-defaults (false).</param>
/// <param name="Page">1-based page number (default 1).</param>
/// <param name="PageSize">Items per page, 1–200 (default 50).</param>
/// <param name="Sort"><c>name</c>, <c>type</c>, <c>createdAt</c>, <c>updatedAt</c>; prefix <c>-</c> for descending (default <c>-updatedAt</c>).</param>
/// <param name="IncludeBody">Include each definition's body (default false).</param>
public sealed record DefinitionListQuery(
    string? Type,
    string? Q,
    string? Tag,
    string? Owner,
    string? Visibility,
    bool? IsTeamDefault,
    int? Page,
    int? PageSize,
    string? Sort,
    bool? IncludeBody);

/// <summary>The <c>/api</c> endpoints: definitions CRUD, search, history, import/export, team publishing and <c>/me</c>.</summary>
public static class DefinitionEndpoints
{
    public const int MaxPageSize = 200;
    public const int DefaultPageSize = 50;
    public const int MaxTags = 20;
    public const int MaxTagLength = 64;

    public static IEndpointRouteBuilder MapChartmakerApi(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").RequireAuthorization();

        api.MapGet("/me", GetMe).WithTags("User").WithSummary("The current user and roles.");
        api.MapGet("/definition-types", GetTypes).WithTags("Definitions").WithSummary("Accepted definition types, size limits and schema availability.");

        var defs = api.MapGroup("/definitions").WithTags("Definitions");
        defs.MapGet("/", List).WithSummary("List / search definitions visible to the caller.");
        defs.MapGet("/{id:guid}", Get).WithName("GetDefinition").WithSummary("Get one definition (ETag = version).");
        defs.MapPost("/", Create).WithSummary("Create a definition.");
        defs.MapPut("/{id:guid}", Update).WithSummary("Replace a definition (If-Match or body.version required); creates a new version.");
        defs.MapDelete("/{id:guid}", Delete).WithSummary("Soft-delete a definition.");
        defs.MapPost("/{id:guid}/duplicate", Duplicate)
            .WithSummary("Copy a definition into a new private definition owned by the caller. Optional JSON body: {\"name\": \"…\"}.")
            .Produces<DefinitionDto>(StatusCodes.Status201Created);
        defs.MapGet("/{id:guid}/versions", ListVersions).WithSummary("Version history (newest first).");
        defs.MapGet("/{id:guid}/versions/{version:int}", GetVersion).WithSummary("One historical version including its body.");
        defs.MapPost("/{id:guid}/restore/{version:int}", Restore).WithSummary("Restore a historical version as a new version.");
        defs.MapGet("/{id:guid}/export", Export).WithSummary("Download the definition as a JSON envelope file.");
        defs.MapPost("/import", Import).WithSummary("Import one envelope, an array of envelopes or a bundle {definitions:[…]}.");
        defs.MapPost("/{id:guid}/publish", Publish).RequireAuthorization(AuthSetup.TeamAdminPolicy).WithSummary("Make a definition visible to the team (team admin).");
        defs.MapPost("/{id:guid}/unpublish", Unpublish).RequireAuthorization(AuthSetup.TeamAdminPolicy).WithSummary("Make a team definition private to its owner again (team admin).");
        defs.MapPost("/{id:guid}/set-default", SetDefault).RequireAuthorization(AuthSetup.TeamAdminPolicy).WithSummary("Mark as the team default of its type (team admin).");
        defs.MapPost("/{id:guid}/clear-default", ClearDefault).RequireAuthorization(AuthSetup.TeamAdminPolicy).WithSummary("Remove the team-default mark (team admin).");
        return app;
    }

    // ------------------------------------------------------------------------------------------------ user / meta

    internal static MeDto GetMe(ICurrentUser user) =>
        new(user.Id, user.DisplayName, user.Email, user.IsTeamAdmin, user.IsTeamAdmin ? ["user", "teamAdmin"] : ["user"], user.AuthenticationType);

    internal static IReadOnlyList<DefinitionTypeInfo> GetTypes(SchemaCatalog schemas, IOptionsMonitor<DefinitionLimitsOptions> limits) =>
        WireNames.AllTypes
            .Select(t => new DefinitionTypeInfo(t, limits.CurrentValue.GetMaxBodyBytes(t), schemas.HasSchema(t), limits.CurrentValue.CanBeTeamDefault(t)))
            .ToList();

    // ------------------------------------------------------------------------------------------------ read

    internal static async Task<IResult> List(
        [AsParameters] DefinitionListQuery query, ChartmakerDbContext db, ICurrentUser user, CancellationToken ct)
    {
        var errors = new Dictionary<string, string[]>();
        var page = query.Page ?? 1;
        var pageSize = query.PageSize ?? DefaultPageSize;
        if (page < 1)
        {
            errors["page"] = ["Must be ≥ 1."];
        }

        if (pageSize is < 1 or > MaxPageSize)
        {
            errors["pageSize"] = [$"Must be between 1 and {MaxPageSize}."];
        }

        var types = new List<DefinitionType>();
        if (!string.IsNullOrWhiteSpace(query.Type))
        {
            foreach (var part in query.Type.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (WireNames.TryParseType(part, out var t))
                {
                    types.Add(t);
                }
                else
                {
                    errors["type"] = [$"Unknown type '{part}'."];
                }
            }
        }

        Visibility? visibility = null;
        if (!string.IsNullOrWhiteSpace(query.Visibility))
        {
            if (WireNames.TryParseVisibility(query.Visibility, out var v))
            {
                visibility = v;
            }
            else
            {
                errors["visibility"] = ["Use 'private' or 'team'."];
            }
        }

        var owner = query.Owner?.Trim().ToLowerInvariant();
        if (owner is not (null or "" or "me" or "all"))
        {
            errors["owner"] = ["Use 'me' or 'all'."];
        }

        var sort = string.IsNullOrWhiteSpace(query.Sort) ? "-updatedAt" : query.Sort.Trim();
        var descending = sort.StartsWith('-');
        var sortKey = sort.TrimStart('-', '+').ToLowerInvariant();
        if (sortKey is not ("name" or "type" or "createdat" or "updatedat"))
        {
            errors["sort"] = ["Use name, type, createdAt or updatedAt, optionally prefixed with '-'."];
        }

        if (errors.Count > 0)
        {
            return TypedResults.ValidationProblem(errors);
        }

        var uid = user.Id;
        var q = db.Definitions.AsNoTracking().Where(d => d.Visibility == Visibility.Team || d.OwnerId == uid);
        if (owner == "me")
        {
            q = q.Where(d => d.OwnerId == uid);
        }

        if (types.Count == 1)
        {
            var t = types[0];
            q = q.Where(d => d.Type == t);
        }
        else if (types.Count > 1)
        {
            q = q.Where(d => types.Contains(d.Type));
        }

        if (visibility is { } vis)
        {
            q = q.Where(d => d.Visibility == vis);
        }

        if (query.IsTeamDefault is { } isDefault)
        {
            q = q.Where(d => d.IsTeamDefault == isDefault);
        }

        if (!string.IsNullOrWhiteSpace(query.Q))
        {
            var pattern = "%" + EscapeLike(query.Q.Trim()) + "%";
            q = q.Where(d => EF.Functions.Like(d.Name, pattern, "\\")
                || (d.Description != null && EF.Functions.Like(d.Description, pattern, "\\"))
                || d.Tags.Any(tag => EF.Functions.Like(tag, pattern, "\\")));
        }

        if (!string.IsNullOrWhiteSpace(query.Tag))
        {
            var tagLower = query.Tag.Trim().ToLowerInvariant();
#pragma warning disable CA1862 // must stay translatable to SQL (LOWER(...) = @p)
            q = q.Where(d => d.Tags.Any(tag => tag.ToLower() == tagLower));
#pragma warning restore CA1862
        }

        var total = await q.CountAsync(ct).ConfigureAwait(false);

        IOrderedQueryable<Definition> ordered = (sortKey, descending) switch
        {
            ("name", false) => q.OrderBy(d => d.Name.ToLower()),
            ("name", true) => q.OrderByDescending(d => d.Name.ToLower()),
            ("type", false) => q.OrderBy(d => d.Type).ThenBy(d => d.Name.ToLower()),
            ("type", true) => q.OrderByDescending(d => d.Type).ThenBy(d => d.Name.ToLower()),
            ("createdat", false) => q.OrderBy(d => d.CreatedAt),
            ("createdat", true) => q.OrderByDescending(d => d.CreatedAt),
            ("updatedat", false) => q.OrderBy(d => d.UpdatedAt),
            _ => q.OrderByDescending(d => d.UpdatedAt),
        };

        var items = await ordered.ThenBy(d => d.Id).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct).ConfigureAwait(false);
        var includeBody = query.IncludeBody == true;
        return TypedResults.Ok(new PagedResult<DefinitionDto>(items.Select(d => ToDto(d, user, includeBody)).ToList(), page, pageSize, total));
    }

    internal static async Task<IResult> Get(Guid id, ChartmakerDbContext db, ICurrentUser user, HttpRequest request, HttpResponse response, CancellationToken ct)
    {
        var d = await FindVisibleAsync(db, id, user, tracked: false, ct).ConfigureAwait(false);
        if (d is null)
        {
            return NotFound(id);
        }

        var etag = ETag(d.Version);
        if (request.Headers.IfNoneMatch.Any(v => v is not null && v.Split(',').Any(t => t.Trim() == etag || t.Trim() == "*")))
        {
            response.Headers.ETag = etag;
            return TypedResults.StatusCode(StatusCodes.Status304NotModified);
        }

        response.Headers.ETag = etag;
        return TypedResults.Ok(ToDto(d, user, includeBody: true));
    }

    internal static async Task<IResult> ListVersions(Guid id, ChartmakerDbContext db, ICurrentUser user, CancellationToken ct)
    {
        var d = await FindVisibleAsync(db, id, user, tracked: false, ct).ConfigureAwait(false);
        if (d is null)
        {
            return NotFound(id);
        }

        var versions = await db.DefinitionVersions.AsNoTracking().Where(v => v.DefinitionId == id)
            .OrderByDescending(v => v.Version).ToListAsync(ct).ConfigureAwait(false);
        return TypedResults.Ok(versions.Select(v => ToVersionDto(v, includeBody: false)).ToList());
    }

    internal static async Task<IResult> GetVersion(Guid id, int version, ChartmakerDbContext db, ICurrentUser user, CancellationToken ct)
    {
        var d = await FindVisibleAsync(db, id, user, tracked: false, ct).ConfigureAwait(false);
        if (d is null)
        {
            return NotFound(id);
        }

        var v = await db.DefinitionVersions.AsNoTracking()
            .FirstOrDefaultAsync(x => x.DefinitionId == id && x.Version == version, ct).ConfigureAwait(false);
        return v is null
            ? Problem(StatusCodes.Status404NotFound, "Version not found", $"Definition {id} has no version {version}.")
            : TypedResults.Ok(ToVersionDto(v, includeBody: true));
    }

    internal static async Task<IResult> Export(Guid id, ChartmakerDbContext db, ICurrentUser user, TimeProvider clock, IOptions<Microsoft.AspNetCore.Http.Json.JsonOptions> json, CancellationToken ct)
    {
        var d = await FindVisibleAsync(db, id, user, tracked: false, ct).ConfigureAwait(false);
        if (d is null)
        {
            return NotFound(id);
        }

        var envelope = new DefinitionEnvelope(
            DefinitionEnvelope.FormatName, DefinitionEnvelope.CurrentFormatVersion, d.Type, d.Name, d.Description, d.Tags, d.SchemaVersion,
            ParseBody(d.BodyJson), clock.GetUtcNow().UtcDateTime, user.Id, new EnvelopeSource(d.Id, d.Version, d.OwnerId));
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream, new JsonWriterOptions { Indented = true }))
        {
            JsonSerializer.Serialize(writer, envelope, json.Value.SerializerOptions);
        }

        return TypedResults.File(stream.ToArray(), "application/json", $"{Slug(d.Name)}.{d.Type.ToWire()}.chartmaker.json");
    }

    // ------------------------------------------------------------------------------------------------ write

    internal static async Task<IResult> Create(
        DefinitionWriteRequest request, ChartmakerDbContext db, ICurrentUser user, DefinitionValidator validator, TimeProvider clock, CancellationToken ct)
    {
        var errors = new Dictionary<string, string[]>();
        if (!WireNames.TryParseType(request.Type, out var type))
        {
            errors["type"] = [$"Required; one of {string.Join(", ", WireNames.AllTypes.Select(t => t.ToWire()))}."];
        }

        var meta = ValidateMetadata(request.Name, request.Description, request.Tags, request.SchemaVersion, request.Visibility, errors);
        if (request.Body is null)
        {
            errors["body"] = ["Required."];
        }

        if (errors.Count > 0)
        {
            return TypedResults.ValidationProblem(errors);
        }

        var visibility = meta.Visibility ?? Visibility.Private;
        var visibilityProblem = CheckVisibilityChange(type, visibility, Visibility.Private, user);
        if (visibilityProblem is not null)
        {
            return visibilityProblem;
        }

        var check = validator.ValidateBody(type, request.Body!.Value, "create", user.Id);
        if (!check.IsValid)
        {
            return Rejected(check.Rejection!);
        }

        var now = clock.GetUtcNow().UtcDateTime;
        var d = new Definition
        {
            Id = Guid.CreateVersion7(clock.GetUtcNow()),
            Type = type,
            Name = meta.Name,
            Description = meta.Description,
            Tags = meta.Tags,
            BodyJson = check.CompactJson!,
            SchemaVersion = meta.SchemaVersion,
            OwnerId = user.Id,
            OwnerName = user.DisplayName,
            Visibility = visibility,
            Version = 1,
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.Definitions.Add(d);
        db.DefinitionVersions.Add(Snapshot(d, ChangeKinds.Created, user, now));
        await db.SaveChangesAsync(ct).ConfigureAwait(false);
        return CreatedResult(d, user);
    }

    internal static async Task<IResult> Update(
        Guid id, DefinitionWriteRequest request, ChartmakerDbContext db, ICurrentUser user, DefinitionValidator validator, TimeProvider clock,
        HttpRequest httpRequest, HttpResponse response, CancellationToken ct)
    {
        var d = await FindVisibleAsync(db, id, user, tracked: true, ct).ConfigureAwait(false);
        if (d is null)
        {
            return NotFound(id);
        }

        if (!CanEdit(d, user))
        {
            return Forbidden("Only the owner (or a team admin, for team definitions) can change this definition.");
        }

        var errors = new Dictionary<string, string[]>();
        if (request.Type is not null && (!WireNames.TryParseType(request.Type, out var requested) || requested != d.Type))
        {
            errors["type"] = [$"The type of a definition cannot change (it is '{d.Type.ToWire()}')."];
        }

        var meta = ValidateMetadata(request.Name, request.Description, request.Tags, request.SchemaVersion, request.Visibility, errors);
        if (request.Body is null)
        {
            errors["body"] = ["Required (PUT replaces the whole definition)."];
        }

        if (errors.Count > 0)
        {
            return TypedResults.ValidationProblem(errors);
        }

        var precondition = CheckPrecondition(httpRequest, request.Version, d.Version, required: true);
        if (precondition is not null)
        {
            return precondition;
        }

        var visibility = meta.Visibility ?? d.Visibility;
        var visibilityProblem = CheckVisibilityChange(d.Type, visibility, d.Visibility, user);
        if (visibilityProblem is not null)
        {
            return visibilityProblem;
        }

        var check = validator.ValidateBody(d.Type, request.Body!.Value, "update", user.Id);
        if (!check.IsValid)
        {
            return Rejected(check.Rejection!);
        }

        d.Name = meta.Name;
        d.Description = meta.Description;
        d.Tags = meta.Tags;
        d.BodyJson = check.CompactJson!;
        d.SchemaVersion = meta.SchemaVersion;
        d.Visibility = visibility;
        if (visibility == Visibility.Private)
        {
            d.IsTeamDefault = false;
        }

        return await SaveNewVersionAsync(db, d, ChangeKinds.Updated, user, clock, response, ct).ConfigureAwait(false);
    }

    internal static async Task<IResult> Delete(Guid id, ChartmakerDbContext db, ICurrentUser user, TimeProvider clock, HttpRequest request, CancellationToken ct)
    {
        var d = await FindVisibleAsync(db, id, user, tracked: true, ct).ConfigureAwait(false);
        if (d is null)
        {
            return NotFound(id);
        }

        if (!CanEdit(d, user))
        {
            return Forbidden("Only the owner (or a team admin, for team definitions) can delete this definition.");
        }

        var precondition = CheckPrecondition(request, null, d.Version, required: false);
        if (precondition is not null)
        {
            return precondition;
        }

        d.DeletedAt = clock.GetUtcNow().UtcDateTime;
        d.IsTeamDefault = false;
        try
        {
            await db.SaveChangesAsync(ct).ConfigureAwait(false);
        }
        catch (DbUpdateConcurrencyException)
        {
            return Conflict(d.Id);
        }

        return TypedResults.NoContent();
    }

    internal static async Task<IResult> Duplicate(
        Guid id, HttpRequest httpRequest, ChartmakerDbContext db, ICurrentUser user, TimeProvider clock,
        IOptions<Microsoft.AspNetCore.Http.Json.JsonOptions> json, CancellationToken ct)
    {
        var source = await FindVisibleAsync(db, id, user, tracked: false, ct).ConfigureAwait(false);
        if (source is null)
        {
            return NotFound(id);
        }

        // The body is optional, so it is read by hand: a declared body parameter would make requests without a
        // JSON content type miss the endpoint entirely.
        DuplicateRequest? request = null;
        if (httpRequest.HasJsonContentType() && httpRequest.ContentLength is not 0)
        {
            try
            {
                request = await httpRequest.ReadFromJsonAsync<DuplicateRequest>(json.Value.SerializerOptions, ct).ConfigureAwait(false);
            }
            catch (JsonException)
            {
                return Problem(StatusCodes.Status400BadRequest, "Invalid JSON", "The request body is not valid JSON.");
            }
        }

        var name = string.IsNullOrWhiteSpace(request?.Name) ? Truncate($"{source.Name} (copy)", ChartmakerDbContext.NameMaxLength) : request.Name.Trim();
        if (name.Length > ChartmakerDbContext.NameMaxLength)
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]> { ["name"] = [$"At most {ChartmakerDbContext.NameMaxLength} characters."] });
        }

        var now = clock.GetUtcNow().UtcDateTime;
        var copy = new Definition
        {
            Id = Guid.CreateVersion7(clock.GetUtcNow()),
            Type = source.Type,
            Name = name,
            Description = source.Description,
            Tags = [.. source.Tags],
            BodyJson = source.BodyJson,
            SchemaVersion = source.SchemaVersion,
            OwnerId = user.Id,
            OwnerName = user.DisplayName,
            Visibility = Visibility.Private,
            Version = 1,
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.Definitions.Add(copy);
        db.DefinitionVersions.Add(Snapshot(copy, ChangeKinds.Duplicated, user, now));
        await db.SaveChangesAsync(ct).ConfigureAwait(false);
        return CreatedResult(copy, user);
    }

    internal static async Task<IResult> Restore(
        Guid id, int version, ChartmakerDbContext db, ICurrentUser user, DefinitionValidator validator, TimeProvider clock,
        HttpRequest request, HttpResponse response, CancellationToken ct)
    {
        var d = await FindVisibleAsync(db, id, user, tracked: true, ct).ConfigureAwait(false);
        if (d is null)
        {
            return NotFound(id);
        }

        if (!CanEdit(d, user))
        {
            return Forbidden("Only the owner (or a team admin, for team definitions) can restore versions.");
        }

        var precondition = CheckPrecondition(request, null, d.Version, required: false);
        if (precondition is not null)
        {
            return precondition;
        }

        var old = await db.DefinitionVersions.AsNoTracking()
            .FirstOrDefaultAsync(v => v.DefinitionId == id && v.Version == version, ct).ConfigureAwait(false);
        if (old is null)
        {
            return Problem(StatusCodes.Status404NotFound, "Version not found", $"Definition {id} has no version {version}.");
        }

        // Historical bodies may predate the current schema (clients migrate by schemaVersion), so only the size and
        // row-data checks are re-applied here.
        var check = validator.ValidateBody(d.Type, ParseBody(old.BodyJson), "restore", user.Id, validateSchema: false);
        if (!check.IsValid)
        {
            return Rejected(check.Rejection!);
        }

        d.Name = old.Name;
        d.Description = old.Description;
        d.Tags = [.. old.Tags];
        d.BodyJson = check.CompactJson!;
        d.SchemaVersion = old.SchemaVersion;
        return await SaveNewVersionAsync(db, d, ChangeKinds.Restored(version), user, clock, response, ct).ConfigureAwait(false);
    }

    internal static async Task<IResult> Import(
        JsonElement payload, ChartmakerDbContext db, ICurrentUser user, DefinitionValidator validator, SchemaCatalog schemas,
        IOptionsMonitor<DefinitionLimitsOptions> limits, TimeProvider clock, CancellationToken ct)
    {
        List<JsonElement> envelopes;
        if (payload.ValueKind == JsonValueKind.Array)
        {
            envelopes = [.. payload.EnumerateArray()];
        }
        else if (payload.ValueKind == JsonValueKind.Object && payload.TryGetProperty("definitions", out var bundle) && bundle.ValueKind == JsonValueKind.Array)
        {
            envelopes = [.. bundle.EnumerateArray()];
        }
        else if (payload.ValueKind == JsonValueKind.Object)
        {
            envelopes = [payload];
        }
        else
        {
            return Problem(StatusCodes.Status400BadRequest, "Invalid import", "Expected an envelope object, an array of envelopes or {\"definitions\": [...]}.");
        }

        if (envelopes.Count == 0)
        {
            return Problem(StatusCodes.Status400BadRequest, "Invalid import", "Nothing to import.");
        }

        var maxItems = limits.CurrentValue.MaxImportItems;
        if (envelopes.Count > maxItems)
        {
            return Problem(StatusCodes.Status422UnprocessableEntity, "Too many definitions", $"{envelopes.Count} definitions in one import; the limit is {maxItems}.");
        }

        var now = clock.GetUtcNow().UtcDateTime;
        var created = new List<Definition>();
        var itemErrors = new List<object>();
        var kinds = new HashSet<string>(StringComparer.Ordinal);
        for (var i = 0; i < envelopes.Count; i++)
        {
            var issues = new List<ValidationIssue>();
            var definition = ReadEnvelope(envelopes[i], schemas, validator, user, now, issues, kinds);
            if (issues.Count > 0)
            {
                itemErrors.Add(new { index = i, errors = issues });
            }
            else if (definition is not null)
            {
                created.Add(definition);
            }
        }

        if (itemErrors.Count > 0)
        {
            var kind = kinds.Contains(DefinitionValidator.KindRowData) ? DefinitionValidator.KindRowData
                : kinds.Contains(DefinitionValidator.KindSize) ? DefinitionValidator.KindSize
                : kinds.Contains(DefinitionValidator.KindSchema) ? DefinitionValidator.KindSchema : "envelope";
            return Problem(StatusCodes.Status422UnprocessableEntity, "Import rejected",
                $"{itemErrors.Count} of {envelopes.Count} definitions are invalid; nothing was imported.",
                new Dictionary<string, object?> { ["kind"] = kind, ["items"] = itemErrors });
        }

        foreach (var d in created)
        {
            db.Definitions.Add(d);
            db.DefinitionVersions.Add(Snapshot(d, ChangeKinds.Imported, user, now));
        }

        await db.SaveChangesAsync(ct).ConfigureAwait(false);
        return TypedResults.Created((string?)null, new ImportResult(created.Select(d => ToDto(d, user, includeBody: false)).ToList()));
    }

    // ------------------------------------------------------------------------------------------------ team admin

    internal static async Task<IResult> Publish(Guid id, ChartmakerDbContext db, ICurrentUser user, TimeProvider clock, HttpRequest request, HttpResponse response, CancellationToken ct)
    {
        var d = await FindVisibleAsync(db, id, user, tracked: true, ct).ConfigureAwait(false);
        if (d is null)
        {
            return NotFound(id);
        }

        if (d.Type == DefinitionType.Preferences)
        {
            return Problem(StatusCodes.Status422UnprocessableEntity, "Cannot publish", "User preferences are always private.");
        }

        var precondition = CheckPrecondition(request, null, d.Version, required: false);
        if (precondition is not null)
        {
            return precondition;
        }

        if (d.Visibility == Visibility.Team)
        {
            response.Headers.ETag = ETag(d.Version);
            return TypedResults.Ok(ToDto(d, user, includeBody: true));
        }

        d.Visibility = Visibility.Team;
        return await SaveNewVersionAsync(db, d, ChangeKinds.Published, user, clock, response, ct).ConfigureAwait(false);
    }

    internal static async Task<IResult> Unpublish(Guid id, ChartmakerDbContext db, ICurrentUser user, TimeProvider clock, HttpRequest request, HttpResponse response, CancellationToken ct)
    {
        var d = await FindVisibleAsync(db, id, user, tracked: true, ct).ConfigureAwait(false);
        if (d is null)
        {
            return NotFound(id);
        }

        var precondition = CheckPrecondition(request, null, d.Version, required: false);
        if (precondition is not null)
        {
            return precondition;
        }

        if (d.Visibility == Visibility.Private)
        {
            response.Headers.ETag = ETag(d.Version);
            return TypedResults.Ok(ToDto(d, user, includeBody: true));
        }

        d.Visibility = Visibility.Private;
        d.IsTeamDefault = false;
        return await SaveNewVersionAsync(db, d, ChangeKinds.Unpublished, user, clock, response, ct).ConfigureAwait(false);
    }

    internal static async Task<IResult> SetDefault(
        Guid id, ChartmakerDbContext db, ICurrentUser user, TimeProvider clock, IOptionsMonitor<DefinitionLimitsOptions> limits,
        HttpRequest request, HttpResponse response, CancellationToken ct)
    {
        var d = await FindVisibleAsync(db, id, user, tracked: true, ct).ConfigureAwait(false);
        if (d is null)
        {
            return NotFound(id);
        }

        if (!limits.CurrentValue.CanBeTeamDefault(d.Type))
        {
            return Problem(StatusCodes.Status422UnprocessableEntity, "Cannot set default",
                $"Definitions of type '{d.Type.ToWire()}' cannot be a team default (Definitions:TeamDefaultTypes).");
        }

        var precondition = CheckPrecondition(request, null, d.Version, required: false);
        if (precondition is not null)
        {
            return precondition;
        }

        if (d.IsTeamDefault && d.Visibility == Visibility.Team)
        {
            response.Headers.ETag = ETag(d.Version);
            return TypedResults.Ok(ToDto(d, user, includeBody: true));
        }

        var now = clock.GetUtcNow().UtcDateTime;
        var type = d.Type;
        var previous = await db.Definitions.Where(x => x.Type == type && x.IsTeamDefault && x.Id != id).ToListAsync(ct).ConfigureAwait(false);
        foreach (var p in previous)
        {
            p.IsTeamDefault = false;
            p.Version++;
            p.UpdatedAt = now;
            db.DefinitionVersions.Add(Snapshot(p, ChangeKinds.ClearedDefault, user, now));
        }

        d.Visibility = Visibility.Team;
        d.IsTeamDefault = true;
        return await SaveNewVersionAsync(db, d, ChangeKinds.SetDefault, user, clock, response, ct).ConfigureAwait(false);
    }

    internal static async Task<IResult> ClearDefault(Guid id, ChartmakerDbContext db, ICurrentUser user, TimeProvider clock, HttpRequest request, HttpResponse response, CancellationToken ct)
    {
        var d = await FindVisibleAsync(db, id, user, tracked: true, ct).ConfigureAwait(false);
        if (d is null)
        {
            return NotFound(id);
        }

        var precondition = CheckPrecondition(request, null, d.Version, required: false);
        if (precondition is not null)
        {
            return precondition;
        }

        if (!d.IsTeamDefault)
        {
            response.Headers.ETag = ETag(d.Version);
            return TypedResults.Ok(ToDto(d, user, includeBody: true));
        }

        d.IsTeamDefault = false;
        return await SaveNewVersionAsync(db, d, ChangeKinds.ClearedDefault, user, clock, response, ct).ConfigureAwait(false);
    }

    // ------------------------------------------------------------------------------------------------ helpers

    private sealed record Metadata(string Name, string? Description, List<string> Tags, int SchemaVersion, Visibility? Visibility);

    private static Metadata ValidateMetadata(
        string? name, string? description, IReadOnlyList<string>? tags, int? schemaVersion, string? visibility, Dictionary<string, string[]> errors)
    {
        var trimmedName = name?.Trim() ?? string.Empty;
        if (trimmedName.Length == 0)
        {
            errors["name"] = ["Required."];
        }
        else if (trimmedName.Length > ChartmakerDbContext.NameMaxLength)
        {
            errors["name"] = [$"At most {ChartmakerDbContext.NameMaxLength} characters."];
        }

        var trimmedDescription = string.IsNullOrWhiteSpace(description) ? null : description.Trim();
        if (trimmedDescription?.Length > ChartmakerDbContext.DescriptionMaxLength)
        {
            errors["description"] = [$"At most {ChartmakerDbContext.DescriptionMaxLength} characters."];
        }

        var cleanTags = new List<string>();
        foreach (var tag in tags ?? [])
        {
            var t = tag?.Trim();
            if (string.IsNullOrEmpty(t))
            {
                continue;
            }

            if (t.Length > MaxTagLength)
            {
                errors["tags"] = [$"Each tag has at most {MaxTagLength} characters."];
            }
            else if (!cleanTags.Contains(t, StringComparer.OrdinalIgnoreCase))
            {
                cleanTags.Add(t);
            }
        }

        if (cleanTags.Count > MaxTags)
        {
            errors["tags"] = [$"At most {MaxTags} tags."];
        }

        if (schemaVersion is < 1)
        {
            errors["schemaVersion"] = ["Must be ≥ 1."];
        }

        Visibility? vis = null;
        if (visibility is not null)
        {
            if (WireNames.TryParseVisibility(visibility, out var v))
            {
                vis = v;
            }
            else
            {
                errors["visibility"] = ["Use 'private' or 'team'."];
            }
        }

        return new Metadata(trimmedName, trimmedDescription, cleanTags, schemaVersion ?? 1, vis);
    }

    private static IResult? CheckVisibilityChange(DefinitionType type, Visibility target, Visibility current, ICurrentUser user)
    {
        if (target == current)
        {
            return null;
        }

        if (target == Visibility.Team && type == DefinitionType.Preferences)
        {
            return Problem(StatusCodes.Status422UnprocessableEntity, "Cannot share preferences", "User preferences are always private.");
        }

        if (target == Visibility.Team && !user.IsTeamAdmin)
        {
            return Forbidden("Only team admins can publish definitions to the team.");
        }

        return null;
    }

    private static Definition? ReadEnvelope(
        JsonElement envelope, SchemaCatalog schemas, DefinitionValidator validator, ICurrentUser user, DateTime now,
        List<ValidationIssue> issues, HashSet<string> kinds)
    {
        if (envelope.ValueKind != JsonValueKind.Object)
        {
            issues.Add(new ValidationIssue("$", "Each envelope must be a JSON object."));
            return null;
        }

        foreach (var e in schemas.ValidateEnvelope(envelope))
        {
            issues.Add(new ValidationIssue(e.Path, e.Message, "envelopeSchema"));
        }

        if (envelope.TryGetProperty("format", out var format)
            && !(format.ValueKind == JsonValueKind.String && format.GetString() == DefinitionEnvelope.FormatName))
        {
            issues.Add(new ValidationIssue("$.format", $"Expected '{DefinitionEnvelope.FormatName}'."));
        }

        var typeText = GetString(envelope, "type");
        if (!WireNames.TryParseType(typeText, out var type))
        {
            issues.Add(new ValidationIssue("$.type", $"Unknown or missing type '{typeText}'."));
        }

        List<string>? tags = null;
        if (envelope.TryGetProperty("tags", out var tagsElement) && tagsElement.ValueKind == JsonValueKind.Array)
        {
            tags = [.. tagsElement.EnumerateArray().Where(t => t.ValueKind == JsonValueKind.String).Select(t => t.GetString()!)];
        }

        int? schemaVersion = envelope.TryGetProperty("schemaVersion", out var sv) && sv.ValueKind == JsonValueKind.Number && sv.TryGetInt32(out var svi) ? svi : null;
        var metaErrors = new Dictionary<string, string[]>();
        var meta = ValidateMetadata(GetString(envelope, "name"), GetString(envelope, "description"), tags, schemaVersion, null, metaErrors);
        issues.AddRange(metaErrors.SelectMany(kv => kv.Value.Select(m => new ValidationIssue("$." + kv.Key, m))));

        if (!envelope.TryGetProperty("body", out var body))
        {
            issues.Add(new ValidationIssue("$.body", "Required."));
        }

        if (issues.Count > 0)
        {
            return null;
        }

        var check = validator.ValidateBody(type, body, "import", user.Id);
        if (!check.IsValid)
        {
            kinds.Add(check.Rejection!.Kind);
            issues.AddRange(check.Rejection.Issues.Select(i => i with { Path = "$.body" + i.Path.TrimStart('$') }));
            return null;
        }

        return new Definition
        {
            Id = Guid.CreateVersion7(),
            Type = type,
            Name = meta.Name,
            Description = meta.Description,
            Tags = meta.Tags,
            BodyJson = check.CompactJson!,
            SchemaVersion = meta.SchemaVersion,
            OwnerId = user.Id,
            OwnerName = user.DisplayName,
            Visibility = Visibility.Private,
            Version = 1,
            CreatedAt = now,
            UpdatedAt = now,
        };
    }

    private static string? GetString(JsonElement obj, string property) =>
        obj.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static async Task<Definition?> FindVisibleAsync(ChartmakerDbContext db, Guid id, ICurrentUser user, bool tracked, CancellationToken ct)
    {
        var uid = user.Id;
        var q = tracked ? db.Definitions : db.Definitions.AsNoTracking();
        return await q.FirstOrDefaultAsync(d => d.Id == id && (d.Visibility == Visibility.Team || d.OwnerId == uid), ct).ConfigureAwait(false);
    }

    /// <summary>Owners can edit their definitions; team admins can also edit team definitions.</summary>
    internal static bool CanEdit(Definition d, ICurrentUser user) =>
        d.OwnerId == user.Id || (user.IsTeamAdmin && d.Visibility == Visibility.Team);

    private static async Task<IResult> SaveNewVersionAsync(
        ChartmakerDbContext db, Definition d, string changeKind, ICurrentUser user, TimeProvider clock, HttpResponse response, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        d.Version++;
        d.UpdatedAt = now;
        db.DefinitionVersions.Add(Snapshot(d, changeKind, user, now));
        try
        {
            await db.SaveChangesAsync(ct).ConfigureAwait(false);
        }
        catch (DbUpdateConcurrencyException)
        {
            return Conflict(d.Id);
        }
        catch (DbUpdateException)
        {
            // A concurrent writer inserted the same (DefinitionId, Version) snapshot first.
            return Conflict(d.Id);
        }

        response.Headers.ETag = ETag(d.Version);
        return TypedResults.Ok(ToDto(d, user, includeBody: true));
    }

    private static DefinitionVersion Snapshot(Definition d, string changeKind, ICurrentUser user, DateTime now) => new()
    {
        DefinitionId = d.Id,
        Version = d.Version,
        Name = d.Name,
        Description = d.Description,
        Tags = [.. d.Tags],
        BodyJson = d.BodyJson,
        SchemaVersion = d.SchemaVersion,
        Visibility = d.Visibility,
        ChangeKind = changeKind,
        ChangedBy = user.Id,
        ChangedByName = user.DisplayName,
        ChangedAt = now,
    };

    private static IResult CreatedResult(Definition d, ICurrentUser user) =>
        new CreatedWithETag($"/api/definitions/{d.Id}", ETag(d.Version), ToDto(d, user, includeBody: true));

    internal static DefinitionDto ToDto(Definition d, ICurrentUser user, bool includeBody) => new(
        d.Id, d.Type, d.Name, d.Description, d.Tags, d.SchemaVersion, d.OwnerId, d.OwnerName, d.Visibility, d.IsTeamDefault, d.Version,
        d.CreatedAt, d.UpdatedAt, CanEdit(d, user), includeBody ? ParseBody(d.BodyJson) : null);

    private static DefinitionVersionDto ToVersionDto(DefinitionVersion v, bool includeBody) => new(
        v.Version, v.Name, v.Description, v.Tags, v.SchemaVersion, v.Visibility, v.ChangeKind, v.ChangedBy, v.ChangedByName, v.ChangedAt,
        includeBody ? ParseBody(v.BodyJson) : null);

    private static JsonElement ParseBody(string json)
    {
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.Clone();
    }

    internal static string ETag(int version) => string.Create(CultureInfo.InvariantCulture, $"\"{version}\"");

    /// <summary>
    /// Optimistic concurrency: <c>If-Match</c> (ETag) wins; otherwise the body's <c>version</c>. Mismatch → 412 / 409;
    /// neither supplied when <paramref name="required"/> → 428.
    /// </summary>
    internal static IResult? CheckPrecondition(HttpRequest request, int? bodyVersion, int current, bool required)
    {
        var ifMatch = request.Headers.IfMatch.Where(v => v is not null).SelectMany(v => v!.Split(',')).Select(t => t.Trim()).Where(t => t.Length > 0).ToList();
        if (ifMatch.Count > 0)
        {
            if (ifMatch.Any(t => t == "*" || ParseETag(t) == current))
            {
                return null;
            }

            return Problem(StatusCodes.Status412PreconditionFailed, "Version mismatch",
                $"If-Match does not match the current version {current}; reload and retry.", new Dictionary<string, object?> { ["currentVersion"] = current });
        }

        if (bodyVersion is { } v)
        {
            return v == current
                ? null
                : Problem(StatusCodes.Status409Conflict, "Version conflict", $"You edited version {v} but the current version is {current}; reload and retry.",
                    new Dictionary<string, object?> { ["currentVersion"] = current });
        }

        return required
            ? Problem(StatusCodes.Status428PreconditionRequired, "Version required", "Send If-Match: \"<version>\" or the 'version' field to update a definition.")
            : null;
    }

    private static int? ParseETag(string tag)
    {
        var t = tag.StartsWith("W/", StringComparison.Ordinal) ? tag[2..] : tag;
        t = t.Trim('"');
        return int.TryParse(t, NumberStyles.None, CultureInfo.InvariantCulture, out var v) ? v : null;
    }

    private static string EscapeLike(string value) =>
        value.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal);

    private static string Truncate(string value, int max) => value.Length <= max ? value : value[..max];

    internal static string Slug(string name)
    {
        var sb = new StringBuilder();
        foreach (var c in name.ToLowerInvariant())
        {
            if (char.IsAsciiLetterOrDigit(c))
            {
                sb.Append(c);
            }
            else if (sb.Length > 0 && sb[^1] != '-')
            {
                sb.Append('-');
            }
        }

        var slug = sb.ToString().Trim('-');
        return slug.Length == 0 ? "definition" : Truncate(slug, 60);
    }

    private static IResult NotFound(Guid id) => Problem(StatusCodes.Status404NotFound, "Definition not found", $"No definition {id} is visible to you.");

    private static IResult Forbidden(string detail) => Problem(StatusCodes.Status403Forbidden, "Forbidden", detail);

    private static IResult Conflict(Guid id) =>
        Problem(StatusCodes.Status409Conflict, "Version conflict", $"Definition {id} was changed by someone else; reload and retry.");

    private static IResult Rejected(BodyRejection r) =>
        Problem(r.Status, r.Title, r.Detail, new Dictionary<string, object?> { ["kind"] = r.Kind, ["errors"] = r.Issues });

    private static IResult Problem(int status, string title, string detail, IDictionary<string, object?>? extensions = null) =>
        TypedResults.Problem(detail: detail, statusCode: status, title: title, extensions: extensions);

    /// <summary>201 Created with Location and ETag headers.</summary>
    private sealed class CreatedWithETag(string location, string etag, DefinitionDto value) : IResult
    {
        public Task ExecuteAsync(HttpContext httpContext)
        {
            httpContext.Response.Headers.ETag = etag;
            return TypedResults.Created(location, value).ExecuteAsync(httpContext);
        }
    }
}
