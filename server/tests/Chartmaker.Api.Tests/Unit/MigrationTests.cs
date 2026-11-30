using Chartmaker.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Chartmaker.Api.Tests.Unit;

/// <summary>Both committed migration sets must match the current model (run `dotnet ef migrations add` after model changes).</summary>
public class MigrationTests
{
    [Fact]
    public void SqliteMigrationsAreUpToDate()
    {
        using var db = new SqliteDesignTimeFactory().CreateDbContext([]);
        Assert.False(db.Database.HasPendingModelChanges(), "SQLite migrations are out of date: add a migration (see docs/BACKEND.md).");
        Assert.NotEmpty(db.Database.GetMigrations());
    }

    [Fact]
    public void SqlServerMigrationsAreUpToDate()
    {
        using var db = new SqlServerDesignTimeFactory().CreateDbContext([]);
        Assert.False(db.Database.HasPendingModelChanges(), "SQL Server migrations are out of date: add a migration (see docs/BACKEND.md).");
        Assert.NotEmpty(db.Database.GetMigrations());
    }

    [Fact]
    public void SqlServerScriptCanBeGeneratedWithoutADatabase()
    {
        using var db = new SqlServerDesignTimeFactory().CreateDbContext([]);
        var script = db.Database.GenerateCreateScript();
        Assert.Contains("CREATE TABLE [Definitions]", script, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE [DefinitionVersions]", script, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("Data Source=dev.db", "/srv/app", "/srv/app/dev.db")]
    [InlineData("Data Source=/var/lib/cm.db", "/srv/app", "/var/lib/cm.db")]
    [InlineData("Data Source=:memory:", "/srv/app", ":memory:")]
    public void RelativeSqlitePathsResolveAgainstContentRoot(string connectionString, string contentRoot, string expectedSource)
    {
        var resolved = new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(DatabaseSetup.ResolveSqlitePath(connectionString, contentRoot));
        Assert.Equal(expectedSource, resolved.DataSource);
    }
}
