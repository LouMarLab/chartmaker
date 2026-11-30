using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Chartmaker.Api.Data;

/// <summary>Database provider selection, health check and (optional) migration on startup.</summary>
public static partial class DatabaseSetup
{
    public const string ConnectionStringName = "Chartmaker";
    private const string DefaultSqliteConnection = "Data Source=chartmaker.dev.db";

    /// <summary>
    /// Registers <see cref="ChartmakerDbContext"/> for the provider named by <c>Database:Provider</c>
    /// (<c>Sqlite</c> – default – or <c>SqlServer</c>) using <c>ConnectionStrings:Chartmaker</c>.
    /// </summary>
    public static WebApplicationBuilder AddChartmakerDatabase(this WebApplicationBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        var config = builder.Configuration;
        var provider = config["Database:Provider"] ?? "Sqlite";
        var connectionString = config.GetConnectionString(ConnectionStringName);

        if (string.Equals(provider, "Sqlite", StringComparison.OrdinalIgnoreCase))
        {
            var cs = ResolveSqlitePath(connectionString ?? DefaultSqliteConnection, builder.Environment.ContentRootPath);
            builder.Services.AddDbContext<ChartmakerDbContext, SqliteChartmakerDbContext>(o => o.UseSqlite(cs).ConfigureWarnings(IgnoreFilterWarning));
        }
        else if (string.Equals(provider, "SqlServer", StringComparison.OrdinalIgnoreCase))
        {
            if (string.IsNullOrWhiteSpace(connectionString))
            {
                throw new InvalidOperationException(
                    $"Database:Provider is SqlServer but ConnectionStrings:{ConnectionStringName} is not set.");
            }

            builder.Services.AddDbContext<ChartmakerDbContext, SqlServerChartmakerDbContext>(o => o
                .UseSqlServer(connectionString, sql => sql.EnableRetryOnFailure())
                .ConfigureWarnings(IgnoreFilterWarning));
        }
        else
        {
            throw new InvalidOperationException($"Unknown Database:Provider '{provider}'. Use 'Sqlite' or 'SqlServer'.");
        }

        builder.Services.AddHealthChecks().AddDbContextCheck<ChartmakerDbContext>("database");
        return builder;
    }

    /// <summary>
    /// Applies pending migrations when <c>Database:MigrateOnStartup</c> is true (default: true in Development,
    /// false elsewhere – production databases are migrated with a script or migration bundle, see docs/BACKEND.md).
    /// </summary>
    public static async Task MigrateIfConfiguredAsync(this WebApplication app)
    {
        ArgumentNullException.ThrowIfNull(app);
        var migrate = app.Configuration.GetValue<bool?>("Database:MigrateOnStartup") ?? app.Environment.IsDevelopment();
        if (!migrate)
        {
            return;
        }

        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ChartmakerDbContext>();
        await db.Database.MigrateAsync().ConfigureAwait(false);
        LogMigrated(app.Logger, db.Database.ProviderName ?? "unknown");
    }

    private static void IgnoreFilterWarning(WarningsConfigurationBuilder w) =>
        w.Ignore(CoreEventId.PossibleIncorrectRequiredNavigationWithQueryFilterInteractionWarning);

    /// <summary>Makes a relative SQLite <c>Data Source</c> relative to the content root rather than the working directory.</summary>
    internal static string ResolveSqlitePath(string connectionString, string contentRoot)
    {
        var csb = new SqliteConnectionStringBuilder(connectionString);
        var source = csb.DataSource;
        if (!string.IsNullOrEmpty(source)
            && !string.Equals(source, ":memory:", StringComparison.Ordinal)
            && csb.Mode != SqliteOpenMode.Memory
            && !Path.IsPathRooted(source))
        {
            csb.DataSource = Path.GetFullPath(Path.Combine(contentRoot, source));
        }

        return csb.ToString();
    }

    [LoggerMessage(EventId = 1000, Level = LogLevel.Information, Message = "Database migrated ({Provider})")]
    private static partial void LogMigrated(ILogger logger, string provider);
}
