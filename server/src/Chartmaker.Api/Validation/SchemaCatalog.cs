using System.Text.Json;
using Chartmaker.Api.Domain;
using Json.Schema;

namespace Chartmaker.Api.Validation;

/// <summary>Configuration section <c>Schemas</c>.</summary>
public sealed class SchemaOptions
{
    public const string SectionName = "Schemas";

    /// <summary>
    /// Directory with <c>&lt;type&gt;.schema.json</c> files and <c>definition-envelope.schema.json</c>. Relative paths are
    /// resolved against the content root. Unset: <c>&lt;app&gt;/schemas</c> (copied at build time from
    /// <c>packages/contracts/schemas</c>), else the nearest <c>packages/contracts/schemas</c> above the content root.
    /// </summary>
    public string? Path { get; set; }

    /// <summary>Fail startup when a definition type has no schema (recommended for production once contracts ship them).</summary>
    public bool RequireAll { get; set; }
}

/// <summary>One schema violation (instance location + message).</summary>
public sealed record SchemaError(string Path, string Message);

/// <summary>
/// JSON Schemas for definition bodies, loaded once at startup from the contracts schema directory. Supports draft-07
/// and draft 2020-12 (per the file's <c>$schema</c>) and cross-file <c>$ref</c>s within the directory.
/// A type without a schema is validated by envelope checks, size limits and the row-data heuristic only.
/// </summary>
public sealed partial class SchemaCatalog
{
    public const string EnvelopeFileName = "definition-envelope.schema.json";
    private const int MaxReportedErrors = 50;
    private static readonly Uri SyntheticBase = new("https://chartmaker.local/schemas/");

    private readonly Dictionary<DefinitionType, JsonSchema> _schemas;

    private SchemaCatalog(string? directory, Dictionary<DefinitionType, JsonSchema> schemas, JsonSchema? envelope)
    {
        Directory = directory;
        _schemas = schemas;
        Envelope = envelope;
    }

    /// <summary>The directory the schemas were loaded from (null when none was found).</summary>
    public string? Directory { get; }

    public JsonSchema? Envelope { get; }

    public IReadOnlyCollection<DefinitionType> LoadedTypes => _schemas.Keys;

    public IReadOnlyList<DefinitionType> MissingTypes => WireNames.AllTypes.Where(t => !_schemas.ContainsKey(t)).ToList();

    public bool HasSchema(DefinitionType type) => _schemas.ContainsKey(type);

    /// <summary>Validates <paramref name="body"/> against the type's schema; empty when valid or when no schema exists.</summary>
    public IReadOnlyList<SchemaError> Validate(DefinitionType type, JsonElement body) =>
        _schemas.TryGetValue(type, out var schema) ? Evaluate(schema, body) : [];

    /// <summary>Validates an import envelope; empty when valid or when no envelope schema exists.</summary>
    public IReadOnlyList<SchemaError> ValidateEnvelope(JsonElement envelope) => Envelope is null ? [] : Evaluate(Envelope, envelope);

    private static List<SchemaError> Evaluate(JsonSchema schema, JsonElement instance)
    {
        var result = schema.Evaluate(instance, new EvaluationOptions { OutputFormat = OutputFormat.List });
        if (result.IsValid)
        {
            return [];
        }

        var errors = new List<SchemaError>();
        foreach (var detail in result.Details ?? [])
        {
            if (detail.Errors is null)
            {
                continue;
            }

            foreach (var (keyword, message) in detail.Errors)
            {
                errors.Add(new SchemaError(PointerToPath(detail.InstanceLocation.ToString()), $"{keyword}: {message}"));
                if (errors.Count >= MaxReportedErrors)
                {
                    return errors;
                }
            }
        }

        if (errors.Count == 0 && result.Errors is not null)
        {
            errors.AddRange(result.Errors.Select(e => new SchemaError("$", $"{e.Key}: {e.Value}")));
        }

        if (errors.Count == 0)
        {
            errors.Add(new SchemaError("$", "The body does not match the schema."));
        }

        return errors;
    }

    /// <summary>JSON Pointer (<c>/a/0/b</c>) → JSONPath-like (<c>$.a[0].b</c>) for readable messages.</summary>
    internal static string PointerToPath(string pointer)
    {
        if (string.IsNullOrEmpty(pointer) || pointer == "#" || pointer == "/")
        {
            return "$";
        }

        var parts = pointer.TrimStart('#').Split('/', StringSplitOptions.RemoveEmptyEntries);
        var path = "$";
        foreach (var raw in parts)
        {
            var part = raw.Replace("~1", "/", StringComparison.Ordinal).Replace("~0", "~", StringComparison.Ordinal);
            path += part.All(char.IsAsciiDigit) ? $"[{part}]" : $".{part}";
        }

        return path;
    }

    /// <summary>Loads the catalog; logs a warning for each type without a schema.</summary>
    public static SchemaCatalog Load(SchemaOptions options, string contentRoot, ILogger logger)
    {
        ArgumentNullException.ThrowIfNull(options);
        var directory = ResolveDirectory(options.Path, contentRoot);
        var schemas = new Dictionary<DefinitionType, JsonSchema>();
        JsonSchema? envelope = null;

        if (directory is null)
        {
            LogNoDirectory(logger, options.Path ?? "(default)");
        }
        else
        {
            var built = BuildAll(directory, logger);
            foreach (var (fileName, schema) in built)
            {
                if (string.Equals(fileName, EnvelopeFileName, StringComparison.OrdinalIgnoreCase))
                {
                    envelope = schema;
                }
                else if (fileName.EndsWith(".schema.json", StringComparison.OrdinalIgnoreCase)
                    && WireNames.TryParseType(fileName[..^".schema.json".Length], out var type))
                {
                    schemas[type] = schema;
                }
            }

            LogLoaded(logger, schemas.Count, directory);
        }

        var catalog = new SchemaCatalog(directory, schemas, envelope);
        foreach (var missing in catalog.MissingTypes)
        {
            LogMissing(logger, missing.ToWire());
        }

        if (envelope is null)
        {
            LogMissing(logger, "definition-envelope");
        }

        if (options.RequireAll && catalog.MissingTypes.Count > 0)
        {
            throw new InvalidOperationException(
                $"Schemas:RequireAll is true but these definition types have no schema: {string.Join(", ", catalog.MissingTypes.Select(t => t.ToWire()))}.");
        }

        return catalog;
    }

    internal static string? ResolveDirectory(string? configured, string contentRoot)
    {
        if (!string.IsNullOrWhiteSpace(configured))
        {
            var full = System.IO.Path.GetFullPath(System.IO.Path.IsPathRooted(configured) ? configured : System.IO.Path.Combine(contentRoot, configured));
            return System.IO.Directory.Exists(full) ? full : null;
        }

        var copied = System.IO.Path.Combine(AppContext.BaseDirectory, "schemas");
        if (System.IO.Directory.Exists(copied) && System.IO.Directory.EnumerateFiles(copied, "*.json").Any())
        {
            return copied;
        }

        for (var dir = new DirectoryInfo(contentRoot); dir is not null; dir = dir.Parent)
        {
            var candidate = System.IO.Path.Combine(dir.FullName, "packages", "contracts", "schemas");
            if (System.IO.Directory.Exists(candidate))
            {
                return candidate;
            }
        }

        return null;
    }

    /// <summary>
    /// Builds every <c>*.json</c> in the directory into one registry so cross-file <c>$ref</c>s resolve. Files whose
    /// references are not yet registered are retried until no further progress is made.
    /// </summary>
    private static List<(string FileName, JsonSchema Schema)> BuildAll(string directory, ILogger logger)
    {
        var buildOptions = new BuildOptions { SchemaRegistry = new SchemaRegistry() };
        var pending = System.IO.Directory.EnumerateFiles(directory, "*.json").Order(StringComparer.Ordinal).ToList();
        var built = new List<(string, JsonSchema)>();
        var lastErrors = new Dictionary<string, string>(StringComparer.Ordinal);

        while (pending.Count > 0)
        {
            var progress = false;
            foreach (var file in pending.ToList())
            {
                try
                {
                    // Files without "$id" get a synthetic https base URI so relative cross-file refs
                    // ("common.schema.json#/$defs/x") resolve; file:// base URIs lose the fragment in JsonSchema.Net.
                    var baseUri = new Uri(SyntheticBase, Uri.EscapeDataString(System.IO.Path.GetFileName(file)));
                    var schema = JsonSchema.FromText(File.ReadAllText(file), buildOptions, baseUri);
                    built.Add((System.IO.Path.GetFileName(file), schema));
                    pending.Remove(file);
                    progress = true;
                }
#pragma warning disable CA1031 // Any build failure is reported and retried; one bad file must not stop the API.
                catch (Exception ex)
#pragma warning restore CA1031
                {
                    lastErrors[file] = ex.Message;
                }
            }

            if (!progress)
            {
                break;
            }
        }

        foreach (var file in pending)
        {
            LogBuildFailed(logger, System.IO.Path.GetFileName(file), lastErrors.GetValueOrDefault(file) ?? "unknown error");
        }

        return built;
    }

    [LoggerMessage(EventId = 3000, Level = LogLevel.Information, Message = "Loaded {Count} definition schemas from {Directory}")]
    private static partial void LogLoaded(ILogger logger, int count, string directory);

    [LoggerMessage(EventId = 3001, Level = LogLevel.Warning,
        Message = "No JSON Schema for definition type {Type}: bodies are validated by envelope checks, size limits and the row-data heuristic only")]
    private static partial void LogMissing(ILogger logger, string type);

    [LoggerMessage(EventId = 3002, Level = LogLevel.Warning, Message = "Schema directory not found (Schemas:Path = {Configured}); no body schemas loaded")]
    private static partial void LogNoDirectory(ILogger logger, string configured);

    [LoggerMessage(EventId = 3003, Level = LogLevel.Error, Message = "Schema file {File} could not be built: {Error}")]
    private static partial void LogBuildFailed(ILogger logger, string file, string error);
}
