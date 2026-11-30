namespace Chartmaker.Api.Domain;

/// <summary>
/// A stored definition (chart, template, dashboard …). The body is opaque JSON validated against the contract's
/// JSON Schema for <see cref="Type"/>; it never contains data rows (see <c>RowDataGuard</c>).
/// </summary>
public sealed class Definition
{
    public Guid Id { get; set; }

    public DefinitionType Type { get; set; }

    public string Name { get; set; } = string.Empty;

    public string? Description { get; set; }

    public List<string> Tags { get; set; } = [];

    /// <summary>Compact JSON text of the definition body (always a JSON object).</summary>
    public string BodyJson { get; set; } = "{}";

    /// <summary>Version of the body's contract schema, supplied by the client (for client-side migrations).</summary>
    public int SchemaVersion { get; set; } = 1;

    public string OwnerId { get; set; } = string.Empty;

    public string OwnerName { get; set; } = string.Empty;

    public Visibility Visibility { get; set; } = Visibility.Private;

    /// <summary>True for the team-wide default of its type (check profiles, templates). Set by team admins only.</summary>
    public bool IsTeamDefault { get; set; }

    /// <summary>Monotonic version; used as the optimistic-concurrency token and exposed as the ETag.</summary>
    public int Version { get; set; } = 1;

    public DateTime CreatedAt { get; set; }

    public DateTime UpdatedAt { get; set; }

    /// <summary>Soft-delete marker; deleted definitions are hidden by a global query filter.</summary>
    public DateTime? DeletedAt { get; set; }

    public List<DefinitionVersion> Versions { get; set; } = [];
}

/// <summary>An immutable snapshot of a definition, written every time <see cref="Definition.Version"/> changes.</summary>
public sealed class DefinitionVersion
{
    public Guid DefinitionId { get; set; }

    public int Version { get; set; }

    public string Name { get; set; } = string.Empty;

    public string? Description { get; set; }

    public List<string> Tags { get; set; } = [];

    public string BodyJson { get; set; } = "{}";

    public int SchemaVersion { get; set; } = 1;

    public Visibility Visibility { get; set; }

    /// <summary>What produced this version: created, updated, restored, duplicated, imported, published …</summary>
    public string ChangeKind { get; set; } = ChangeKinds.Created;

    public string ChangedBy { get; set; } = string.Empty;

    public string ChangedByName { get; set; } = string.Empty;

    public DateTime ChangedAt { get; set; }
}

/// <summary>Values of <see cref="DefinitionVersion.ChangeKind"/>.</summary>
public static class ChangeKinds
{
    public const string Created = "created";
    public const string Updated = "updated";
    public const string Duplicated = "duplicated";
    public const string Imported = "imported";
    public const string Published = "published";
    public const string Unpublished = "unpublished";
    public const string SetDefault = "setDefault";
    public const string ClearedDefault = "clearedDefault";

    public static string Restored(int fromVersion) => $"restored:{fromVersion}";
}
