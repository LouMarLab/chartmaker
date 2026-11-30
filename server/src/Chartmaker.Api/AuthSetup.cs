// =====================================================================================================================
//  AuthSetup.cs – THE ONE PLACE WHERE AUTHENTICATION AND AUTHORIZATION ARE WIRED.
//
//  Chartmaker has no login system of its own. Authentication is IT's job: pick a scheme with the configuration key
//  `Auth:Scheme` (appsettings / environment variable `Auth__Scheme`) and, if needed, adjust the matching
//  "IT PLUGS IN HERE" block below. Everything else in the app only sees `ICurrentUser` (Auth/ICurrentUser.cs).
//
//    Auth:Scheme      Environment        What happens
//    ---------------  -----------------  ---------------------------------------------------------------------------
//    (empty)          Development        DevStub: fixed user "dev.user" (Auth:DevStub:*). Never outside Development.
//    (empty)          anything else      Nothing configured → every request except /health is 401 (fail closed).
//    DevStub          anything else      Startup FAILS on purpose.
//    Negotiate        any                Windows Authentication (Kerberos/NTLM) – block A.
//    JwtBearer        any                Entra ID (or any OIDC provider) bearer access tokens – block B.
//    OpenIdConnect    any                Entra ID (or any OIDC provider) browser sign-in with a cookie – block C.
//
//  Team admins: members of the role/group `Auth:TeamAdminRole` (Windows group, Entra app role or group id) pass the
//  "TeamAdmin" policy (publish team definitions, set team defaults). See docs/BACKEND.md for full instructions.
// =====================================================================================================================

using Chartmaker.Api.Auth;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authentication.Negotiate;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.AspNetCore.Authorization;

namespace Chartmaker.Api;

/// <summary>Authentication / authorization wiring (see the file header).</summary>
public static partial class AuthSetup
{
    /// <summary>Name of the policy that requires the team-admin role.</summary>
    public const string TeamAdminPolicy = "TeamAdmin";

    public const string NegotiateScheme = "Negotiate";
    public const string JwtBearerScheme = "JwtBearer";
    public const string OpenIdConnectScheme = "OpenIdConnect";

    /// <summary>Registers authentication (one scheme, chosen by <c>Auth:Scheme</c>), authorization and <see cref="ICurrentUser"/>.</summary>
    /// <returns>The name of the active scheme (logged at startup).</returns>
    public static string AddChartmakerAuth(this WebApplicationBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        var services = builder.Services;
        var config = builder.Configuration;
        var section = config.GetSection(ChartmakerAuthOptions.SectionName);
        services.Configure<ChartmakerAuthOptions>(section);
        var authOptions = section.Get<ChartmakerAuthOptions>() ?? new ChartmakerAuthOptions();

        // ICurrentUser = claims of the authenticated principal, whatever scheme produced them.
        services.AddHttpContextAccessor();
        services.AddScoped<ICurrentUser, ClaimsCurrentUser>();

        var scheme = string.IsNullOrWhiteSpace(authOptions.Scheme)
            ? (builder.Environment.IsDevelopment() ? DevStubAuthenticationHandler.SchemeName : null)
            : authOptions.Scheme.Trim();

        switch (scheme)
        {
            case null:
                // Production without configuration: fail closed (401 everywhere except /health).
                services.AddAuthentication(UnconfiguredAuthenticationHandler.SchemeName)
                    .AddScheme<AuthenticationSchemeOptions, UnconfiguredAuthenticationHandler>(UnconfiguredAuthenticationHandler.SchemeName, null);
                scheme = UnconfiguredAuthenticationHandler.SchemeName;
                break;

            case var s when s.Equals(DevStubAuthenticationHandler.SchemeName, StringComparison.OrdinalIgnoreCase):
                // ---------------------------------------------------------------------------------------------------
                //  DEVELOPMENT STUB – fixed user from Auth:DevStub. Registered ONLY in the Development environment.
                // ---------------------------------------------------------------------------------------------------
                if (!builder.Environment.IsDevelopment())
                {
                    throw new InvalidOperationException(
                        $"Auth:Scheme=DevStub is only allowed in the Development environment (current: {builder.Environment.EnvironmentName}).");
                }

                services.AddAuthentication(DevStubAuthenticationHandler.SchemeName)
                    .AddScheme<AuthenticationSchemeOptions, DevStubAuthenticationHandler>(DevStubAuthenticationHandler.SchemeName, null);
                scheme = DevStubAuthenticationHandler.SchemeName;
                break;

            case var s when s.Equals(NegotiateScheme, StringComparison.OrdinalIgnoreCase):
                // ===================================================================================================
                //  IT PLUGS IN HERE (A) – WINDOWS AUTHENTICATION (Kerberos / NTLM via Negotiate)
                //  * IIS: enable Windows Authentication + disable Anonymous on the site; the IIS module passes the
                //    Windows identity through. Kestrel on Windows: works as is. Kestrel on Linux: needs a keytab and,
                //    for group (role) lookups, LDAP – uncomment EnableLdap below.
                //  * User id = DOMAIN\user (Identity.Name). Team admins = members of the AD group in Auth:TeamAdminRole,
                //    e.g. "CONTOSO\Chartmaker-Admins".
                // ===================================================================================================
                services.AddAuthentication(NegotiateDefaults.AuthenticationScheme)
                    .AddNegotiate(options =>
                    {
                        config.GetSection("Auth:Negotiate").Bind(options);
                        // Linux/containers only – resolve AD groups for role checks:
                        // options.EnableLdap(ldap =>
                        // {
                        //     ldap.Domain = "contoso.com";
                        //     ldap.MachineAccountName = "chartmaker-svc";
                        //     ldap.MachineAccountPassword = config["Auth:Ldap:Password"];
                        // });
                    });
                scheme = NegotiateScheme;
                break;

            case var s when s.Equals(JwtBearerScheme, StringComparison.OrdinalIgnoreCase):
                // ===================================================================================================
                //  IT PLUGS IN HERE (B) – ENTRA ID (AZURE AD) / ANY OIDC PROVIDER, BEARER ACCESS TOKENS
                //  The SPA obtains tokens (e.g. MSAL) and sends "Authorization: Bearer <token>".
                //  Configure (appsettings or env vars):
                //    Auth:JwtBearer:Authority = https://login.microsoftonline.com/<tenant-id>/v2.0
                //    Auth:JwtBearer:Audience  = api://<api-app-client-id>
                //    Auth:TeamAdminRole       = Chartmaker.TeamAdmin   (an app role in the Entra app registration)
                //  Alternative with Microsoft.Identity.Web (add the package, then replace the AddJwtBearer call):
                //    services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
                //            .AddMicrosoftIdentityWebApi(config.GetSection("AzureAd"));
                // ===================================================================================================
                services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
                    .AddJwtBearer(options =>
                    {
                        config.GetSection("Auth:JwtBearer").Bind(options);
                        if (string.IsNullOrWhiteSpace(options.Authority))
                        {
                            throw new InvalidOperationException("Auth:Scheme=JwtBearer requires Auth:JwtBearer:Authority.");
                        }
                    });
                scheme = JwtBearerScheme;
                break;

            case var s when s.Equals(OpenIdConnectScheme, StringComparison.OrdinalIgnoreCase):
                // ===================================================================================================
                //  IT PLUGS IN HERE (C) – ENTRA ID / ANY OIDC PROVIDER, BROWSER SIGN-IN WITH A SESSION COOKIE
                //  No SPA changes needed: set Spa:RequireAuthentication=true so opening the app redirects to sign-in.
                //  Configure:
                //    Auth:OpenIdConnect:Authority    = https://login.microsoftonline.com/<tenant-id>/v2.0
                //    Auth:OpenIdConnect:ClientId     = <app-client-id>
                //    Auth:OpenIdConnect:ClientSecret = <secret – from a vault / environment variable, never committed>
                //  Redirect URI to register: https://<host>/signin-oidc
                // ===================================================================================================
                services.AddAuthentication(options =>
                    {
                        options.DefaultScheme = CookieAuthenticationDefaults.AuthenticationScheme;
                        options.DefaultChallengeScheme = OpenIdConnectDefaults.AuthenticationScheme;
                    })
                    .AddCookie(options =>
                    {
                        options.Cookie.Name = "chartmaker.auth";
                        options.Cookie.HttpOnly = true;
                        options.Cookie.SameSite = SameSiteMode.Lax;
                        options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
                        options.SlidingExpiration = true;
                    })
                    .AddOpenIdConnect(options =>
                    {
                        config.GetSection("Auth:OpenIdConnect").Bind(options);
                        options.ResponseType = "code";
                        options.UsePkce = true;
                        options.SaveTokens = false;
                        options.Scope.Add("profile");
                        options.Scope.Add("email");
                        // API calls must get 401, not a redirect to the identity provider.
                        options.Events.OnRedirectToIdentityProvider = context =>
                        {
                            if (context.Request.Path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase))
                            {
                                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                                context.HandleResponse();
                            }

                            return Task.CompletedTask;
                        };
                    });
                scheme = OpenIdConnectScheme;
                break;

            default:
                // ===================================================================================================
                //  IT PLUGS IN HERE (D) – ANY OTHER SCHEME (SAML via a gateway, header auth behind a reverse proxy, …)
                //  Add a case above that calls services.AddAuthentication("<Name>").Add…(…). As long as the scheme
                //  produces a ClaimsPrincipal, ICurrentUser works (claim types are configurable: Auth:Claims:*).
                // ===================================================================================================
                throw new InvalidOperationException(
                    $"Unknown Auth:Scheme '{scheme}'. Use DevStub (Development only), Negotiate, JwtBearer or OpenIdConnect.");
        }

        // Every endpoint requires an authenticated user unless it explicitly opts out (only /health does).
        services.AddAuthorizationBuilder()
            .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build())
            .AddPolicy(TeamAdminPolicy, policy => policy
                .RequireAuthenticatedUser()
                .RequireAssertion(context => UserClaims.IsTeamAdmin(context.User, authOptions)));

        return scheme;
    }

    /// <summary>Logs the active scheme; a missing configuration outside Development is logged as critical.</summary>
    public static void LogAuthScheme(ILogger logger, string scheme, IHostEnvironment environment)
    {
        ArgumentNullException.ThrowIfNull(environment);
        if (scheme == UnconfiguredAuthenticationHandler.SchemeName)
        {
            LogUnconfigured(logger, environment.EnvironmentName);
        }
        else
        {
            LogScheme(logger, scheme, environment.EnvironmentName);
        }
    }

    [LoggerMessage(EventId = 2000, Level = LogLevel.Information, Message = "Authentication scheme {Scheme} active (environment {Environment})")]
    private static partial void LogScheme(ILogger logger, string scheme, string environment);

    [LoggerMessage(EventId = 2001, Level = LogLevel.Critical,
        Message = "No authentication scheme configured (Auth:Scheme) in environment {Environment}: every API request will be rejected with 401. See docs/BACKEND.md.")]
    private static partial void LogUnconfigured(ILogger logger, string environment);
}
