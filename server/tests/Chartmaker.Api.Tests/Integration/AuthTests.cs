using System.Net;
using Chartmaker.Api.Auth;
using Chartmaker.Api.Endpoints;
using Chartmaker.Api.Tests.Infrastructure;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.DependencyInjection;

namespace Chartmaker.Api.Tests.Integration;

public class AuthTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Theory]
    [InlineData("GET", "/api/definitions")]
    [InlineData("GET", "/api/me")]
    [InlineData("GET", "/api/definition-types")]
    [InlineData("POST", "/api/definitions/import")]
    [InlineData("GET", "/openapi/v1.json")]
    public async Task UnauthenticatedRequestsGet401(string method, string url)
    {
        using var client = factory.AnonymousClient();
        using var request = new HttpRequestMessage(new HttpMethod(method), url);
        if (method == "POST")
        {
            request.Content = new StringContent("{}", System.Text.Encoding.UTF8, "application/json");
        }

        var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task HealthIsAnonymous()
    {
        using var client = factory.AnonymousClient();
        var response = await client.GetAsync("/health");
        await TestApi.ExpectAsync(response, HttpStatusCode.OK);
        Assert.Equal("Healthy", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task DevStubSignsInFixedDevUserInDevelopment()
    {
        using var client = factory.CreateClient(); // no override headers
        var me = await TestApi.ReadAsync<MeDto>(await client.GetAsync("/api/me"));
        Assert.Equal("dev.user", me.Id);
        Assert.Equal("Dev User", me.DisplayName);
        Assert.Equal("DevStub", me.AuthenticationType);
        Assert.False(me.IsTeamAdmin); // test settings: Auth:DevStub:IsTeamAdmin=false
    }

    [Fact]
    public async Task MeReportsTeamAdminRole()
    {
        using var admin = factory.ClientFor("ann.admin", admin: true);
        var me = await TestApi.ReadAsync<MeDto>(await admin.GetAsync("/api/me"));
        Assert.True(me.IsTeamAdmin);
        Assert.Contains("teamAdmin", me.Roles);

        using var user = factory.ClientFor("bob");
        Assert.False((await TestApi.ReadAsync<MeDto>(await user.GetAsync("/api/me"))).IsTeamAdmin);
    }

    [Fact]
    public async Task TeamAdminPolicyForbidsOrdinaryUsers()
    {
        using var bob = factory.ClientFor(TestApi.Unique("bob"));
        var d = await TestApi.CreateAsync(bob, "template", "Mine");
        var response = await bob.PostAsync($"/api/definitions/{d.Id}/publish", null);
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task OpenApiDocumentListsTheEndpoints()
    {
        using var client = factory.ClientFor("reader");
        var response = await client.GetAsync("/openapi/v1.json");
        await TestApi.ExpectAsync(response, HttpStatusCode.OK);
        var json = await response.Content.ReadAsStringAsync();
        Assert.Contains("/api/definitions/{id}/versions", json, StringComparison.Ordinal);
        Assert.Contains("/api/definitions/import", json, StringComparison.Ordinal);
    }

    [Fact]
    public async Task DevStubSchemeIsRegisteredInDevelopment()
    {
        var schemes = factory.Services.GetRequiredService<IAuthenticationSchemeProvider>();
        Assert.NotNull(await schemes.GetSchemeAsync(DevStubAuthenticationHandler.SchemeName));
    }
}

/// <summary>Production-like host: no Auth:Scheme configured.</summary>
public sealed class ProductionApiFactory : ApiFactory
{
    public ProductionApiFactory()
    {
        EnvironmentName = "Production";
    }
}

public class ProductionAuthTests(ProductionApiFactory factory) : IClassFixture<ProductionApiFactory>
{
    [Fact]
    public async Task DevStubIsNeverRegisteredOutsideDevelopment()
    {
        var schemes = factory.Services.GetRequiredService<IAuthenticationSchemeProvider>();
        Assert.Null(await schemes.GetSchemeAsync(DevStubAuthenticationHandler.SchemeName));
        Assert.Equal(UnconfiguredAuthenticationHandler.SchemeName, (await schemes.GetDefaultAuthenticateSchemeAsync())?.Name);
    }

    [Fact]
    public async Task WithoutConfiguredSchemeEveryApiCallIs401EvenWithDevHeaders()
    {
        using var client = factory.ClientFor("dev.user", admin: true);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/definitions")).StatusCode);
    }

    [Fact]
    public async Task HealthStillWorks()
    {
        using var client = factory.CreateClient();
        await TestApi.ExpectAsync(await client.GetAsync("/health"), HttpStatusCode.OK);
    }

    [Fact]
    public void MissingSchemeIsLoggedAsCritical()
    {
        _ = factory.Services; // ensure started
        Assert.Contains(factory.Logs.Entries, e => e.EventId.Id == 2001 && e.Level == Microsoft.Extensions.Logging.LogLevel.Critical);
    }
}

public class AuthConfigurationTests
{
    [Fact]
    public void DevStubRequestedInProductionFailsStartup()
    {
        using var factory = new ApiFactory { EnvironmentName = "Production" };
        factory.Settings["Auth:Scheme"] = "DevStub";
        var ex = Assert.ThrowsAny<Exception>(() => factory.CreateClient());
        Assert.Contains("only allowed in the Development environment", Flatten(ex), StringComparison.Ordinal);
    }

    [Fact]
    public void DevStubRequestedInStagingFailsStartup()
    {
        using var factory = new ApiFactory { EnvironmentName = "Staging" };
        factory.Settings["Auth:Scheme"] = "DevStub";
        Assert.ThrowsAny<Exception>(() => factory.CreateClient());
    }

    [Fact]
    public void UnknownSchemeFailsStartup()
    {
        using var factory = new ApiFactory { EnvironmentName = "Production" };
        factory.Settings["Auth:Scheme"] = "Kerberos5000";
        var ex = Assert.ThrowsAny<Exception>(() => factory.CreateClient());
        Assert.Contains("Unknown Auth:Scheme", Flatten(ex), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("Negotiate", "Negotiate")]
    [InlineData("JwtBearer", "Bearer")]
    [InlineData("OpenIdConnect", "OpenIdConnect")]
    public async Task ItSchemesAreWiredFromConfiguration(string configured, string expectedScheme)
    {
        using var factory = new ApiFactory { EnvironmentName = "Production" };
        factory.Settings["Auth:Scheme"] = configured;
        factory.Settings["Auth:JwtBearer:Authority"] = "https://login.example.test/tenant/v2.0";
        factory.Settings["Auth:JwtBearer:Audience"] = "api://chartmaker";
        factory.Settings["Auth:OpenIdConnect:Authority"] = "https://login.example.test/tenant/v2.0";
        factory.Settings["Auth:OpenIdConnect:ClientId"] = "chartmaker";
        var schemes = factory.Services.GetRequiredService<IAuthenticationSchemeProvider>();
        Assert.NotNull(await schemes.GetSchemeAsync(expectedScheme));
        Assert.Null(await schemes.GetSchemeAsync(DevStubAuthenticationHandler.SchemeName));
    }

    private static string Flatten(Exception ex)
    {
        var messages = new List<string>();
        for (Exception? e = ex; e is not null; e = e.InnerException)
        {
            messages.Add(e.Message);
        }

        return string.Join(" | ", messages);
    }
}
