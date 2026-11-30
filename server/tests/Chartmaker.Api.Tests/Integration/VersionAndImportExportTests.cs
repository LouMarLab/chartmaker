using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Chartmaker.Api.Domain;
using Chartmaker.Api.Endpoints;
using Chartmaker.Api.Tests.Infrastructure;

namespace Chartmaker.Api.Tests.Integration;

public class VersionHistoryTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task EveryChangeIsAVersionAndOldVersionsCanBeRestored()
    {
        var userId = TestApi.Unique("alice");
        using var client = factory.ClientFor(userId);
        var d = await TestApi.CreateAsync(client, "chart", "v1 name", new { mark = "bar", title = "one" });
        await TestApi.ExpectAsync(await client.SendAsync(TestApi.Put($"/api/definitions/{d.Id}", new { name = "v2 name", version = 1, body = new { mark = "line", title = "two" } })), HttpStatusCode.OK);
        await TestApi.ExpectAsync(await client.SendAsync(TestApi.Put($"/api/definitions/{d.Id}", new { name = "v3 name", version = 2, body = new { mark = "area", title = "three" } })), HttpStatusCode.OK);

        var history = await TestApi.ReadAsync<List<DefinitionVersionDto>>(await client.GetAsync($"/api/definitions/{d.Id}/versions"));
        Assert.Equal([3, 2, 1], history.Select(v => v.Version));
        Assert.Equal(["updated", "updated", "created"], history.Select(v => v.ChangeKind));
        Assert.All(history, v => Assert.Equal(userId, v.ChangedBy));
        Assert.All(history, v => Assert.Null(v.Body));

        var v1 = await TestApi.ReadAsync<DefinitionVersionDto>(await client.GetAsync($"/api/definitions/{d.Id}/versions/1"));
        Assert.Equal("v1 name", v1.Name);
        Assert.Equal("one", v1.Body!.Value.GetProperty("title").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/definitions/{d.Id}/versions/9")).StatusCode);

        var restore = await client.PostAsync($"/api/definitions/{d.Id}/restore/1", null);
        await TestApi.ExpectAsync(restore, HttpStatusCode.OK);
        var restored = await TestApi.ReadAsync<DefinitionDto>(restore);
        Assert.Equal(4, restored.Version);
        Assert.Equal("v1 name", restored.Name);
        Assert.Equal("one", restored.Body!.Value.GetProperty("title").GetString());
        Assert.Equal("\"4\"", restore.Headers.ETag?.Tag);

        var latest = (await TestApi.ReadAsync<List<DefinitionVersionDto>>(await client.GetAsync($"/api/definitions/{d.Id}/versions")))[0];
        Assert.Equal("restored:1", latest.ChangeKind);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync($"/api/definitions/{d.Id}/restore/42", null)).StatusCode);
    }

    [Fact]
    public async Task RestoreHonoursIfMatch()
    {
        using var client = factory.ClientFor(TestApi.Unique("alice"));
        var d = await TestApi.CreateAsync(client, "chart", "c");
        using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/definitions/{d.Id}/restore/1");
        request.Headers.TryAddWithoutValidation("If-Match", "\"7\"");
        Assert.Equal(HttpStatusCode.PreconditionFailed, (await client.SendAsync(request)).StatusCode);
    }
}

public class ImportExportTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task ExportThenImportRoundTrips()
    {
        using var alice = factory.ClientFor(TestApi.Unique("alice"));
        var bobId = TestApi.Unique("bob");
        using var bob = factory.ClientFor(bobId);
        var original = await TestApi.CreateAsync(alice, "chart", "PSR / Weekly", new { mark = "shadedGap", encoding = new { x = new { field = "week" } } }, ["psr"], "d");

        var export = await alice.GetAsync($"/api/definitions/{original.Id}/export");
        await TestApi.ExpectAsync(export, HttpStatusCode.OK);
        Assert.Equal("application/json", export.Content.Headers.ContentType?.MediaType);
        Assert.Equal("psr-weekly.chart.chartmaker.json", export.Content.Headers.ContentDisposition?.FileNameStar ?? export.Content.Headers.ContentDisposition?.FileName);
        var envelopeText = await export.Content.ReadAsStringAsync();
        var envelope = JsonNode.Parse(envelopeText)!;
        Assert.Equal("chartmaker.definition", envelope["format"]!.GetValue<string>());
        Assert.Equal(1, envelope["formatVersion"]!.GetValue<int>());
        Assert.Equal("chart", envelope["type"]!.GetValue<string>());
        Assert.Equal(original.Id, envelope["source"]!["id"]!.GetValue<Guid>());

        var import = await bob.PostAsync("/api/definitions/import", new StringContent(envelopeText, System.Text.Encoding.UTF8, "application/json"));
        await TestApi.ExpectAsync(import, HttpStatusCode.Created);
        var imported = Assert.Single((await TestApi.ReadAsync<ImportResult>(import)).Items);
        Assert.NotEqual(original.Id, imported.Id);
        Assert.Equal(bobId, imported.OwnerId);
        Assert.Equal(Visibility.Private, imported.Visibility);
        Assert.Equal("PSR / Weekly", imported.Name);
        Assert.Equal(["psr"], imported.Tags);

        var full = await TestApi.ReadAsync<DefinitionDto>(await bob.GetAsync($"/api/definitions/{imported.Id}"));
        Assert.Equal(original.Body!.Value.GetRawText(), full.Body!.Value.GetRawText());
        var history = await TestApi.ReadAsync<List<DefinitionVersionDto>>(await bob.GetAsync($"/api/definitions/{imported.Id}/versions"));
        Assert.Equal("imported", Assert.Single(history).ChangeKind);
    }

    [Fact]
    public async Task ImportAcceptsArraysAndBundles()
    {
        using var client = factory.ClientFor(TestApi.Unique("carol"));
        var array = await client.PostAsJsonAsync("/api/definitions/import", new object[]
        {
            new { type = "style", name = "s1", body = new { a = 1 } },
            new { type = "theme", name = "t1", body = new { b = 2 } },
        });
        await TestApi.ExpectAsync(array, HttpStatusCode.Created);
        Assert.Equal(2, (await TestApi.ReadAsync<ImportResult>(array)).Items.Count);

        var bundle = await client.PostAsJsonAsync("/api/definitions/import", new
        {
            format = "chartmaker.definitions",
            definitions = new object[] { new { format = "chartmaker.definition", type = "filterSet", name = "f1", body = new { } } },
        });
        await TestApi.ExpectAsync(bundle, HttpStatusCode.Created);
        Assert.Equal(DefinitionType.FilterSet, Assert.Single((await TestApi.ReadAsync<ImportResult>(bundle)).Items).Type);
    }

    [Fact]
    public async Task ImportIsAllOrNothing()
    {
        var userId = TestApi.Unique("dave");
        using var client = factory.ClientFor(userId);
        var response = await client.PostAsJsonAsync("/api/definitions/import", new object[]
        {
            new { type = "style", name = "ok", body = new { } },
            new { type = "nonsense", name = "bad type", body = new { } },
            new { type = "chart", name = "", body = new { mark = "bar" } },
            new { type = "chart", name = "schema fail", body = new { mark = "pie" } },
            new { format = "something-else", type = "style", name = "x", body = new { } },
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        var problem = await TestApi.ReadNodeAsync(response);
        var indexes = problem["items"]!.AsArray().Select(i => i!["index"]!.GetValue<int>()).ToList();
        Assert.Equal([1, 2, 3, 4], indexes);
        Assert.Contains("$.body.mark", problem["items"]![2]!["errors"]!.ToJsonString(), StringComparison.Ordinal);

        var mine = await TestApi.ReadAsync<PagedResult<DefinitionDto>>(await client.GetAsync("/api/definitions?owner=me"));
        Assert.Equal(0, mine.Total);
    }

    [Fact]
    public async Task ImportEnforcesEnvelopeSchema()
    {
        using var client = factory.ClientFor(TestApi.Unique("erin"));
        var response = await client.PostAsJsonAsync("/api/definitions/import", new { type = "style", body = new { } });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Contains("envelopeSchema", await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task ImportRejectsRowDataAndLimitsItemCount()
    {
        using var client = factory.ClientFor(TestApi.Unique("frank"));
        var rows = await client.PostAsJsonAsync("/api/definitions/import", new { type = "template", name = "sneaky", body = Unit.RowDataGuardTests.TableOf(2000) });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, rows.StatusCode);
        Assert.Equal("rowData", (await TestApi.ReadNodeAsync(rows))["kind"]!.GetValue<string>());

        var many = await client.PostAsJsonAsync("/api/definitions/import", Enumerable.Range(0, 101).Select(i => new { type = "style", name = $"s{i}", body = new { } }));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, many.StatusCode);

        var empty = await client.PostAsJsonAsync("/api/definitions/import", Array.Empty<object>());
        Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);

        var scalar = await client.PostAsync("/api/definitions/import", new StringContent("42", System.Text.Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.BadRequest, scalar.StatusCode);
    }

    [Fact]
    public async Task ExportedFileIsValidJsonWithBody()
    {
        using var client = factory.ClientFor(TestApi.Unique("gina"));
        var d = await TestApi.CreateAsync(client, "scenario", "Capacity 110%", new { capacityFactor = 1.1, margin = 0.05 });
        var text = await (await client.GetAsync($"/api/definitions/{d.Id}/export")).Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(text);
        Assert.Equal(1.1, doc.RootElement.GetProperty("body").GetProperty("capacityFactor").GetDouble());
        Assert.Equal("scenario", doc.RootElement.GetProperty("type").GetString());
    }
}
