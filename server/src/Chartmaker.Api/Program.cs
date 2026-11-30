using System.Text.Json;
using System.Text.Json.Serialization;
using Chartmaker.Api;
using Chartmaker.Api.Data;
using Chartmaker.Api.Endpoints;
using Chartmaker.Api.Hosting;
using Chartmaker.Api.Validation;
using Microsoft.Extensions.DependencyInjection.Extensions;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

// Structured logging: the JSON console formatter is selected in appsettings.json (Logging:Console:FormatterName).

// Request size limit (all endpoints). Per-type body limits are enforced by DefinitionValidator.
var maxRequestBytes = config.GetValue<long?>("Limits:MaxRequestBodyBytes") ?? 8L * 1024 * 1024;
builder.WebHost.ConfigureKestrel(kestrel => kestrel.Limits.MaxRequestBodySize = maxRequestBytes);
builder.Services.Configure<IISServerOptions>(iis => iis.MaxRequestBodySize = maxRequestBytes);

builder.AddChartmakerDatabase();
var authScheme = builder.AddChartmakerAuth();

builder.Services.Configure<DefinitionLimitsOptions>(config.GetSection(DefinitionLimitsOptions.SectionName));
var schemaOptions = config.GetSection(SchemaOptions.SectionName).Get<SchemaOptions>() ?? new SchemaOptions();
builder.Services.AddSingleton(sp => SchemaCatalog.Load(
    schemaOptions, builder.Environment.ContentRootPath, sp.GetRequiredService<ILoggerFactory>().CreateLogger("Chartmaker.Api.Schemas")));
builder.Services.AddSingleton<DefinitionValidator>();
builder.Services.TryAddSingleton(TimeProvider.System);

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
    o.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
});
builder.Services.AddProblemDetails();
builder.Services.AddOpenApi();

// CORS is off unless origins are configured (Development: the Vite dev server on http://localhost:5173).
var corsOrigins = config.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
if (corsOrigins.Length > 0)
{
    builder.Services.AddCors(cors => cors.AddDefaultPolicy(policy => policy
        .WithOrigins(corsOrigins)
        .AllowAnyHeader()
        .AllowAnyMethod()
        .AllowCredentials()
        .WithExposedHeaders("ETag", "Location", "Content-Disposition")));
}

var securityOptions = config.GetSection(SecurityHeadersOptions.SectionName).Get<SecurityHeadersOptions>() ?? new SecurityHeadersOptions();
var spaOptions = config.GetSection(SpaOptions.SectionName).Get<SpaOptions>() ?? new SpaOptions();

var app = builder.Build();

AuthSetup.LogAuthScheme(app.Logger, authScheme, app.Environment);
_ = app.Services.GetRequiredService<SchemaCatalog>(); // load schemas now so missing ones are reported at startup
await app.MigrateIfConfiguredAsync().ConfigureAwait(false);

app.UseExceptionHandler();
app.UseStatusCodePages();
if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
}

app.UseSecurityHeaders(securityOptions);
var spaRoot = WebHosting.ResolveSpaRoot(spaOptions, app.Environment.ContentRootPath);
app.UseSpaStaticFiles(spaRoot); // before routing: static assets are public and contain no data
app.UseRouting();
if (corsOrigins.Length > 0)
{
    app.UseCors();
}

app.UseAuthentication();
app.UseAuthorization();

app.MapOpenApi(); // /openapi/v1.json (authenticated like every other endpoint)
app.MapHealthChecks("/health").AllowAnonymous();
app.MapChartmakerApi();
app.MapSpaFallback(spaRoot, spaOptions);

await app.RunAsync().ConfigureAwait(false);

/// <summary>Entry point (public for WebApplicationFactory-based integration tests).</summary>
public partial class Program;
