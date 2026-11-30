using System.Collections.Concurrent;
using System.Net.Http.Headers;
using Chartmaker.Api.Auth;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging;

namespace Chartmaker.Api.Tests.Infrastructure;

/// <summary>
/// Hosts the real Program with its own temporary SQLite database, the fixture schemas and a tiny fake SPA.
/// Users are simulated with the DevStub header override (<c>X-Dev-User</c>, <c>X-Dev-Admin</c>, <c>X-Dev-Anonymous</c>).
/// </summary>
public class ApiFactory : WebApplicationFactory<Program>
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "chartmaker-tests", Guid.NewGuid().ToString("N"));

    public ApiFactory()
    {
        Directory.CreateDirectory(_root);
        SpaRoot = Path.Combine(_root, "spa");
        Directory.CreateDirectory(Path.Combine(SpaRoot, "assets"));
        File.WriteAllText(Path.Combine(SpaRoot, "index.html"), "<!doctype html><html><body><div id=\"root\"></div></body></html>");
        File.WriteAllText(Path.Combine(SpaRoot, "assets", "app.js"), "console.log('app');");
        EmptySchemaDirectory = Path.Combine(_root, "no-schemas");
        Directory.CreateDirectory(EmptySchemaDirectory);
    }

    /// <summary>Fixture schemas shipped with the test project.</summary>
    public static string FixtureSchemaDirectory => Path.Combine(AppContext.BaseDirectory, "Fixtures", "schemas");

    public string SpaRoot { get; }

    public string EmptySchemaDirectory { get; }

    public CapturingLoggerProvider Logs { get; } = new();

    /// <summary>Host environment (default Development).</summary>
    public string EnvironmentName { get; init; } = "Development";

    /// <summary>Extra configuration (wins over the defaults below).</summary>
    public IDictionary<string, string?> Settings { get; } = new Dictionary<string, string?>();

    protected virtual void AddDefaultSettings(IDictionary<string, string?> settings)
    {
        settings["ConnectionStrings:Chartmaker"] = $"Data Source={Path.Combine(_root, "test.db")}";
        settings["Database:Provider"] = "Sqlite";
        settings["Database:MigrateOnStartup"] = "true";
        settings["Auth:DevStub:AllowHeaderOverride"] = "true";
        settings["Auth:DevStub:IsTeamAdmin"] = "false";
        settings["Schemas:Path"] = FixtureSchemaDirectory;
        settings["Spa:Path"] = SpaRoot;
        settings["Logging:Console:FormatterName"] = "simple";
        settings["Logging:LogLevel:Default"] = "Warning";
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        var all = new Dictionary<string, string?>();
        AddDefaultSettings(all);
        foreach (var (k, v) in Settings)
        {
            all[k] = v;
        }

        builder.UseEnvironment(EnvironmentName);
        foreach (var (k, v) in all)
        {
            builder.UseSetting(k, v);
        }

        builder.ConfigureLogging(logging => logging.AddProvider(Logs));
    }

    /// <summary>A client acting as <paramref name="user"/> (DevStub header override).</summary>
    public HttpClient ClientFor(string user, bool admin = false)
    {
        var client = CreateClient();
        client.DefaultRequestHeaders.Add(DevStubAuthenticationHandler.UserHeader, user);
        client.DefaultRequestHeaders.Add(DevStubAuthenticationHandler.AdminHeader, admin ? "true" : "false");
        client.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        return client;
    }

    /// <summary>A client with no authenticated user.</summary>
    public HttpClient AnonymousClient()
    {
        var client = CreateClient();
        client.DefaultRequestHeaders.Add(DevStubAuthenticationHandler.AnonymousHeader, "true");
        return client;
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing)
        {
            SqliteConnection.ClearAllPools();
            try
            {
                Directory.Delete(_root, recursive: true);
            }
            catch (IOException)
            {
                // best effort
            }
        }
    }
}

/// <summary>Same as <see cref="ApiFactory"/> but with no schema files (envelope + size + row-data checks only).</summary>
public sealed class NoSchemaApiFactory : ApiFactory
{
    protected override void AddDefaultSettings(IDictionary<string, string?> settings)
    {
        base.AddDefaultSettings(settings);
        settings["Schemas:Path"] = EmptySchemaDirectory;
    }
}

/// <summary>Captures log entries (category, level, event id, rendered message) for assertions.</summary>
public sealed class CapturingLoggerProvider : ILoggerProvider
{
    public ConcurrentQueue<LogEntry> Entries { get; } = new();

    public ILogger CreateLogger(string categoryName) => new CapturingLogger(categoryName, Entries);

    public void Dispose()
    {
    }

    public sealed record LogEntry(string Category, LogLevel Level, EventId EventId, string Message, IReadOnlyList<KeyValuePair<string, object?>> State);

    private sealed class CapturingLogger(string category, ConcurrentQueue<LogEntry> entries) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            var values = state as IReadOnlyList<KeyValuePair<string, object?>> ?? [];
            entries.Enqueue(new LogEntry(category, logLevel, eventId, formatter(state, exception), values));
        }
    }
}
