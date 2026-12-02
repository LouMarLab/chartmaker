using System.Text;
using System.Text.Json;
using Chartmaker.Api.Domain;
using Microsoft.Extensions.Options;

namespace Chartmaker.Api.Validation;

/// <summary>One problem with a submitted definition, returned in the <c>errors</c> extension of a problem response.</summary>
public sealed record ValidationIssue(string Path, string Message, string? Rule = null);

/// <summary>A rejected body: HTTP status, problem kind (<c>body</c>, <c>size</c>, <c>rowData</c>, <c>picture</c>, <c>schema</c>) and issues.</summary>
public sealed record BodyRejection(int Status, string Kind, string Title, string Detail, IReadOnlyList<ValidationIssue> Issues);

/// <summary>Outcome of <see cref="DefinitionValidator.ValidateBody"/>: either the compact JSON to store, or a rejection.</summary>
public sealed record BodyValidationResult(string? CompactJson, long SizeBytes, BodyRejection? Rejection)
{
    public bool IsValid => Rejection is null;
}

/// <summary>
/// Validates a definition body: must be a JSON object, within the per-type size limit, must not look like row data
/// (<see cref="RowDataGuard"/>, rejections are logged without body content), must not embed a picture
/// (<see cref="PictureGuard"/>: pictures stay in the browser tab) and must match the type's JSON Schema.
/// </summary>
public sealed partial class DefinitionValidator(
    SchemaCatalog schemas,
    IOptionsMonitor<DefinitionLimitsOptions> limits,
    ILogger<DefinitionValidator> logger)
{
    public const string KindBody = "body";
    public const string KindSize = "size";
    public const string KindRowData = "rowData";
    public const string KindPicture = "picture";
    public const string KindSchema = "schema";

    /// <param name="type">Definition type (selects size limit and schema).</param>
    /// <param name="body">The body as received.</param>
    /// <param name="operation">For logs: create, update, import, restore …</param>
    /// <param name="userId">For logs: who sent it.</param>
    /// <param name="validateSchema">False skips the JSON Schema step (restoring historical versions).</param>
    public BodyValidationResult ValidateBody(DefinitionType type, JsonElement body, string operation, string userId, bool validateSchema = true)
    {
        if (body.ValueKind != JsonValueKind.Object)
        {
            return Reject(422, KindBody, "Invalid definition body", "The definition body must be a JSON object.",
                [new ValidationIssue("$", $"Expected an object, got {body.ValueKind}.")]);
        }

        var typeName = type.ToWire();
        var compact = Compact(body);
        var size = Encoding.UTF8.GetByteCount(compact);
        var options = limits.CurrentValue;
        var maxBytes = options.GetMaxBodyBytes(type);
        if (size > maxBytes)
        {
            LogTooLarge(logger, operation, typeName, userId, size, maxBytes);
            return Reject(422, KindSize, "Definition body too large",
                $"The {type.ToWire()} body is {size:N0} bytes; the limit is {maxBytes:N0} bytes. Definitions store settings, never data rows.",
                [new ValidationIssue("$", $"{size} bytes > {maxBytes} bytes", KindSize)]);
        }

        var findings = RowDataGuard.Inspect(body, options.RowData);
        if (findings.Count > 0)
        {
            foreach (var f in findings)
            {
                LogRowData(logger, operation, typeName, userId, f.Rule, f.Path, f.Count, f.Limit, size);
            }

            return Reject(422, KindRowData, "Body looks like row data",
                "Definitions store chart and report settings only; uploaded data must stay in the browser. " + findings[0].Message,
                findings.Select(f => new ValidationIssue(f.Path, f.Message, f.Rule)).ToList());
        }

        var pictures = PictureGuard.Inspect(body);
        if (pictures.Count > 0)
        {
            LogPicture(logger, operation, typeName, userId, pictures[0], pictures.Count);
            return Reject(422, KindPicture, "Body contains a picture",
                "Pictures used as chart fills stay in the browser tab that chose them and are never stored. Save the chart without the picture.",
                pictures.Select(p => new ValidationIssue(p, "Embedded picture: not stored.", PictureGuard.Rule)).ToList());
        }

        if (validateSchema)
        {
            var errors = schemas.Validate(type, body);
            if (errors.Count > 0)
            {
                LogSchemaInvalid(logger, operation, typeName, userId, errors.Count);
                return Reject(422, KindSchema, "Body does not match the schema",
                    $"The {type.ToWire()} body does not match {type.ToWire()}.schema.json ({errors.Count} error(s)).",
                    errors.Select(e => new ValidationIssue(e.Path, e.Message, KindSchema)).ToList());
            }
        }

        return new BodyValidationResult(compact, size, null);
    }

    /// <summary>Re-serialises a JSON element without insignificant whitespace.</summary>
    public static string Compact(JsonElement element)
    {
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream))
        {
            element.WriteTo(writer);
        }

        return Encoding.UTF8.GetString(stream.GetBuffer(), 0, (int)stream.Length);
    }

    private static BodyValidationResult Reject(int status, string kind, string title, string detail, IReadOnlyList<ValidationIssue> issues) =>
        new(null, 0, new BodyRejection(status, kind, title, detail, issues));

    [LoggerMessage(EventId = 4000, Level = LogLevel.Warning,
        Message = "Rejected {Operation} of {DefinitionType} definition by {UserId}: body {SizeBytes} bytes exceeds limit {LimitBytes} bytes")]
    private static partial void LogTooLarge(ILogger logger, string operation, string definitionType, string userId, long sizeBytes, long limitBytes);

    [LoggerMessage(EventId = 4001, Level = LogLevel.Warning,
        Message = "Rejected {Operation} of {DefinitionType} definition by {UserId}: looks like row data (rule {Rule} at {Path}: {Count} > {Limit}; body {SizeBytes} bytes)")]
    private static partial void LogRowData(ILogger logger, string operation, string definitionType, string userId, string rule, string path, int count, int limit, long sizeBytes);

    [LoggerMessage(EventId = 4003, Level = LogLevel.Warning,
        Message = "Rejected {Operation} of {DefinitionType} definition by {UserId}: embedded picture at {Path} ({Count} found)")]
    private static partial void LogPicture(ILogger logger, string operation, string definitionType, string userId, string path, int count);

    [LoggerMessage(EventId = 4002, Level = LogLevel.Information,
        Message = "Rejected {Operation} of {DefinitionType} definition by {UserId}: {ErrorCount} schema error(s)")]
    private static partial void LogSchemaInvalid(ILogger logger, string operation, string definitionType, string userId, int errorCount);
}
