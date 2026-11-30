using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.FileProviders;

namespace Chartmaker.Api.Hosting;

/// <summary>Configuration section <c>Security</c>.</summary>
public sealed class SecurityHeadersOptions
{
    public const string SectionName = "Security";

    public const string DefaultContentSecurityPolicy =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; " +
        "worker-src 'self' blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'";

    public string ContentSecurityPolicy { get; set; } = DefaultContentSecurityPolicy;

    public string ReferrerPolicy { get; set; } = "no-referrer";

    public string PermissionsPolicy { get; set; } =
        "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), interest-cohort=()";
}

/// <summary>Configuration section <c>Spa</c>.</summary>
public sealed class SpaOptions
{
    public const string SectionName = "Spa";

    /// <summary>Directory of the built web app (relative to the content root). Default <c>../../../apps/web/dist</c> (repo layout).</summary>
    public string Path { get; set; } = "../../../apps/web/dist";

    /// <summary>When true, the SPA shell (index.html) requires an authenticated user (useful with cookie/OIDC sign-in).</summary>
    public bool RequireAuthentication { get; set; }
}

/// <summary>Security headers, static SPA files and the client-route fallback.</summary>
public static class WebHosting
{
    /// <summary>Adds CSP, X-Content-Type-Options, Referrer-Policy, Permissions-Policy and friends to every response.</summary>
    public static IApplicationBuilder UseSecurityHeaders(this IApplicationBuilder app, SecurityHeadersOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        return app.Use(async (context, next) =>
        {
            var headers = context.Response.Headers;
            headers.ContentSecurityPolicy = options.ContentSecurityPolicy;
            headers.XContentTypeOptions = "nosniff";
            headers.XFrameOptions = "DENY";
            headers["Referrer-Policy"] = options.ReferrerPolicy;
            headers["Permissions-Policy"] = options.PermissionsPolicy;
            headers["Cross-Origin-Opener-Policy"] = "same-origin";
            headers["Cross-Origin-Resource-Policy"] = "same-origin";
            await next(context).ConfigureAwait(false);
        });
    }

    /// <summary>Resolves <see cref="SpaOptions.Path"/> against the content root; null when the directory does not exist.</summary>
    public static string? ResolveSpaRoot(SpaOptions options, string contentRoot)
    {
        ArgumentNullException.ThrowIfNull(options);
        if (string.IsNullOrWhiteSpace(options.Path))
        {
            return null;
        }

        var full = System.IO.Path.GetFullPath(System.IO.Path.IsPathRooted(options.Path) ? options.Path : System.IO.Path.Combine(contentRoot, options.Path));
        return Directory.Exists(full) ? full : null;
    }

    /// <summary>Serves the SPA's static files (hashed <c>/assets/*</c> cached for a year).</summary>
    public static IApplicationBuilder UseSpaStaticFiles(this IApplicationBuilder app, string? spaRoot)
    {
        if (spaRoot is null)
        {
            return app;
        }

        return app.UseStaticFiles(new StaticFileOptions
        {
            FileProvider = new PhysicalFileProvider(spaRoot),
            ContentTypeProvider = new FileExtensionContentTypeProvider(),
            OnPrepareResponse = ctx =>
            {
                ctx.Context.Response.Headers.CacheControl = ctx.Context.Request.Path.StartsWithSegments("/assets", StringComparison.Ordinal)
                    ? "public, max-age=31536000, immutable"
                    : "no-cache";
            },
        });
    }

    /// <summary>
    /// Client-side routes (<c>/charts/123</c>) get <c>index.html</c>; unknown <c>/api</c>, <c>/openapi</c> paths and
    /// missing files with an extension get a 404 problem instead.
    /// </summary>
    public static void MapSpaFallback(this WebApplication app, string? spaRoot, SpaOptions options)
    {
        ArgumentNullException.ThrowIfNull(app);
        ArgumentNullException.ThrowIfNull(options);
        var endpoint = app.MapFallback(IResult (HttpContext context) =>
        {
            var path = context.Request.Path;
            var isGet = HttpMethods.IsGet(context.Request.Method) || HttpMethods.IsHead(context.Request.Method);
            if (!isGet && path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase)
                && context.Request.ContentLength is > 0 && !context.Request.HasJsonContentType())
            {
                // JSON endpoints only match JSON requests; say so instead of a bare 404.
                return Results.Problem(statusCode: StatusCodes.Status415UnsupportedMediaType, title: "Unsupported media type",
                    detail: "Send the request body as application/json.");
            }

            if (!isGet || path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase)
                || path.StartsWithSegments("/openapi", StringComparison.OrdinalIgnoreCase)
                || System.IO.Path.HasExtension(path.Value))
            {
                return Results.Problem(statusCode: StatusCodes.Status404NotFound, title: "Not found");
            }

            var index = spaRoot is null ? null : System.IO.Path.Combine(spaRoot, "index.html");
            if (index is null || !File.Exists(index))
            {
                return Results.Problem(statusCode: StatusCodes.Status404NotFound, title: "Web app not built",
                    detail: "The SPA was not found (Spa:Path). Build apps/web or run it with the Vite dev server.");
            }

            context.Response.Headers.CacheControl = "no-cache";
            return TypedResults.PhysicalFile(index, "text/html; charset=utf-8");
        });

        if (!options.RequireAuthentication)
        {
            // The shell contains no data; API calls it makes are still authenticated.
            endpoint.AllowAnonymous();
        }
    }
}
