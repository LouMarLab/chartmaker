using System.Security.Claims;

namespace Chartmaker.Api.Auth;

/// <summary>Configuration section <c>Auth</c>.</summary>
public sealed class ChartmakerAuthOptions
{
    public const string SectionName = "Auth";

    /// <summary>
    /// Authentication scheme: <c>DevStub</c> (Development only, default there), <c>Negotiate</c> (Windows
    /// Authentication), <c>JwtBearer</c> (Entra ID / any OIDC access tokens), <c>OpenIdConnect</c> (cookie sign-in
    /// via Entra ID / any OIDC provider). Empty outside Development = nothing configured, every API call gets 401.
    /// </summary>
    public string? Scheme { get; set; }

    /// <summary>Role or group name (Windows group, Entra app role / group, …) that grants the team-admin role.</summary>
    public string TeamAdminRole { get; set; } = "Chartmaker.TeamAdmin";

    public ClaimTypeOptions Claims { get; set; } = new();

    public DevStubOptions DevStub { get; set; } = new();
}

/// <summary>Claim types tried, in order, for each user attribute. Unset = sensible defaults for Windows and Entra ID.</summary>
public sealed class ClaimTypeOptions
{
    public string[]? UserId { get; set; }

    public string[]? DisplayName { get; set; }

    public string[]? Email { get; set; }

    public string[]? Roles { get; set; }

    // Entra: "oid" is the stable object id. Windows/Negotiate has no NameIdentifier, so Identity.Name (DOMAIN\user)
    // is the final fallback (see UserClaims.GetUserId).
    internal IReadOnlyList<string> EffectiveUserId => UserId ?? ["oid", "http://schemas.microsoft.com/identity/claims/objectidentifier", ClaimTypes.NameIdentifier, "sub"];

    internal IReadOnlyList<string> EffectiveDisplayName => DisplayName ?? ["name", ClaimTypes.Name, "preferred_username"];

    internal IReadOnlyList<string> EffectiveEmail => Email ?? [ClaimTypes.Email, "email", ClaimTypes.Upn, "upn", "preferred_username"];

    internal IReadOnlyList<string> EffectiveRoles => Roles ?? [ClaimTypes.Role, "roles", "groups"];
}

/// <summary>The fixed development user (<c>Auth:DevStub</c>). Only ever used in the Development environment.</summary>
public sealed class DevStubOptions
{
    public string UserId { get; set; } = "dev.user";

    public string DisplayName { get; set; } = "Dev User";

    public string? Email { get; set; } = "dev.user@localhost";

    public bool IsTeamAdmin { get; set; }

    /// <summary>
    /// When true the stub honours <c>X-Dev-User</c>, <c>X-Dev-Admin: true|false</c> and <c>X-Dev-Anonymous: true</c>
    /// request headers, so several users can be simulated locally and in tests.
    /// </summary>
    public bool AllowHeaderOverride { get; set; }
}
