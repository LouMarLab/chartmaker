using System.Net;
using Chartmaker.Api.Domain;
using Chartmaker.Api.Endpoints;
using Chartmaker.Api.Tests.Infrastructure;

namespace Chartmaker.Api.Tests.Integration;

public class ListSearchTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static async Task<PagedResult<DefinitionDto>> ListAsync(HttpClient client, string query)
    {
        var response = await client.GetAsync("/api/definitions?" + query);
        await TestApi.ExpectAsync(response, HttpStatusCode.OK);
        return await TestApi.ReadAsync<PagedResult<DefinitionDto>>(response);
    }

    [Fact]
    public async Task PagingReturnsTotalAndStableOrder()
    {
        using var client = factory.ClientFor(TestApi.Unique("pager"));
        for (var i = 0; i < 7; i++)
        {
            await TestApi.CreateAsync(client, "style", $"Style {i}");
        }

        var page1 = await ListAsync(client, "owner=me&pageSize=3&page=1&sort=name");
        var page3 = await ListAsync(client, "owner=me&pageSize=3&page=3&sort=name");
        Assert.Equal(7, page1.Total);
        Assert.Equal(["Style 0", "Style 1", "Style 2"], page1.Items.Select(d => d.Name));
        Assert.Equal(["Style 6"], page3.Items.Select(d => d.Name));
        Assert.All(page1.Items, d => Assert.Null(d.Body));

        var desc = await ListAsync(client, "owner=me&pageSize=2&sort=-name");
        Assert.Equal(["Style 6", "Style 5"], desc.Items.Select(d => d.Name));
    }

    [Fact]
    public async Task SearchMatchesNameDescriptionAndTagsCaseInsensitively()
    {
        using var client = factory.ClientFor(TestApi.Unique("searcher"));
        var byName = await TestApi.CreateAsync(client, "chart", "Shaded GAP S040");
        var byDescription = await TestApi.CreateAsync(client, "chart", "Other", description: "cumulative shaded gap view");
        var byTag = await TestApi.CreateAsync(client, "template", "Third", tags: ["ShadedGap"]);
        await TestApi.CreateAsync(client, "chart", "Unrelated");

        var result = await ListAsync(client, "owner=me&q=shaded%20gap");
        Assert.Equal(new[] { byName.Id, byDescription.Id }.Order(), result.Items.Select(d => d.Id).Order());

        var tagHit = await ListAsync(client, "owner=me&q=shadedgap");
        Assert.Equal([byTag.Id], tagHit.Items.Select(d => d.Id));

        var exactTag = await ListAsync(client, "owner=me&tag=SHADEDGAP");
        Assert.Equal([byTag.Id], exactTag.Items.Select(d => d.Id));
    }

    [Fact]
    public async Task LikeWildcardsInQueryAreLiteral()
    {
        using var client = factory.ClientFor(TestApi.Unique("wild"));
        await TestApi.CreateAsync(client, "style", "100% stacked");
        await TestApi.CreateAsync(client, "style", "1000 stacked");
        var result = await ListAsync(client, "owner=me&q=100%25");
        Assert.Equal(["100% stacked"], result.Items.Select(d => d.Name));
        Assert.Empty((await ListAsync(client, "owner=me&q=_")).Items);
    }

    [Fact]
    public async Task FilterByOneOrMoreTypesAndIncludeBody()
    {
        using var client = factory.ClientFor(TestApi.Unique("typer"));
        await TestApi.CreateAsync(client, "chart", "c");
        await TestApi.CreateAsync(client, "dashboard", "d");
        await TestApi.CreateAsync(client, "report", "r");

        Assert.Equal(["c"], (await ListAsync(client, "owner=me&type=chart")).Items.Select(d => d.Name));
        var two = await ListAsync(client, "owner=me&type=chart,dashboard&sort=name&includeBody=true");
        Assert.Equal(["c", "d"], two.Items.Select(d => d.Name));
        Assert.All(two.Items, d => Assert.NotNull(d.Body));
        var byType = await ListAsync(client, "owner=me&sort=type");
        Assert.Equal([DefinitionType.Chart, DefinitionType.Dashboard, DefinitionType.Report], byType.Items.Select(d => d.Type));
    }

    [Theory]
    [InlineData("page=0")]
    [InlineData("pageSize=201")]
    [InlineData("type=rows")]
    [InlineData("owner=someone")]
    [InlineData("visibility=public")]
    [InlineData("sort=size")]
    public async Task InvalidQueryIs400(string query)
    {
        using var client = factory.ClientFor("alice");
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/definitions?" + query)).StatusCode);
    }
}

public class VisibilityAndOwnershipTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task PrivateDefinitionsAreInvisibleToOthers()
    {
        var aliceId = TestApi.Unique("alice");
        using var alice = factory.ClientFor(aliceId);
        using var bob = factory.ClientFor(TestApi.Unique("bob"));
        using var admin = factory.ClientFor(TestApi.Unique("admin"), admin: true);
        var secret = await TestApi.CreateAsync(alice, "chart", "Alice private");

        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"/api/definitions/{secret.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/definitions/{secret.Id}")).StatusCode); // even admins
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"/api/definitions/{secret.Id}/versions")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"/api/definitions/{secret.Id}/export")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.PostAsync($"/api/definitions/{secret.Id}/duplicate", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.DeleteAsync($"/api/definitions/{secret.Id}")).StatusCode);

        var bobList = await TestApi.ReadAsync<PagedResult<DefinitionDto>>(await bob.GetAsync("/api/definitions?pageSize=200"));
        Assert.DoesNotContain(bobList.Items, d => d.Id == secret.Id);
    }

    [Fact]
    public async Task TeamDefinitionsAreVisibleToEveryoneButEditableOnlyByOwnerOrAdmin()
    {
        using var owner = factory.ClientFor(TestApi.Unique("ann"), admin: true);
        using var bob = factory.ClientFor(TestApi.Unique("bob"));
        using var otherAdmin = factory.ClientFor(TestApi.Unique("root"), admin: true);
        var shared = await TestApi.CreateAsync(owner, "template", "Team template", visibility: "team");
        Assert.Equal(Visibility.Team, shared.Visibility);

        var seen = await TestApi.ReadAsync<DefinitionDto>(await bob.GetAsync($"/api/definitions/{shared.Id}"));
        Assert.False(seen.CanEdit);
        var listed = await TestApi.ReadAsync<PagedResult<DefinitionDto>>(await bob.GetAsync("/api/definitions?visibility=team&type=template&pageSize=200"));
        Assert.Contains(listed.Items, d => d.Id == shared.Id);
        var mine = await TestApi.ReadAsync<PagedResult<DefinitionDto>>(await bob.GetAsync("/api/definitions?owner=me"));
        Assert.DoesNotContain(mine.Items, d => d.Id == shared.Id);

        var bobPut = await bob.SendAsync(TestApi.Put($"/api/definitions/{shared.Id}", new { name = "hijack", version = 1, body = new { } }));
        Assert.Equal(HttpStatusCode.Forbidden, bobPut.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await bob.DeleteAsync($"/api/definitions/{shared.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await bob.PostAsync($"/api/definitions/{shared.Id}/restore/1", null)).StatusCode);

        var adminPut = await otherAdmin.SendAsync(TestApi.Put($"/api/definitions/{shared.Id}", new { name = "Fixed by admin", version = 1, body = new { } }));
        await TestApi.ExpectAsync(adminPut, HttpStatusCode.OK);
        var afterAdmin = await TestApi.ReadAsync<DefinitionDto>(adminPut);
        Assert.Equal(shared.OwnerId, afterAdmin.OwnerId); // ownership does not move
    }

    [Fact]
    public async Task OrdinaryUsersCannotCreateTeamDefinitions()
    {
        using var bob = factory.ClientFor(TestApi.Unique("bob"));
        var response = await bob.PostAsync("/api/definitions", new StringContent(
            """{"type":"chart","name":"x","visibility":"team","body":{"mark":"bar"}}""", System.Text.Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task AdminPublishesAndUnpublishes()
    {
        using var admin = factory.ClientFor(TestApi.Unique("ann"), admin: true);
        using var bob = factory.ClientFor(TestApi.Unique("bob"));
        var d = await TestApi.CreateAsync(admin, "checkProfile", "Strict thresholds");
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"/api/definitions/{d.Id}")).StatusCode);

        var published = await admin.PostAsync($"/api/definitions/{d.Id}/publish", null);
        await TestApi.ExpectAsync(published, HttpStatusCode.OK);
        var dto = await TestApi.ReadAsync<DefinitionDto>(published);
        Assert.Equal(Visibility.Team, dto.Visibility);
        Assert.Equal(2, dto.Version);
        await TestApi.ExpectAsync(await bob.GetAsync($"/api/definitions/{d.Id}"), HttpStatusCode.OK);

        var unpublished = await TestApi.ReadAsync<DefinitionDto>(await admin.PostAsync($"/api/definitions/{d.Id}/unpublish", null));
        Assert.Equal(Visibility.Private, unpublished.Visibility);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"/api/definitions/{d.Id}")).StatusCode);
    }

    [Fact]
    public async Task PreferencesCannotBePublished()
    {
        using var admin = factory.ClientFor(TestApi.Unique("ann"), admin: true);
        var prefs = await TestApi.CreateAsync(admin, "preferences", "Prefs");
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await admin.PostAsync($"/api/definitions/{prefs.Id}/publish", null)).StatusCode);
    }

    [Fact]
    public async Task SetDefaultMarksOneTeamDefaultPerType()
    {
        using var admin = factory.ClientFor(TestApi.Unique("ann"), admin: true);
        using var bob = factory.ClientFor(TestApi.Unique("bob"));
        var first = await TestApi.CreateAsync(admin, "checkProfile", "Default A");
        var second = await TestApi.CreateAsync(admin, "checkProfile", "Default B");

        var a = await TestApi.ReadAsync<DefinitionDto>(await admin.PostAsync($"/api/definitions/{first.Id}/set-default", null));
        Assert.True(a.IsTeamDefault);
        Assert.Equal(Visibility.Team, a.Visibility); // a default must be visible to the team

        await TestApi.ExpectAsync(await admin.PostAsync($"/api/definitions/{second.Id}/set-default", null), HttpStatusCode.OK);
        var defaults = await TestApi.ReadAsync<PagedResult<DefinitionDto>>(await bob.GetAsync("/api/definitions?type=checkProfile&isTeamDefault=true"));
        Assert.Equal([second.Id], defaults.Items.Select(d => d.Id));
        var firstNow = await TestApi.ReadAsync<DefinitionDto>(await bob.GetAsync($"/api/definitions/{first.Id}"));
        Assert.False(firstNow.IsTeamDefault);

        var cleared = await TestApi.ReadAsync<DefinitionDto>(await admin.PostAsync($"/api/definitions/{second.Id}/clear-default", null));
        Assert.False(cleared.IsTeamDefault);
    }

    [Fact]
    public async Task SetDefaultOnlyForAllowedTypesAndOnlyForAdmins()
    {
        using var admin = factory.ClientFor(TestApi.Unique("ann"), admin: true);
        using var bob = factory.ClientFor(TestApi.Unique("bob"));
        var chart = await TestApi.CreateAsync(admin, "chart", "A chart");
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await admin.PostAsync($"/api/definitions/{chart.Id}/set-default", null)).StatusCode);

        var profile = await TestApi.CreateAsync(bob, "checkProfile", "Bob's");
        Assert.Equal(HttpStatusCode.Forbidden, (await bob.PostAsync($"/api/definitions/{profile.Id}/set-default", null)).StatusCode);
    }

    [Fact]
    public async Task DuplicateCreatesPrivateCopyOwnedByCaller()
    {
        using var admin = factory.ClientFor(TestApi.Unique("ann"), admin: true);
        var bobId = TestApi.Unique("bob");
        using var bob = factory.ClientFor(bobId);
        var original = await TestApi.CreateAsync(admin, "dashboard", "TEMP Dashboard", tags: ["built-in"], visibility: "team");

        var response = await bob.PostAsync($"/api/definitions/{original.Id}/duplicate", null);
        await TestApi.ExpectAsync(response, HttpStatusCode.Created);
        var copy = await TestApi.ReadAsync<DefinitionDto>(response);
        Assert.NotEqual(original.Id, copy.Id);
        Assert.Equal("TEMP Dashboard (copy)", copy.Name);
        Assert.Equal(bobId, copy.OwnerId);
        Assert.Equal(Visibility.Private, copy.Visibility);
        Assert.Equal(1, copy.Version);
        Assert.Equal(["built-in"], copy.Tags);
        Assert.Equal(original.Body!.Value.GetRawText(), copy.Body!.Value.GetRawText());

        var named = await TestApi.ReadAsync<DefinitionDto>(await bob.PostAsync($"/api/definitions/{original.Id}/duplicate",
            new StringContent("""{"name":"My dashboard"}""", System.Text.Encoding.UTF8, "application/json")));
        Assert.Equal("My dashboard", named.Name);
    }
}
