using System.Security.Claims;
using System.Text.Json;
using Chartmaker.Api.Auth;
using Chartmaker.Api.Domain;
using Chartmaker.Api.Endpoints;
using Chartmaker.Api.Tests.Infrastructure;
using Chartmaker.Api.Validation;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace Chartmaker.Api.Tests.Unit;

public class SchemaCatalogTests
{
    private static SchemaCatalog LoadFixtures(ILogger? logger = null) =>
        SchemaCatalog.Load(new SchemaOptions { Path = ApiFactory.FixtureSchemaDirectory }, AppContext.BaseDirectory, logger ?? NullLogger.Instance);

    private static JsonElement Json(string json) => JsonDocument.Parse(json).RootElement.Clone();

    [Fact]
    public void LoadsTypeSchemasAndEnvelope()
    {
        var catalog = LoadFixtures();
        Assert.True(catalog.HasSchema(DefinitionType.Chart));
        Assert.True(catalog.HasSchema(DefinitionType.Dashboard));
        Assert.False(catalog.HasSchema(DefinitionType.Template));
        Assert.NotNull(catalog.Envelope);
        Assert.Contains(DefinitionType.Template, catalog.MissingTypes);
    }

    [Fact]
    public void Draft202012SchemaWithCrossFileRefValidates()
    {
        var catalog = LoadFixtures();
        Assert.Empty(catalog.Validate(DefinitionType.Chart, Json("""{"mark":"bar","encoding":{"x":{"field":"week"}}}""")));

        var errors = catalog.Validate(DefinitionType.Chart, Json("""{"mark":"pie","encoding":{"x":{"field":""}}}"""));
        Assert.Contains(errors, e => e.Path == "$.mark");
        Assert.True(errors.Any(e => e.Path == "$.encoding.x.field"), string.Join("; ", errors)); // resolved through common.schema.json
    }

    [Fact]
    public void Draft07SchemaValidates()
    {
        var catalog = LoadFixtures();
        Assert.Empty(catalog.Validate(DefinitionType.Dashboard, Json("""{"panels":[{"id":"a"}]}""")));
        var errors = catalog.Validate(DefinitionType.Dashboard, Json("""{"panels":[{"id":1}]}"""));
        Assert.Contains(errors, e => e.Path == "$.panels[0].id");
    }

    [Fact]
    public void TypesWithoutSchemaAcceptAnyObject()
    {
        Assert.Empty(LoadFixtures().Validate(DefinitionType.Template, Json("""{"anything":[1,2,3]}""")));
    }

    [Fact]
    public void MissingDirectoryLogsWarningsForEveryType()
    {
        var logs = new CapturingLoggerProvider();
        var catalog = SchemaCatalog.Load(new SchemaOptions { Path = "does/not/exist" }, AppContext.BaseDirectory, logs.CreateLogger("t"));
        Assert.Null(catalog.Directory);
        Assert.Equal(WireNames.AllTypes.Count, catalog.MissingTypes.Count);
        Assert.Equal(WireNames.AllTypes.Count + 1, logs.Entries.Count(e => e.EventId.Id == 3001 && e.Level == LogLevel.Warning));
    }

    [Fact]
    public void RequireAllFailsWhenSchemasAreMissing()
    {
        Assert.Throws<InvalidOperationException>(() =>
            SchemaCatalog.Load(new SchemaOptions { Path = ApiFactory.FixtureSchemaDirectory, RequireAll = true }, AppContext.BaseDirectory, NullLogger.Instance));
    }

    [Theory]
    [InlineData("", "$")]
    [InlineData("/panels/3/id", "$.panels[3].id")]
    [InlineData("/a~1b", "$.a/b")]
    public void PointerToPath(string pointer, string expected) => Assert.Equal(expected, SchemaCatalog.PointerToPath(pointer));
}

public class OptionsAndHelpersTests
{
    [Fact]
    public void SizeLimitsDefaultTo512KbAnd2MbForLargeTypes()
    {
        var o = new DefinitionLimitsOptions();
        Assert.Equal(512 * 1024, o.GetMaxBodyBytes(DefinitionType.Chart));
        Assert.Equal(2 * 1024 * 1024, o.GetMaxBodyBytes(DefinitionType.Dashboard));
        Assert.Equal(2 * 1024 * 1024, o.GetMaxBodyBytes(DefinitionType.Report));
        Assert.Equal(2 * 1024 * 1024, o.GetMaxBodyBytes(DefinitionType.Template));

        o.MaxBodyBytesByType = new() { ["CHART"] = 1000 };
        Assert.Equal(1000, o.GetMaxBodyBytes(DefinitionType.Chart));
    }

    [Fact]
    public void TeamDefaultTypesDefaultToCheckProfileAndTemplate()
    {
        var o = new DefinitionLimitsOptions();
        Assert.True(o.CanBeTeamDefault(DefinitionType.CheckProfile));
        Assert.True(o.CanBeTeamDefault(DefinitionType.Template));
        Assert.False(o.CanBeTeamDefault(DefinitionType.Chart));
    }

    [Fact]
    public void WireNamesRoundTrip()
    {
        foreach (var type in WireNames.AllTypes)
        {
            Assert.True(WireNames.TryParseType(type.ToWire(), out var parsed));
            Assert.Equal(type, parsed);
        }

        Assert.Equal("filterSet", DefinitionType.FilterSet.ToWire());
        Assert.Equal("checkProfile", DefinitionType.CheckProfile.ToWire());
        Assert.False(WireNames.TryParseType("rows", out _));
    }

    [Theory]
    [InlineData("PSR – Weekly / Planned vs Actual", "psr-weekly-planned-vs-actual")]
    [InlineData("!!!", "definition")]
    public void SlugIsFileNameSafe(string name, string expected) => Assert.Equal(expected, DefinitionEndpoints.Slug(name));

    [Fact]
    public void CompactRemovesWhitespace() =>
        Assert.Equal("""{"a":[1,2],"b":{"c":"x y"}}""", DefinitionValidator.Compact(JsonDocument.Parse("{ \"a\" : [1, 2], \"b\": { \"c\": \"x y\" } }").RootElement));
}

public class UserClaimsTests
{
    private static ClaimsPrincipal Principal(params Claim[] claims) => new(new ClaimsIdentity(claims, "Test"));

    [Fact]
    public void AdminViaRoleClaim()
    {
        var options = new ChartmakerAuthOptions { TeamAdminRole = "Chartmaker.TeamAdmin" };
        Assert.True(UserClaims.IsTeamAdmin(Principal(new Claim(ClaimTypes.Role, "Chartmaker.TeamAdmin")), options));
        Assert.True(UserClaims.IsTeamAdmin(Principal(new Claim("roles", "chartmaker.teamadmin")), options)); // Entra app role (unmapped)
        Assert.False(UserClaims.IsTeamAdmin(Principal(new Claim(ClaimTypes.Role, "Reader")), options));
    }

    [Fact]
    public void AdminViaGroupIdForEntraGroups()
    {
        var options = new ChartmakerAuthOptions { TeamAdminRole = "6f1c0c1e-0000-0000-0000-000000000001" };
        Assert.True(UserClaims.IsTeamAdmin(Principal(new Claim("groups", "6f1c0c1e-0000-0000-0000-000000000001")), options));
    }

    [Fact]
    public void AnonymousIsNeverAdmin()
    {
        var anonymous = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role, "Chartmaker.TeamAdmin")]));
        Assert.False(UserClaims.IsTeamAdmin(anonymous, new ChartmakerAuthOptions()));
    }

    [Fact]
    public void UserIdPrefersEntraObjectIdThenNameIdentifierThenIdentityName()
    {
        var options = new ChartmakerAuthOptions();
        Assert.Equal("oid-1", UserClaims.GetUserId(Principal(new Claim("oid", "oid-1"), new Claim(ClaimTypes.NameIdentifier, "nid")), options));
        Assert.Equal("nid", UserClaims.GetUserId(Principal(new Claim(ClaimTypes.NameIdentifier, "nid")), options));
        // Windows/Negotiate: only Identity.Name (DOMAIN\user)
        Assert.Equal(@"CONTOSO\jdoe", UserClaims.GetUserId(Principal(new Claim(ClaimTypes.Name, @"CONTOSO\jdoe")), options));
    }

    [Fact]
    public void ClaimTypesAreConfigurable()
    {
        var options = new ChartmakerAuthOptions { Claims = new ClaimTypeOptions { UserId = ["employeeId"] } };
        Assert.Equal("E123", UserClaims.GetUserId(Principal(new Claim("employeeId", "E123"), new Claim("oid", "x")), options));
    }
}
