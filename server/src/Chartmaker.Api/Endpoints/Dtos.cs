using System.Text.Json;
using Chartmaker.Api.Domain;

namespace Chartmaker.Api.Endpoints;

/// <summary>Body of <c>POST /api/definitions</c> and <c>PUT /api/definitions/{id}</c>.</summary>
public sealed record DefinitionWriteRequest
{
    /// <summary>Definition type (camelCase): chart, template, dashboard, report, filterSet, checkProfile, scenario, teamMaster, preferences, theme, style. Immutable after creation.</summary>
    public string? Type { get; init; }

    public string? Name { get; init; }

    public string? Description { get; init; }

    public IReadOnlyList<string>? Tags { get; init; }

    /// <summary>The definition itself (a JSON object), validated against <c>&lt;type&gt;.schema.json</c>.</summary>
    public JsonElement? Body { get; init; }

    /// <summary>Version of the body's contract schema (default 1).</summary>
    public int? SchemaVersion { get; init; }

    /// <summary><c>private</c> (default) or <c>team</c> (team admins only).</summary>
    public string? Visibility { get; init; }

    /// <summary>PUT only: the version being replaced (alternative to the <c>If-Match</c> header).</summary>
    public int? Version { get; init; }
}

/// <summary>Body of <c>POST /api/definitions/{id}/duplicate</c> (optional).</summary>
public sealed record DuplicateRequest(string? Name);

/// <summary>A definition as returned by the API. <see cref="Body"/> is omitted in list results unless <c>includeBody=true</c>.</summary>
public sealed record DefinitionDto(
    Guid Id,
    DefinitionType Type,
    string Name,
    string? Description,
    IReadOnlyList<string> Tags,
    int SchemaVersion,
    string OwnerId,
    string OwnerName,
    Visibility Visibility,
    bool IsTeamDefault,
    int Version,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    bool CanEdit,
    JsonElement? Body);

/// <summary>A page of results.</summary>
public sealed record PagedResult<T>(IReadOnlyList<T> Items, int Page, int PageSize, int Total);

/// <summary>An entry of a definition's version history (body only when a single version is requested).</summary>
public sealed record DefinitionVersionDto(
    int Version,
    string Name,
    string? Description,
    IReadOnlyList<string> Tags,
    int SchemaVersion,
    Visibility Visibility,
    string ChangeKind,
    string ChangedBy,
    string ChangedByName,
    DateTime ChangedAt,
    JsonElement? Body);

/// <summary>Result of <c>POST /api/definitions/import</c>.</summary>
public sealed record ImportResult(IReadOnlyList<DefinitionDto> Items);

/// <summary><c>GET /api/me</c>.</summary>
public sealed record MeDto(string Id, string DisplayName, string? Email, bool IsTeamAdmin, IReadOnlyList<string> Roles, string? AuthenticationType);

/// <summary><c>GET /api/definition-types</c>: what the server accepts per type.</summary>
public sealed record DefinitionTypeInfo(DefinitionType Type, long MaxBodyBytes, bool HasSchema, bool CanBeTeamDefault);

/// <summary>
/// Export/import file format (<c>*.chartmaker.json</c>). <c>format</c> is always <c>chartmaker.definition</c>.
/// On import only <c>type</c>, <c>name</c> and <c>body</c> are required.
/// </summary>
public sealed record DefinitionEnvelope(
    string Format,
    int FormatVersion,
    DefinitionType Type,
    string Name,
    string? Description,
    IReadOnlyList<string> Tags,
    int SchemaVersion,
    JsonElement Body,
    DateTime ExportedAt,
    string ExportedBy,
    EnvelopeSource Source)
{
    public const string FormatName = "chartmaker.definition";
    public const string BundleFormatName = "chartmaker.definitions";
    public const int CurrentFormatVersion = 1;
}

/// <summary>Where an exported definition came from.</summary>
public sealed record EnvelopeSource(Guid Id, int Version, string OwnerId);
