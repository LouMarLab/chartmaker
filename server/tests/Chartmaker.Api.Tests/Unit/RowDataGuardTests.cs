using System.Text.Json;
using Chartmaker.Api.Validation;

namespace Chartmaker.Api.Tests.Unit;

public class RowDataGuardTests
{
    private static readonly RowDataOptions Defaults = new();

    private static JsonElement ToElement(object value) => JsonSerializer.SerializeToElement(value);

    /// <summary>A realistic, large dashboard: 120 panels with nested chart specs, styles and filters.</summary>
    internal static object LargeLegitDashboard() => new
    {
        title = "TEMP Dashboard",
        layout = new { columns = 5, rowHeight = 180 },
        filters = new { projects = new[] { "S037", "S040", "S041", "S042" }, teams = Enumerable.Range(600, 100).Select(t => t.ToString(System.Globalization.CultureInfo.InvariantCulture)).ToArray() },
        panels = Enumerable.Range(0, 120).Select(i => new
        {
            id = $"p{i}",
            x = i % 5,
            y = i / 5,
            w = 1,
            h = 1,
            chart = new
            {
                mark = i % 2 == 0 ? "line" : "shadedGap",
                title = $"Team {610 + (i % 9) * 10} – cumulative",
                encoding = new
                {
                    x = new { field = "week", type = "temporal" },
                    y = new { field = "plannedHours", aggregate = "sum" },
                    y2 = new { field = "actualHours", aggregate = "sum" },
                    color = new { field = "measure" },
                },
                style = new { palette = new[] { "#1f77b4", "#ff7f0e" }, lineWidth = 1.5, showLegend = i % 3 == 0 },
                annotations = Enumerable.Range(0, 3).Select(a => new { kind = "refLine", value = a * 1000, label = $"Target {a}" }).ToArray(),
            },
        }).ToArray(),
        // A colour ramp and a week-axis tick list are legitimately numeric, but short.
        ramp = Enumerable.Range(0, 256).Select(i => i / 255.0).ToArray(),
    };

    internal static object TableOf(int rows) => new
    {
        mark = "bar",
        data = Enumerable.Range(0, rows).Select(i => new
        {
            team = (600 + (i % 100)).ToString(System.Globalization.CultureInfo.InvariantCulture),
            project = "S040",
            week = i % 52 + 1,
            hours = i * 1.5,
        }).ToArray(),
    };

    [Fact]
    public void LargeLegitimateDashboardPasses()
    {
        var body = ToElement(LargeLegitDashboard());
        Assert.True(JsonSerializer.Serialize(body).Length > 50_000, "fixture should be realistically large");
        Assert.Empty(RowDataGuard.Inspect(body, Defaults));
    }

    [Fact]
    public void TwoThousandRowTableIsRejected()
    {
        var findings = RowDataGuard.Inspect(ToElement(TableOf(2000)), Defaults);
        var finding = Assert.Single(findings);
        Assert.Equal(RowDataGuard.RuleHomogeneousObjects, finding.Rule);
        Assert.Equal("$.data", finding.Path);
        Assert.Equal(2000, finding.Count);
        Assert.Equal(500, finding.Limit);
    }

    [Theory]
    [InlineData(500, false)]
    [InlineData(501, true)]
    public void HomogeneousObjectThresholdIsExclusive(int rows, bool rejected)
    {
        Assert.Equal(rejected, RowDataGuard.Inspect(ToElement(TableOf(rows)), Defaults).Count > 0);
    }

    [Fact]
    public void ThresholdsAreConfigurableBothWays()
    {
        var table = ToElement(TableOf(300));
        Assert.Empty(RowDataGuard.Inspect(table, Defaults));
        Assert.NotEmpty(RowDataGuard.Inspect(table, new RowDataOptions { MaxHomogeneousObjects = 100 }));

        var big = ToElement(TableOf(2000));
        Assert.Empty(RowDataGuard.Inspect(big, new RowDataOptions
        {
            MaxHomogeneousObjects = 10_000,
            MaxObjectsPerArray = 10_000,
            MaxSameShapeObjectsInDocument = 10_000,
        }));
    }

    [Fact]
    public void SplittingRowsAcrossArraysIsStillCaughtDocumentWide()
    {
        // 10 arrays × 400 rows: each array is below the per-array limit, the document is not.
        var body = ToElement(new { chunks = Enumerable.Range(0, 10).Select(_ => TableOf(400)).ToArray() });
        var findings = RowDataGuard.Inspect(body, Defaults);
        Assert.Contains(findings, f => f.Rule == RowDataGuard.RuleSameShapeObjects && f.Count == 4000);
    }

    [Fact]
    public void MixedShapeObjectsAboveTotalLimitAreRejected()
    {
        var rows = Enumerable.Range(0, 1200).Select(i => (i % 3) switch { 0 => (object)new { a = i }, 1 => new { b = i }, _ => new { c = i } }).ToArray();
        var findings = RowDataGuard.Inspect(ToElement(new { rows }), Defaults);
        Assert.Contains(findings, f => f.Rule == RowDataGuard.RuleObjectsPerArray);
    }

    [Theory]
    [InlineData(5000, false)]
    [InlineData(5001, true)]
    public void LongNumericArraysAreRejected(int length, bool rejected)
    {
        var body = ToElement(new { series = Enumerable.Range(0, length).Select(i => i * 0.5).ToArray() });
        var findings = RowDataGuard.Inspect(body, Defaults);
        Assert.Equal(rejected, findings.Any(f => f.Rule == RowDataGuard.RuleNumericArray));
    }

    [Fact]
    public void LongStringColumnsAreRejected()
    {
        var body = ToElement(new { activityNames = Enumerable.Range(0, 6000).Select(i => $"Activity {i}").ToArray() });
        Assert.Contains(RowDataGuard.Inspect(body, Defaults), f => f.Rule == RowDataGuard.RuleStringArray);
    }

    [Fact]
    public void RowsAsArraysAreRejected()
    {
        var body = ToElement(new { values = Enumerable.Range(0, 800).Select(i => new object[] { "612", "S040", i, i * 2.0 }).ToArray() });
        Assert.Contains(RowDataGuard.Inspect(body, Defaults), f => f.Rule == RowDataGuard.RuleHomogeneousArrays);
    }

    [Fact]
    public void RawP6AssignmentColumnsAreRejectedEvenInSmallNumbers()
    {
        // 60 assignment rows: far below the size/shape limits, but they carry raw P6 query columns.
        var rows = Enumerable.Range(0, 60).Select(i => new Dictionary<string, object>
        {
            ["Project"] = "S.040",
            ["task_id"] = 1000 + i,
            ["taskrsrc_id"] = 5000 + i,
            ["Budget Hrs"] = 40,
            ["Remaining Hrs"] = 12,
        }).ToArray();
        var findings = RowDataGuard.Inspect(ToElement(new { rows }), Defaults);
        var finding = Assert.Single(findings);
        Assert.Equal(RowDataGuard.RuleRecordLikeObjects, finding.Rule);
        Assert.Equal(60, finding.Count);
        Assert.Contains("taskrsrc_id", finding.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void PlannedActualWeekTripletsAreRejected()
    {
        var rows = Enumerable.Range(0, 80).Select(i => new { Week = i % 52, PlannedHours = i, ActualHours = i + 1, team = "612" }).ToArray();
        var findings = RowDataGuard.Inspect(ToElement(new { rows }), Defaults);
        Assert.Contains(findings, f => f.Rule == RowDataGuard.RuleRecordLikeObjects);
    }

    [Fact]
    public void WideWeekColumnRowsAreRejected()
    {
        var rows = Enumerable.Range(0, 60).Select(i =>
        {
            var row = new Dictionary<string, object> { ["team"] = "612", ["measure"] = i % 2 == 0 ? "Planned" : "Actual" };
            for (var w = 1; w <= 52; w++)
            {
                row[$"Week {w}"] = w * 10;
            }

            return row;
        }).ToArray();
        Assert.Contains(RowDataGuard.Inspect(ToElement(new { rows }), Defaults), f => f.Rule == RowDataGuard.RuleRecordLikeObjects);
    }

    [Fact]
    public void AFewRecordLikeObjectsAreAllowed()
    {
        // A threshold profile may legitimately mention dataset columns a handful of times.
        var mappings = Enumerable.Range(0, 10).Select(i => new Dictionary<string, object> { ["Period Actual"] = "actual", ["Period Progress"] = "planned" }).ToArray();
        Assert.Empty(RowDataGuard.Inspect(ToElement(new { mappings }), Defaults));
    }

    [Fact]
    public void ExcessiveNestingIsRejected()
    {
        var json = string.Concat(Enumerable.Repeat("{\"child\":", 70)) + "true" + new string('}', 70);
        using var doc = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 256 });
        var findings = RowDataGuard.Inspect(doc.RootElement, Defaults);
        Assert.Contains(findings, f => f.Rule == RowDataGuard.RuleDepth);
    }

    [Theory]
    [InlineData("Period Actual", "periodactual")]
    [InlineData("taskrsrc_id", "taskrsrcid")]
    [InlineData("Calendar Hrs/Week", "calendarhrsweek")]
    public void KeysAreNormalized(string key, string expected) => Assert.Equal(expected, RowDataGuard.NormalizeKey(key));
}
