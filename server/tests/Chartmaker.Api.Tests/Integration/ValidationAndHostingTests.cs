using System.Net;
using System.Net.Http.Json;
using Chartmaker.Api.Tests.Infrastructure;
using Chartmaker.Api.Tests.Unit;
using Microsoft.Extensions.Logging;

namespace Chartmaker.Api.Tests.Integration;

public class BodyValidationTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task SchemaValidBodyPassesAndInvalidBodyIs422WithPaths()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        await TestApi.CreateAsync(client, "chart", "ok", new { mark = "bar", encoding = new { x = new { field = "week" } } });

        var response = await client.PostAsJsonAsync("/api/definitions", new { type = "chart", name = "bad", body = new { mark = "pie", encoding = new { x = new { field = "" } } } });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        var problem = await TestApi.ReadNodeAsync(response);
        Assert.Equal("schema", problem["kind"]!.GetValue<string>());
        var paths = problem["errors"]!.AsArray().Select(e => e!["path"]!.GetValue<string>()).ToList();
        Assert.Contains("$.mark", paths);
        Assert.Contains("$.encoding.x.field", paths);
    }

    [Fact]
    public async Task Draft07SchemaIsEnforcedToo()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var response = await client.PostAsJsonAsync("/api/definitions", new { type = "dashboard", name = "bad", body = new { layout = "grid" } });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
    }

    [Fact]
    public async Task UpdateIsValidatedToo()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var d = await TestApi.CreateAsync(client, "chart", "c");
        var response = await client.SendAsync(TestApi.Put($"/api/definitions/{d.Id}", new { name = "c", version = 1, body = new { mark = 5 } }));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
    }

    [Theory]
    [InlineData("[1,2,3]")]
    [InlineData("\"text\"")]
    [InlineData("42")]
    public async Task BodyMustBeAnObject(string body)
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var response = await client.PostAsync("/api/definitions", new StringContent(
            $$"""{"type":"style","name":"s","body":{{body}}}""", System.Text.Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("body", (await TestApi.ReadNodeAsync(response))["kind"]!.GetValue<string>());
    }

    [Fact]
    public async Task RowDataIsRejectedWith422AndLoggedWithoutBodyContent()
    {
        const string Sentinel = "ZZ-SECRET-ACTIVITY-NAME";
        var userId = TestApi.Unique("mallory");
        using var client = factory.ClientFor(userId);
        var rows = Enumerable.Range(0, 2000).Select(i => new { team = "612", activity = Sentinel, week = i % 52, hours = i }).ToArray();

        var response = await client.PostAsJsonAsync("/api/definitions", new { type = "dashboard", name = "Smuggled", body = new { panels = new[] { new { id = "p1" } }, rows } });

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await TestApi.ReadNodeAsync(response);
        Assert.Equal("rowData", problem["kind"]!.GetValue<string>());
        Assert.Equal("homogeneousObjects", problem["errors"]![0]!["rule"]!.GetValue<string>());
        Assert.Equal("$.rows", problem["errors"]![0]!["path"]!.GetValue<string>());
        Assert.Contains("uploaded data must stay in the browser", problem["detail"]!.GetValue<string>(), StringComparison.Ordinal);

        var entry = Assert.Single(factory.Logs.Entries, e => e.EventId.Id == 4001 && e.Message.Contains(userId, StringComparison.Ordinal));
        Assert.Equal(LogLevel.Warning, entry.Level);
        Assert.Contains("$.rows", entry.Message, StringComparison.Ordinal);
        Assert.Contains(entry.State, kv => kv.Key == "Rule" && (string?)kv.Value == "homogeneousObjects");
        Assert.Contains(entry.State, kv => kv.Key == "SizeBytes" && kv.Value is long size && size > 50_000);
        Assert.DoesNotContain(factory.Logs.Entries, e => e.Message.Contains(Sentinel, StringComparison.Ordinal)
            || e.State.Any(kv => kv.Value?.ToString()?.Contains(Sentinel, StringComparison.Ordinal) == true));
    }

    [Fact]
    public async Task EmbeddedPicturesAreRejectedAndPictureSettingsWithoutTheImageAreAccepted()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        const string Png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
        var withPicture = new { mark = "bar", style = new { fill = new { type = "picture", src = Png, width = 1, height = 1, mode = "stretch" } } };
        var response = await client.PostAsJsonAsync("/api/definitions", new { type = "style", name = "pic", body = withPicture });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        var problem = await TestApi.ReadNodeAsync(response);
        Assert.Equal("picture", problem["kind"]!.GetValue<string>());
        Assert.Equal("$.style.fill.src", problem["errors"]![0]!["path"]!.GetValue<string>());
        Assert.DoesNotContain(factory.Logs.Entries, e => e.Message.Contains("iVBORw0KGgo", StringComparison.Ordinal));

        var loose = await client.PostAsJsonAsync("/api/definitions", new { type = "style", name = "pic2", body = new { note = Png } });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, loose.StatusCode);

        var settingsOnly = new { mark = "bar", style = new { fill = new { type = "picture", @ref = "pic-1a2b3c-68", width = 1, height = 1, mode = "stretch" } } };
        var ok = await client.PostAsJsonAsync("/api/definitions", new { type = "style", name = "pic3", body = settingsOnly });
        await TestApi.ExpectAsync(ok, HttpStatusCode.Created);
    }

    [Fact]
    public async Task LargeLegitimateDashboardIsAccepted()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var body = RowDataGuardTests.LargeLegitDashboard();
        var response = await client.PostAsJsonAsync("/api/definitions", new { type = "dashboard", name = "TEMP Dashboard", body });
        await TestApi.ExpectAsync(response, HttpStatusCode.Created);
    }
}

/// <summary>Host with tiny size limits to exercise the per-type size check.</summary>
public sealed class SmallLimitApiFactory : ApiFactory
{
    protected override void AddDefaultSettings(IDictionary<string, string?> settings)
    {
        base.AddDefaultSettings(settings);
        settings["Definitions:MaxBodyBytes"] = "2048";
        settings["Definitions:MaxBodyBytesByType:dashboard"] = "8192";
    }
}

public class SizeLimitTests(SmallLimitApiFactory factory) : IClassFixture<SmallLimitApiFactory>
{
    [Fact]
    public async Task BodiesOverTheTypeLimitAre422AndLogged()
    {
        var userId = TestApi.Unique("big");
        using var client = factory.ClientFor(userId);
        var text = new string('x', 3000);

        var chart = await client.PostAsJsonAsync("/api/definitions", new { type = "chart", name = "big", body = new { mark = "bar", title = text } });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, chart.StatusCode);
        var problem = await TestApi.ReadNodeAsync(chart);
        Assert.Equal("size", problem["kind"]!.GetValue<string>());
        Assert.Contains(factory.Logs.Entries, e => e.EventId.Id == 4000 && e.Message.Contains(userId, StringComparison.Ordinal));

        // The same body fits the larger dashboard limit.
        var dashboard = await client.PostAsJsonAsync("/api/definitions", new { type = "dashboard", name = "big", body = new { panels = Array.Empty<object>(), title = text } });
        await TestApi.ExpectAsync(dashboard, HttpStatusCode.Created);
    }
}

public class NoSchemaTests(NoSchemaApiFactory factory) : IClassFixture<NoSchemaApiFactory>
{
    [Fact]
    public async Task WithoutSchemasAnyObjectIsAcceptedButRowDataIsStillRejected()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        await TestApi.CreateAsync(client, "chart", "free-form", new { anything = "goes", mark = "pie" });

        var rows = await client.PostAsJsonAsync("/api/definitions", new { type = "chart", name = "rows", body = RowDataGuardTests.TableOf(2000) });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, rows.StatusCode);
    }

    [Fact]
    public void MissingSchemasAreReportedAtStartup()
    {
        _ = factory.Services;
        Assert.Equal(12, factory.Logs.Entries.Count(e => e.EventId.Id == 3001 && e.Level == LogLevel.Warning)); // 11 types + envelope
    }
}

public class HostingTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static void AssertSecurityHeaders(HttpResponseMessage response)
    {
        var csp = string.Join(";", response.Headers.GetValues("Content-Security-Policy"));
        Assert.Contains("default-src 'self'", csp, StringComparison.Ordinal);
        Assert.Contains("script-src 'self'", csp, StringComparison.Ordinal);
        Assert.Contains("worker-src 'self' blob:", csp, StringComparison.Ordinal);
        Assert.Contains("frame-ancestors 'none'", csp, StringComparison.Ordinal);
        Assert.Contains("object-src 'none'", csp, StringComparison.Ordinal);
        Assert.Contains("connect-src 'self'", csp, StringComparison.Ordinal);
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("no-referrer", response.Headers.GetValues("Referrer-Policy").Single());
        Assert.Contains("camera=()", response.Headers.GetValues("Permissions-Policy").Single(), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/charts/123/edit")]
    [InlineData("/dashboards")]
    public async Task ClientRoutesServeIndexHtmlWithCsp(string path)
    {
        using var client = factory.AnonymousClient(); // the shell holds no data
        var response = await client.GetAsync(path);
        await TestApi.ExpectAsync(response, HttpStatusCode.OK);
        Assert.Equal("text/html", response.Content.Headers.ContentType?.MediaType);
        Assert.Contains("<div id=\"root\">", await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        AssertSecurityHeaders(response);
    }

    [Fact]
    public async Task StaticAssetsAreServedWithCspAndLongCache()
    {
        using var client = factory.AnonymousClient();
        var response = await client.GetAsync("/assets/app.js");
        await TestApi.ExpectAsync(response, HttpStatusCode.OK);
        Assert.Equal("console.log('app');", await response.Content.ReadAsStringAsync());
        Assert.Contains("immutable", response.Headers.CacheControl?.ToString(), StringComparison.Ordinal);
        AssertSecurityHeaders(response);
    }

    [Fact]
    public async Task ApiResponsesCarrySecurityHeadersToo()
    {
        using var client = factory.ClientFor("alice");
        AssertSecurityHeaders(await client.GetAsync("/api/me"));
        using var anonymous = factory.AnonymousClient();
        AssertSecurityHeaders(await anonymous.GetAsync("/health"));
    }

    [Fact]
    public async Task NonJsonBodyIs415()
    {
        using var client = factory.ClientFor("alice");
        var response = await client.PostAsync("/api/definitions", new StringContent("type=chart", System.Text.Encoding.UTF8, "text/plain"));
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, response.StatusCode);
    }

    [Theory]
    [InlineData("/api/does-not-exist")]
    [InlineData("/assets/missing.js")]
    [InlineData("/openapi/v2.json")]
    public async Task UnknownApiPathsAndMissingFilesAre404NotIndexHtml(string path)
    {
        using var client = factory.ClientFor("alice");
        var response = await client.GetAsync(path);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.NotEqual("text/html", response.Content.Headers.ContentType?.MediaType);
    }
}
