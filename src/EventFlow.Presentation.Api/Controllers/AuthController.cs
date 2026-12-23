using Microsoft.AspNetCore.Mvc;
using EventFlow.Application.Interfaces;
using EventFlow.Application.DTOs;
using Microsoft.AspNetCore.Authorization;

namespace EventFlow.Presentation.Api.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController : ControllerBase
{
    private readonly IAuthService _authService;
    private readonly ICurrentUser _currentUser;

    public AuthController(IAuthService authService, ICurrentUser currentUser)
    {
        _authService = authService;
        _currentUser = currentUser;
    }

    [HttpPost("register")]
    public async Task<IActionResult> Register([FromBody] RegisterInput registerInput)
    {
        await _authService.RegisterUserAsync(registerInput);
        return Ok();
    }

    [HttpPost("login")]
    [ProducesResponseType<TokenResponse>(200)]
    public async Task<IActionResult> Login([FromBody] LoginInput loginInput)
    {
        var auth = await _authService.LoginUserAsync(loginInput.Email, loginInput.Password);
        AddRefreshCookies(auth.RefreshToken, Response);
        return Ok(new TokenResponse(auth.AccessToken));
    }

    [HttpPost("refresh")]
    [ProducesResponseType<TokenResponse>(200)]
    public async Task<IActionResult> Refresh()
    {
        var refreshToken = GetRefreshTokenFromCookies(Request);
        if (string.IsNullOrEmpty(refreshToken))
        {
            return Unauthorized();
        }
        var auth = await _authService.RefreshTokenAsync(refreshToken);
        if (auth is null)
            return Unauthorized();

        AddRefreshCookies(auth.RefreshToken, Response);
        return Ok(new TokenResponse(auth.AccessToken));
    }

    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        var refreshToken = GetRefreshTokenFromCookies(Request);
        if (!string.IsNullOrEmpty(refreshToken))
            await _authService.LogoutAsync(refreshToken);

        RemoveRefreshCookies(Response);
        return Ok();
    }

    [HttpGet("me")]
    [Authorize(Policy = "ValidUserId")]
    public async Task<ActionResult<AuthUserResponse>> Me() =>
        Ok(await _authService.GetCurrentUserAsync(_currentUser.UserId));

    [HttpPatch("me")]
    [StrictQuery]
    [Authorize(Policy = "ValidUserId")]
    public async Task<ActionResult<AuthUserResponse>> Edit([FromBody] EditProfile input, CancellationToken ct) =>
        Ok(await _authService.EditProfileAsync(_currentUser.UserId, input, ct));

    [HttpGet("secure")]
    [Authorize]
    [ProducesResponseType<string>(200)]
    public IActionResult Secure()
    {
        return Ok("I am Secure");
    }

    private void AddRefreshCookies(string refreshToken, HttpResponse response)
    {
        var cookieOptions = new CookieOptions
        {
            HttpOnly = true,
            Secure = true,
            SameSite = SameSiteMode.Strict,
            Expires = DateTime.UtcNow.AddDays(7)
        };
        response.Cookies.Append("refreshToken", refreshToken, cookieOptions);
    }

    private void RemoveRefreshCookies(HttpResponse response)
    {
        var cookieOptions = new CookieOptions
        {
            HttpOnly = true,
            Secure = true,
            SameSite = SameSiteMode.Strict,
            Expires = DateTime.UtcNow.AddDays(-1)
        };
        response.Cookies.Append("refreshToken", "", cookieOptions);
    }

    private string? GetRefreshTokenFromCookies(HttpRequest request)
    {
        const string RefreshTokenCookieName = "refreshToken";
        if (request?.Cookies != null && request.Cookies.TryGetValue(RefreshTokenCookieName, out var refreshToken))
        {
            return refreshToken;
        }
        return null;
    }


}

public record TokenResponse(string Token);
