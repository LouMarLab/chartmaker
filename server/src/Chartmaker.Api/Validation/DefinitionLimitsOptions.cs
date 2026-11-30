using Chartmaker.Api.Domain;

namespace Chartmaker.Api.Validation;

/// <summary>Configuration section <c>Definitions</c>: size limits and row-data heuristic thresholds.</summary>
public sealed class DefinitionLimitsOptions
{
    public const string SectionName = "Definitions";

    /// <summary>Default maximum size of a body (compact UTF-8 JSON) in bytes: 512 KB.</summary>
    public long MaxBodyBytes { get; set; } = 512 * 1024;

    /// <summary>Per-type overrides of <see cref="MaxBodyBytes"/> keyed by wire type name. Defaults: 2 MB for dashboard, report, template.</summary>
    public Dictionary<string, long>? MaxBodyBytesByType { get; set; }

    /// <summary>Maximum number of envelopes in one import request.</summary>
    public int MaxImportItems { get; set; } = 100;

    /// <summary>Types that a team admin may mark as the team default.</summary>
    public string[]? TeamDefaultTypes { get; set; }

    public RowDataOptions RowData { get; set; } = new();

    internal static readonly IReadOnlyDictionary<string, long> DefaultLargeTypes = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase)
    {
        ["dashboard"] = 2 * 1024 * 1024,
        ["report"] = 2 * 1024 * 1024,
        ["template"] = 2 * 1024 * 1024,
    };

    public long GetMaxBodyBytes(DefinitionType type)
    {
        var name = type.ToWire();
        if (MaxBodyBytesByType is not null)
        {
            foreach (var (key, value) in MaxBodyBytesByType)
            {
                if (string.Equals(key, name, StringComparison.OrdinalIgnoreCase))
                {
                    return value;
                }
            }
        }

        return DefaultLargeTypes.TryGetValue(name, out var large) ? large : MaxBodyBytes;
    }

    public bool CanBeTeamDefault(DefinitionType type)
    {
        var allowed = TeamDefaultTypes ?? ["checkProfile", "template"];
        return allowed.Any(a => WireNames.TryParseType(a, out var t) && t == type);
    }
}

/// <summary>
/// Thresholds of the structural row-data heuristic (<see cref="RowDataGuard"/>). A definition describes how to
/// show data; it never needs thousands of same-shaped records, long numeric series or raw dataset columns.
/// </summary>
public sealed class RowDataOptions
{
    /// <summary>Reject an array holding more than this many objects with an identical key set.</summary>
    public int MaxHomogeneousObjects { get; set; } = 500;

    /// <summary>Reject an array holding more than this many objects of any shape.</summary>
    public int MaxObjectsPerArray { get; set; } = 1000;

    /// <summary>Reject an array holding more than this many arrays of equal length (rows as arrays).</summary>
    public int MaxHomogeneousArrays { get; set; } = 500;

    /// <summary>Reject an array holding more than this many numbers.</summary>
    public int MaxNumericArrayLength { get; set; } = 5000;

    /// <summary>Reject an array holding more than this many strings (column-oriented text data).</summary>
    public int MaxStringArrayLength { get; set; } = 5000;

    /// <summary>
    /// Reject when the whole body holds more than this many objects (with ≥ <see cref="MinKeysForShapeCount"/> keys)
    /// sharing one key set, even when split across many arrays.
    /// </summary>
    public int MaxSameShapeObjectsInDocument { get; set; } = 2500;

    public int MinKeysForShapeCount { get; set; } = 4;

    /// <summary>Reject when more than this many objects look like dataset records (see <see cref="SuspiciousKeys"/>).</summary>
    public int MaxRecordLikeObjects { get; set; } = 50;

    /// <summary>An object is record-like when it has at least this many <see cref="SuspiciousKeys"/> …</summary>
    public int MinSuspiciousKeysPerRecord { get; set; } = 2;

    /// <summary>
    /// Raw dataset column names (P6 query exports, PSR extract, PvA workbook). Compared case-insensitively ignoring
    /// spaces, underscores and punctuation. Unset = built-in list.
    /// </summary>
    public string[]? SuspiciousKeys { get; set; }

    /// <summary>Maximum JSON nesting depth.</summary>
    public int MaxDepth { get; set; } = 64;

    internal static readonly string[] DefaultSuspiciousKeys =
    [
        // P6 Query2 / P6_Data (resource assignments)
        "taskrsrc_id", "task_id", "rsrc_id", "proj_id", "proj_short_name", "task_code", "task_name", "target_qty",
        "act_reg_qty", "act_ot_qty", "remain_qty", "total_float_hr_cnt", "week_hr_cnt", "last_recalc_date",
        "Activity ID", "Activity Name", "Activity Type", "Budget Hrs", "Actual Hrs", "Remaining Hrs",
        "Planned Start", "Planned Finish", "Actual Start", "Actual Finish", "Remaining Start", "Remaining Finish",
        "Early Start", "Early Finish", "Late Finish", "Total Float Hrs", "Calendar Hrs/Week", "Resource ID",
        // P6 Query3 / P6_History
        "Period Name", "Period Start", "Period End", "Activities Worked", "Project Group",
        // PSR Raw Data (Parsed)
        "Report Week", "Report Date", "Ship Name", "Category No", "Group No", "Class Basis",
        "Overall Actual", "Overall Progress", "Overall Prod %", "Period Actual", "Period Progress", "Period Prod %",
    ];

    internal IReadOnlyList<string> EffectiveSuspiciousKeys => SuspiciousKeys ?? DefaultSuspiciousKeys;
}
