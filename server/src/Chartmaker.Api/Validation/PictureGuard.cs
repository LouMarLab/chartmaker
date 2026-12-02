using System.Text.Json;

namespace Chartmaker.Api.Validation;

/// <summary>
/// Picture fills stay in the browser tab that chose them (product owner, 2026-12-02; assumption A-150): a stored
/// definition may hold a picture fill's settings and its tab-local <c>ref</c>, never the picture. Finds picture fills
/// that carry <c>src</c> and any <c>data:image/…</c> string. Findings carry paths only, never the data.
/// </summary>
public static class PictureGuard
{
    public const string Rule = "embeddedPicture";
    private const int MaxFindings = 20;
    private const int MaxDepth = 64;

    /// <summary>Paths of embedded pictures in <paramref name="root"/> (empty = none).</summary>
    public static IReadOnlyList<string> Inspect(JsonElement root)
    {
        var found = new List<string>();
        Walk(root, "$", 0, found);
        return found;
    }

    private static void Walk(JsonElement e, string path, int depth, List<string> found)
    {
        if (found.Count >= MaxFindings || depth > MaxDepth) return;
        switch (e.ValueKind)
        {
            case JsonValueKind.String:
                if (IsDataImage(e.GetString())) found.Add(path);
                break;
            case JsonValueKind.Array:
                var i = 0;
                foreach (var x in e.EnumerateArray()) Walk(x, $"{path}[{i++}]", depth + 1, found);
                break;
            case JsonValueKind.Object:
                if (e.TryGetProperty("type", out var t) && t.ValueKind == JsonValueKind.String && t.GetString() == "picture"
                    && e.TryGetProperty("src", out var src) && !(src.ValueKind == JsonValueKind.String && IsDataImage(src.GetString())))
                {
                    found.Add($"{path}.src");
                }
                foreach (var p in e.EnumerateObject()) Walk(p.Value, $"{path}.{p.Name}", depth + 1, found);
                break;
        }
    }

    private static bool IsDataImage(string? s) => s is not null && s.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase);
}
