using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Chartmaker.Api.Domain;
using Chartmaker.Api.Endpoints;
using Chartmaker.Api.Tests.Infrastructure;

namespace Chartmaker.Api.Tests.Integration;

public class DefinitionCrudTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task CreateGetUpdateDeleteRoundTrip()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));

        var created = await TestApi.CreateAsync(client, "chart", "  Hours by week  ", new { mark = "line", title = "W" }, ["psr", "PSR", " weekly "], "desc");
        Assert.Equal(DefinitionType.Chart, created.Type);
        Assert.Equal("Hours by week", created.Name);
        Assert.Equal(["psr", "weekly"], created.Tags); // trimmed, de-duplicated case-insensitively
        Assert.Equal(1, created.Version);
        Assert.Equal(Visibility.Private, created.Visibility);
        Assert.True(created.CanEdit);
        Assert.Equal(DateTimeKind.Utc, created.CreatedAt.Kind);

        var get = await client.GetAsync($"/api/definitions/{created.Id}");
        await TestApi.ExpectAsync(get, HttpStatusCode.OK);
        Assert.Equal("\"1\"", get.Headers.ETag?.Tag);
        var fetched = await TestApi.ReadAsync<DefinitionDto>(get);
        Assert.Equal("line", fetched.Body!.Value.GetProperty("mark").GetString());

        var put = await client.SendAsync(TestApi.Put($"/api/definitions/{created.Id}",
            new { name = "Renamed", tags = new[] { "x" }, body = new { mark = "area" } }, ifMatch: "\"1\""));
        await TestApi.ExpectAsync(put, HttpStatusCode.OK);
        Assert.Equal("\"2\"", put.Headers.ETag?.Tag);
        var updated = await TestApi.ReadAsync<DefinitionDto>(put);
        Assert.Equal(2, updated.Version);
        Assert.Equal("Renamed", updated.Name);
        Assert.Null(updated.Description);
        Assert.Equal("area", updated.Body!.Value.GetProperty("mark").GetString());

        var delete = await client.DeleteAsync($"/api/definitions/{created.Id}");
        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/definitions/{created.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.DeleteAsync($"/api/definitions/{created.Id}")).StatusCode);
    }

    [Fact]
    public async Task CreateReturnsLocationAndETag()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var response = await client.PostAsJsonAsync("/api/definitions", new { type = "filterSet", name = "Outfitting only", body = new { teams = new[] { "612", "613" } } });
        await TestApi.ExpectAsync(response, HttpStatusCode.Created);
        var dto = await TestApi.ReadAsync<DefinitionDto>(response);
        Assert.Equal($"/api/definitions/{dto.Id}", response.Headers.Location?.OriginalString);
        Assert.Equal("\"1\"", response.Headers.ETag?.Tag);
        Assert.Equal(DefinitionType.FilterSet, dto.Type);
    }

    [Fact]
    public async Task GetWithMatchingIfNoneMatchReturns304()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var d = await TestApi.CreateAsync(client, "theme", "Dark");
        using var request = new HttpRequestMessage(HttpMethod.Get, $"/api/definitions/{d.Id}");
        request.Headers.TryAddWithoutValidation("If-None-Match", "\"1\"");
        Assert.Equal(HttpStatusCode.NotModified, (await client.SendAsync(request)).StatusCode);
    }

    [Fact]
    public async Task UpdateRequiresAVersion()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var d = await TestApi.CreateAsync(client, "chart", "C");
        var response = await client.SendAsync(TestApi.Put($"/api/definitions/{d.Id}", new { name = "C2", body = new { mark = "bar" } }));
        Assert.Equal((HttpStatusCode)428, response.StatusCode);
    }

    [Fact]
    public async Task StaleIfMatchIs412AndStaleBodyVersionIs409()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var d = await TestApi.CreateAsync(client, "chart", "C");
        await TestApi.ExpectAsync(await client.SendAsync(TestApi.Put($"/api/definitions/{d.Id}", new { name = "v2", version = 1, body = new { mark = "bar" } })), HttpStatusCode.OK);

        var stale = await client.SendAsync(TestApi.Put($"/api/definitions/{d.Id}", new { name = "v3", body = new { mark = "bar" } }, ifMatch: "\"1\""));
        Assert.Equal(HttpStatusCode.PreconditionFailed, stale.StatusCode);
        Assert.Equal(2, (await TestApi.ReadNodeAsync(stale))["currentVersion"]!.GetValue<int>());

        var staleBody = await client.SendAsync(TestApi.Put($"/api/definitions/{d.Id}", new { name = "v3", version = 1, body = new { mark = "bar" } }));
        Assert.Equal(HttpStatusCode.Conflict, staleBody.StatusCode);

        var weak = await client.SendAsync(TestApi.Put($"/api/definitions/{d.Id}", new { name = "v3", body = new { mark = "bar" } }, ifMatch: "W/\"2\""));
        await TestApi.ExpectAsync(weak, HttpStatusCode.OK);
    }

    [Fact]
    public async Task TypeCannotChange()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var d = await TestApi.CreateAsync(client, "chart", "C");
        var response = await client.SendAsync(TestApi.Put($"/api/definitions/{d.Id}", new { type = "template", name = "C", version = 1, body = new { mark = "bar" } }));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull((await TestApi.ReadNodeAsync(response))["errors"]!["type"]);
    }

    [Theory]
    [InlineData("""{"name":"x","body":{}}""", "type")]
    [InlineData("""{"type":"rows","name":"x","body":{}}""", "type")]
    [InlineData("""{"type":"chart","body":{"mark":"bar"}}""", "name")]
    [InlineData("""{"type":"chart","name":"x"}""", "body")]
    [InlineData("""{"type":"chart","name":"x","visibility":"public","body":{"mark":"bar"}}""", "visibility")]
    [InlineData("""{"type":"chart","name":"x","schemaVersion":0,"body":{"mark":"bar"}}""", "schemaVersion")]
    public async Task InvalidMetadataIs400WithFieldErrors(string json, string field)
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var response = await client.PostAsync("/api/definitions", new StringContent(json, System.Text.Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull((await TestApi.ReadNodeAsync(response))["errors"]![field]);
    }

    [Fact]
    public async Task TooManyOrTooLongTagsAreRejected()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var tooMany = await client.PostAsJsonAsync("/api/definitions", new { type = "style", name = "s", tags = Enumerable.Range(0, 21).Select(i => $"t{i}"), body = new { } });
        Assert.Equal(HttpStatusCode.BadRequest, tooMany.StatusCode);
        var tooLong = await client.PostAsJsonAsync("/api/definitions", new { type = "style", name = "s", tags = new[] { new string('t', 65) }, body = new { } });
        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
    }

    [Fact]
    public async Task PreferencesAreJustAPrivateDefinitionOfTheUser()
    {
        using var client = factory.ClientFor(TestApi.Unique("carol"));
        var prefs = await TestApi.CreateAsync(client, "preferences", "My preferences", new { theme = "dark", weekStart = "monday" });
        var mine = await TestApi.ReadAsync<PagedResult<DefinitionDto>>(await client.GetAsync("/api/definitions?type=preferences&owner=me&includeBody=true"));
        var item = Assert.Single(mine.Items);
        Assert.Equal(prefs.Id, item.Id);
        Assert.Equal("dark", item.Body!.Value.GetProperty("theme").GetString());
    }

    [Fact]
    public async Task DefinitionTypesDescribeLimitsAndSchemas()
    {
        using var client = factory.ClientFor("reader");
        var types = await TestApi.ReadAsync<List<DefinitionTypeInfo>>(await client.GetAsync("/api/definition-types"));
        Assert.Equal(11, types.Count);
        var chart = types.Single(t => t.Type == DefinitionType.Chart);
        Assert.True(chart.HasSchema);
        Assert.Equal(512 * 1024, chart.MaxBodyBytes);
        var dashboard = types.Single(t => t.Type == DefinitionType.Dashboard);
        Assert.Equal(2 * 1024 * 1024, dashboard.MaxBodyBytes);
        Assert.True(types.Single(t => t.Type == DefinitionType.CheckProfile).CanBeTeamDefault);
    }

    [Fact]
    public async Task UnknownIdIs404ProblemDetails()
    {
        using var client = factory.ClientFor("alice");
        var response = await client.GetAsync($"/api/definitions/{Guid.NewGuid()}");
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task BodyIsStoredCompactly()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var response = await client.PostAsync("/api/definitions", new StringContent(
            "{ \"type\": \"style\", \"name\": \"s\", \"body\": {   \"a\" :   [ 1,   2 ] } }", System.Text.Encoding.UTF8, "application/json"));
        var dto = await TestApi.ReadAsync<DefinitionDto>(response);
        Assert.Equal("""{"a":[1,2]}""", JsonSerializer.Serialize(dto.Body));
    }
}
