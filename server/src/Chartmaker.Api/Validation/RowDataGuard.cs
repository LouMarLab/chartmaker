using System.Globalization;
using System.Text;
using System.Text.Json;

namespace Chartmaker.Api.Validation;

/// <summary>One reason a body looks like row data. Contains structure only (path, counts), never values.</summary>
/// <param name="Rule">Machine-readable rule id (e.g. <c>homogeneousObjects</c>).</param>
/// <param name="Path">JSONPath-like location (<c>$.panels[3].data</c>).</param>
/// <param name="Count">The measured count that exceeded the threshold.</param>
/// <param name="Limit">The configured threshold.</param>
/// <param name="Message">Human-readable explanation.</param>
public sealed record RowDataFinding(string Rule, string Path, int Count, int Limit, string Message);

/// <summary>
/// Structural heuristic that detects data rows smuggled into a definition body. Definitions describe <i>how</i> to
/// show data (specs, layouts, thresholds, levers); they never need thousands of same-shaped records, long numeric
/// series or raw dataset columns. Pure and deterministic; thresholds come from <see cref="RowDataOptions"/>.
/// </summary>
public static class RowDataGuard
{
    public const string RuleHomogeneousObjects = "homogeneousObjects";
    public const string RuleObjectsPerArray = "objectsPerArray";
    public const string RuleHomogeneousArrays = "homogeneousArrays";
    public const string RuleNumericArray = "numericArray";
    public const string RuleStringArray = "stringArray";
    public const string RuleSameShapeObjects = "sameShapeObjects";
    public const string RuleRecordLikeObjects = "datasetColumns";
    public const string RuleDepth = "depth";

    private const int MaxFindings = 20;

    /// <summary>Inspects <paramref name="root"/> and returns every rule it violates (empty = looks like a definition).</summary>
    public static IReadOnlyList<RowDataFinding> Inspect(JsonElement root, RowDataOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        var state = new State(options);
        Walk(root, "$", 0, state);

        foreach (var (signature, count) in state.ShapeCounts)
        {
            if (count > options.MaxSameShapeObjectsInDocument)
            {
                state.Add(new RowDataFinding(RuleSameShapeObjects, state.ShapeFirstPath[signature], count, options.MaxSameShapeObjectsInDocument,
                    $"{count} objects in the body share the same {signature.Split('\u001F').Length} keys (limit {options.MaxSameShapeObjectsInDocument}); this looks like table rows."));
            }
        }

        if (state.RecordLikeCount > options.MaxRecordLikeObjects)
        {
            state.Add(new RowDataFinding(RuleRecordLikeObjects, state.RecordLikeFirstPath ?? "$", state.RecordLikeCount, options.MaxRecordLikeObjects,
                $"{state.RecordLikeCount} objects carry raw dataset columns (e.g. {string.Join(", ", state.MatchedColumns.Take(5))}) (limit {options.MaxRecordLikeObjects}). Uploaded data must stay in the browser."));
        }

        return state.Findings;
    }

    /// <summary>Lower-cases and strips everything but letters and digits: <c>"Period Actual"</c> → <c>periodactual</c>.</summary>
    internal static string NormalizeKey(string key)
    {
        var sb = new StringBuilder(key.Length);
        foreach (var c in key)
        {
            if (char.IsLetterOrDigit(c))
            {
                sb.Append(char.ToLowerInvariant(c));
            }
        }

        return sb.ToString();
    }

    private static void Walk(JsonElement element, string path, int depth, State state)
    {
        if (state.Findings.Count >= MaxFindings)
        {
            return;
        }

        if (depth > state.Options.MaxDepth)
        {
            if (!state.DepthReported)
            {
                state.DepthReported = true;
                state.Add(new RowDataFinding(RuleDepth, path, depth, state.Options.MaxDepth, $"The body is nested deeper than {state.Options.MaxDepth} levels."));
            }

            return;
        }

        switch (element.ValueKind)
        {
            case JsonValueKind.Object:
                InspectObject(element, path, state);
                foreach (var property in element.EnumerateObject())
                {
                    Walk(property.Value, ChildPath(path, property.Name), depth + 1, state);
                }

                break;

            case JsonValueKind.Array:
                if (InspectArray(element, path, state))
                {
                    var i = 0;
                    foreach (var item in element.EnumerateArray())
                    {
                        Walk(item, string.Create(CultureInfo.InvariantCulture, $"{path}[{i}]"), depth + 1, state);
                        i++;
                    }
                }

                break;

            default:
                break;
        }
    }

    private static void InspectObject(JsonElement obj, string path, State state)
    {
        var options = state.Options;
        var names = new List<string>();
        int suspicious = 0, weekColumns = 0;
        bool hasPlan = false, hasActual = false, hasWeek = false;
        List<string>? matched = null;

        foreach (var property in obj.EnumerateObject())
        {
            names.Add(property.Name);
            var key = NormalizeKey(property.Name);
            if (state.SuspiciousKeys.Contains(key))
            {
                suspicious++;
                (matched ??= []).Add(property.Name);
            }

            hasPlan |= key.Contains("plan", StringComparison.Ordinal);
            hasActual |= key.Contains("actual", StringComparison.Ordinal);
            hasWeek |= key.Contains("week", StringComparison.Ordinal) || key.Contains("period", StringComparison.Ordinal);
            if (IsWeekColumn(key))
            {
                weekColumns++;
            }
        }

        var recordLike = suspicious >= options.MinSuspiciousKeysPerRecord || (hasPlan && hasActual && hasWeek) || weekColumns >= 10;
        if (recordLike)
        {
            state.RecordLikeCount++;
            state.RecordLikeFirstPath ??= path;
            foreach (var name in matched ?? [weekColumns >= 10 ? "Week 1…Week N" : "planned/actual/week"])
            {
                if (state.MatchedColumns.Count < 10)
                {
                    state.MatchedColumns.Add(name);
                }
            }
        }

        if (names.Count >= options.MinKeysForShapeCount)
        {
            names.Sort(StringComparer.Ordinal);
            var signature = string.Join('\u001F', names);
            state.ShapeCounts[signature] = state.ShapeCounts.GetValueOrDefault(signature) + 1;
            state.ShapeFirstPath.TryAdd(signature, path);
        }
    }

    /// <summary>Applies the per-array rules. Returns false when the array was flagged (no need to descend).</summary>
    private static bool InspectArray(JsonElement array, string path, State state)
    {
        var options = state.Options;
        var length = array.GetArrayLength();
        var smallestLimit = new[]
        {
            options.MaxHomogeneousObjects, options.MaxObjectsPerArray, options.MaxHomogeneousArrays,
            options.MaxNumericArrayLength, options.MaxStringArrayLength,
        }.Min();
        if (length <= smallestLimit)
        {
            return true; // too short to break any per-array rule
        }

        int numbers = 0, strings = 0, objects = 0;
        var objectShapes = new Dictionary<string, int>(StringComparer.Ordinal);
        var arrayLengths = new Dictionary<int, int>();
        foreach (var item in array.EnumerateArray())
        {
            switch (item.ValueKind)
            {
                case JsonValueKind.Number:
                    numbers++;
                    break;
                case JsonValueKind.String:
                    strings++;
                    break;
                case JsonValueKind.Object:
                    objects++;
                    var keys = item.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal);
                    var signature = string.Join('\u001F', keys);
                    objectShapes[signature] = objectShapes.GetValueOrDefault(signature) + 1;
                    break;
                case JsonValueKind.Array:
                    var len = item.GetArrayLength();
                    arrayLengths[len] = arrayLengths.GetValueOrDefault(len) + 1;
                    break;
                default:
                    break;
            }
        }

        var flagged = false;
        var maxShape = objectShapes.Count == 0 ? 0 : objectShapes.Values.Max();
        if (maxShape > options.MaxHomogeneousObjects)
        {
            flagged = true;
            state.Add(new RowDataFinding(RuleHomogeneousObjects, path, maxShape, options.MaxHomogeneousObjects,
                $"Array at {path} holds {maxShape} objects with the same keys (limit {options.MaxHomogeneousObjects}); this looks like table rows."));
        }
        else if (objects > options.MaxObjectsPerArray)
        {
            flagged = true;
            state.Add(new RowDataFinding(RuleObjectsPerArray, path, objects, options.MaxObjectsPerArray,
                $"Array at {path} holds {objects} objects (limit {options.MaxObjectsPerArray}); this looks like table rows."));
        }

        var maxRows = arrayLengths.Count == 0 ? 0 : arrayLengths.Where(kv => kv.Key >= 2).Select(kv => kv.Value).DefaultIfEmpty(0).Max();
        if (maxRows > options.MaxHomogeneousArrays)
        {
            flagged = true;
            state.Add(new RowDataFinding(RuleHomogeneousArrays, path, maxRows, options.MaxHomogeneousArrays,
                $"Array at {path} holds {maxRows} equally long arrays (limit {options.MaxHomogeneousArrays}); this looks like table rows."));
        }

        if (numbers > options.MaxNumericArrayLength)
        {
            flagged = true;
            state.Add(new RowDataFinding(RuleNumericArray, path, numbers, options.MaxNumericArrayLength,
                $"Array at {path} holds {numbers} numbers (limit {options.MaxNumericArrayLength}); this looks like a data column."));
        }

        if (strings > options.MaxStringArrayLength)
        {
            flagged = true;
            state.Add(new RowDataFinding(RuleStringArray, path, strings, options.MaxStringArrayLength,
                $"Array at {path} holds {strings} strings (limit {options.MaxStringArrayLength}); this looks like a data column."));
        }

        return !flagged;
    }

    private static bool IsWeekColumn(string key)
    {
        // week12, wk12, w12
        var digitsStart = key.StartsWith("week", StringComparison.Ordinal) ? 4
            : key.StartsWith("wk", StringComparison.Ordinal) ? 2
            : key.StartsWith('w') ? 1 : -1;
        if (digitsStart < 0 || key.Length == digitsStart || key.Length - digitsStart > 2)
        {
            return false;
        }

        for (var i = digitsStart; i < key.Length; i++)
        {
            if (!char.IsAsciiDigit(key[i]))
            {
                return false;
            }
        }

        return true;
    }

    private static string ChildPath(string parent, string name)
    {
        var simple = name.Length > 0 && (char.IsAsciiLetter(name[0]) || name[0] == '_') && name.All(c => char.IsAsciiLetterOrDigit(c) || c == '_');
        return simple ? $"{parent}.{name}" : $"{parent}['{name.Replace("'", "\\'", StringComparison.Ordinal)}']";
    }

    private sealed class State(RowDataOptions options)
    {
        public RowDataOptions Options { get; } = options;

        public HashSet<string> SuspiciousKeys { get; } = options.EffectiveSuspiciousKeys.Select(NormalizeKey).Where(k => k.Length > 0).ToHashSet(StringComparer.Ordinal);

        public List<RowDataFinding> Findings { get; } = [];

        public Dictionary<string, int> ShapeCounts { get; } = new(StringComparer.Ordinal);

        public Dictionary<string, string> ShapeFirstPath { get; } = new(StringComparer.Ordinal);

        public int RecordLikeCount { get; set; }

        public string? RecordLikeFirstPath { get; set; }

        public SortedSet<string> MatchedColumns { get; } = new(StringComparer.Ordinal);

        public bool DepthReported { get; set; }

        public void Add(RowDataFinding finding)
        {
            if (Findings.Count < MaxFindings)
            {
                Findings.Add(finding);
            }
        }
    }
}
