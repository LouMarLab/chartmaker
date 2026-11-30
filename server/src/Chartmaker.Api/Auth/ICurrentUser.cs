using System.Security.Claims;
using Microsoft.Extensions.Options;

namespace Chartmaker.Api.Auth;

/// <summary>
/// The authenticated caller. This is the only way application code learns who the user is; the authentication
/// scheme behind it (dev stub, Windows/Negotiate, Entra ID, …) is chosen in <c>AuthSetup.cs</c>.
/// </summary>
public interface ICurrentUser
{
    bool IsAuthenticated { get; }

    /// <summary>Stable user key stored as the definition owner (e.g. <c>DOMAIN\jdoe</c>, an Entra object id, <c>dev.user</c>).</summary>
    string Id { get; }

    string DisplayName { get; }

    string? Email { get; }

    /// <summary>Member of the configured team-admin role/group (<c>Auth:TeamAdminRole</c>).</summary>
    bool IsTeamAdmin { get; }

    /// <summary>The authentication type of the principal (scheme), for diagnostics.</summary>
    string? AuthenticationType { get; }
}

/// <summary>Reads <see cref="ICurrentUser"/> from the request's <see cref="ClaimsPrincipal"/> using the configured claim types.</summary>
public sealed class ClaimsCurrentUser(IHttpContextAccessor accessor, IOptions<ChartmakerAuthOptions> options) : ICurrentUser
{
    private ClaimsPrincipal Principal => accessor.HttpContext?.User ?? new ClaimsPrincipal(new ClaimsIdentity());

    public bool IsAuthenticated => Principal.Identity?.IsAuthenticated == true;

    public string Id => UserClaims.GetUserId(Principal, options.Value)
        ?? throw new InvalidOperationException("The authenticated principal has no user id claim (see Auth:Claims:UserId).");

    public string DisplayName => UserClaims.GetDisplayName(Principal, options.Value) ?? Id;

    public string? Email => UserClaims.FirstClaim(Principal, options.Value.Claims.EffectiveEmail);

    public bool IsTeamAdmin => UserClaims.IsTeamAdmin(Principal, options.Value);

    public string? AuthenticationType => Principal.Identity?.AuthenticationType;
}

/// <summary>Claim lookups shared by <see cref="ClaimsCurrentUser"/> and the <c>TeamAdmin</c> policy.</summary>
public static class UserClaims
{
    public static string? FirstClaim(ClaimsPrincipal principal, IEnumerable<string> claimTypes)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(claimTypes);
        foreach (var type in claimTypes)
        {
            var value = principal.FindFirst(type)?.Value;
            if (!string.IsNullOrWhiteSpace(value))
            {
                return value;
            }
        }

        return null;
    }

    public static string? GetUserId(ClaimsPrincipal principal, ChartmakerAuthOptions options)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(options);
        return FirstClaim(principal, options.Claims.EffectiveUserId) ?? NullIfEmpty(principal.Identity?.Name);
    }

    public static string? GetDisplayName(ClaimsPrincipal principal, ChartmakerAuthOptions options)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(options);
        return FirstClaim(principal, options.Claims.EffectiveDisplayName) ?? NullIfEmpty(principal.Identity?.Name);
    }

    /// <summary>
    /// True when the principal is in <c>Auth:TeamAdminRole</c>, either via <see cref="ClaimsPrincipal.IsInRole"/>
    /// (Windows groups, role claims) or via any of the configured role claim types (e.g. Entra <c>roles</c>/<c>groups</c>).
    /// </summary>
    public static bool IsTeamAdmin(ClaimsPrincipal principal, ChartmakerAuthOptions options)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(options);
        if (principal.Identity?.IsAuthenticated != true || string.IsNullOrWhiteSpace(options.TeamAdminRole))
        {
            return false;
        }

        if (principal.IsInRole(options.TeamAdminRole))
        {
            return true;
        }

        var roleTypes = options.Claims.EffectiveRoles;
        return principal.Claims.Any(c =>
            roleTypes.Contains(c.Type, StringComparer.Ordinal)
            && string.Equals(c.Value, options.TeamAdminRole, StringComparison.OrdinalIgnoreCase));
    }

    private static string? NullIfEmpty(string? value) => string.IsNullOrWhiteSpace(value) ? null : value;
}
