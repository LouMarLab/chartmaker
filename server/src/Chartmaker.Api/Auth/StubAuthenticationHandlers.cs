using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace Chartmaker.Api.Auth;

/// <summary>
/// Development-only scheme that signs every request in as a fixed user (<c>Auth:DevStub</c>). It is registered by
/// <c>AuthSetup</c> only when the host environment is Development; startup fails if it is requested anywhere else.
/// </summary>
public sealed class DevStubAuthenticationHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder,
    IOptionsMonitor<ChartmakerAuthOptions> authOptions)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "DevStub";
    public const string UserHeader = "X-Dev-User";
    public const string AdminHeader = "X-Dev-Admin";
    public const string AnonymousHeader = "X-Dev-Anonymous";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var auth = authOptions.CurrentValue;
        var stub = auth.DevStub;
        var userId = stub.UserId;
        var displayName = stub.DisplayName;
        var email = stub.Email;
        var isAdmin = stub.IsTeamAdmin;

        if (stub.AllowHeaderOverride)
        {
            if (IsTrue(Request.Headers[AnonymousHeader]))
            {
                return Task.FromResult(AuthenticateResult.NoResult());
            }

            var headerUser = Request.Headers[UserHeader].ToString();
            if (!string.IsNullOrWhiteSpace(headerUser))
            {
                userId = headerUser.Trim();
                displayName = userId;
                email = null;
                isAdmin = false;
            }

            var headerAdmin = Request.Headers[AdminHeader].ToString();
            if (!string.IsNullOrWhiteSpace(headerAdmin))
            {
                isAdmin = IsTrue(headerAdmin);
            }
        }

        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, userId),
            new(ClaimTypes.Name, displayName),
        };
        if (!string.IsNullOrWhiteSpace(email))
        {
            claims.Add(new Claim(ClaimTypes.Email, email));
        }

        if (isAdmin)
        {
            claims.Add(new Claim(ClaimTypes.Role, auth.TeamAdminRole));
        }

        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, SchemeName));
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(principal, SchemeName)));
    }

    private static bool IsTrue(string? value) =>
        string.Equals(value?.Trim(), "true", StringComparison.OrdinalIgnoreCase) || string.Equals(value?.Trim(), "1", StringComparison.Ordinal);
}

/// <summary>
/// Placeholder scheme used outside Development when IT has not configured <c>Auth:Scheme</c> yet: nobody is
/// authenticated, so every protected endpoint answers 401 (fail closed). <c>/health</c> keeps working.
/// </summary>
public sealed class UnconfiguredAuthenticationHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "Unconfigured";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync() => Task.FromResult(AuthenticateResult.NoResult());
}
