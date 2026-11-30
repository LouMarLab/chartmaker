using System.Collections.Frozen;
using System.Text.Json;

namespace Chartmaker.Api.Domain;

/// <summary>
/// The kinds of definition the backend stores. The wire (and database) form is the camelCase name, e.g.
/// <c>filterSet</c>, which is also the schema file name stem (<c>filterSet.schema.json</c>).
/// </summary>
public enum DefinitionType
{
    Chart,
    Template,
    Dashboard,
    Report,
    FilterSet,
    CheckProfile,
    Scenario,
    TeamMaster,
    Preferences,
    Theme,
    Style,
}

/// <summary>Visibility of a definition: private to its owner, or visible to every authenticated team member.</summary>
public enum Visibility
{
    Private,
    Team,
}

/// <summary>Conversions between enum values and their camelCase wire names.</summary>
public static class WireNames
{
    private static readonly FrozenDictionary<string, DefinitionType> TypesByName =
        Enum.GetValues<DefinitionType>().ToFrozenDictionary(ToWire, t => t, StringComparer.OrdinalIgnoreCase);

    private static readonly FrozenDictionary<string, Visibility> VisibilityByName =
        Enum.GetValues<Visibility>().ToFrozenDictionary(ToWire, v => v, StringComparer.OrdinalIgnoreCase);

    /// <summary>All definition types in declaration order.</summary>
    public static IReadOnlyList<DefinitionType> AllTypes { get; } = Enum.GetValues<DefinitionType>();

    public static string ToWire(this DefinitionType type) => JsonNamingPolicy.CamelCase.ConvertName(type.ToString());

    public static string ToWire(this Visibility visibility) => JsonNamingPolicy.CamelCase.ConvertName(visibility.ToString());

    public static bool TryParseType(string? value, out DefinitionType type)
    {
        type = default;
        return value is not null && TypesByName.TryGetValue(value.Trim(), out type);
    }

    public static bool TryParseVisibility(string? value, out Visibility visibility)
    {
        visibility = default;
        return value is not null && VisibilityByName.TryGetValue(value.Trim(), out visibility);
    }

    public static DefinitionType ParseType(string value) =>
        TryParseType(value, out var t) ? t : throw new FormatException($"Unknown definition type '{value}'.");

    public static Visibility ParseVisibility(string value) =>
        TryParseVisibility(value, out var v) ? v : throw new FormatException($"Unknown visibility '{value}'.");
}
