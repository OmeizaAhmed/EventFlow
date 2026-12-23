using EventFlow.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;
using EventFlow.Application.Interfaces;
using Microsoft.AspNetCore.Identity;
using EventFlow.Infrastructure.Identity;
using EventFlow.Application.DTOs;


namespace EventFlow.Infrastructure.Repositories;
public class IdentityRepository : IIdentityRepository
{
    private readonly UserManager<ApplicationUser> _userManager; 
    private readonly RoleManager<IdentityRole<Guid>> _roleManager;
    public IdentityRepository(UserManager<ApplicationUser> userManager, RoleManager<IdentityRole<Guid>> roleManager)
    {
        _userManager = userManager;
        _roleManager = roleManager;
    }

    public async Task<IdentityInfo> CreateIdentityAsync(string email, string password)
    {
        var user = new ApplicationUser { UserName = email, Email = email };
        IdentityResult result;
        try { result = await _userManager.CreateAsync(user, password); }
        catch (DbUpdateException ex) when (DatabaseConflicts.Unique(ex, "UserNameIndex", "AspNetUsers.NormalizedUserName"))
        {
            throw new ConflictException("Email is already registered.") { Field = "email" };
        }
        if (!result.Succeeded)
        {
            if (result.Errors.Any(e => e.Code is "DuplicateEmail" or "DuplicateUserName"))
                throw new ConflictException("Email is already registered.") { Field = "email" };
            var passwordErrors = result.Errors.Where(e => e.Code.StartsWith("Password")).Select(e => e.Description).ToArray();
            if (passwordErrors.Length > 0)
                throw new ValidationException(string.Join(" ", passwordErrors)) { Field = "password" };
            throw new ValidationException("Enter a valid email.") { Field = "email" };
        }
        return new IdentityInfo { Id = user.Id, Email = user.Email };
    }

    public async Task<Guid?> AuthenticateAsync(string username, string password)
    {
        var user = await _userManager.FindByNameAsync(username);
        if (user is null || !await _userManager.CheckPasswordAsync(user, password))
            return null;

        return user.Id;
    }

    public async Task DeleteIdentityAsync(Guid id)
    {
        var user = await _userManager.FindByIdAsync(id.ToString());
        if (user != null)
        {
            var result = await _userManager.DeleteAsync(user);
            if (!result.Succeeded)
            {
                throw new Exception(string.Join(", ", result.Errors.Select(e => e.Description)));
            }
        }
    }

    public async Task UpdateIdentityEmailAsync(Guid id, string email)
    {
        var user = await _userManager.FindByIdAsync(id.ToString());
        if (user != null)
        {
            user.Email = email;
            user.UserName = email;
            var result = await _userManager.UpdateAsync(user);
            if (!result.Succeeded)
            {
                throw new Exception(string.Join(", ", result.Errors.Select(e => e.Description)));
            }
        }
    }

    public async Task CreateRoleAsync(string roleName)
    {
        var role = new IdentityRole<Guid>(roleName);
        var result = await _roleManager.CreateAsync(role);
        if (!result.Succeeded)
        {
            throw new Exception(string.Join(", ", result.Errors.Select(e => e.Description)));
        }
    }

    public async Task DeleteRoleAsync(string roleName)
    {
        var role = await _roleManager.FindByNameAsync(roleName);
        if (role != null)
        {
            var result = await _roleManager.DeleteAsync(role);
            if (!result.Succeeded)
            {
                throw new Exception(string.Join(", ", result.Errors.Select(e => e.Description)));
            }
        }
    }

    public async Task<ICollection<string>> GetIdentityRolesAsync(Guid userId)
    {
        var user = await _userManager.FindByIdAsync(userId.ToString());
        if (user == null)
        {
            return new List<string>();
        }
        var roles = await _userManager.GetRolesAsync(user);
        return roles;
    }

    public async Task<IdentityInfo?> GetIdentityByEmailAsync(string email)
    {
        var user = await _userManager.FindByNameAsync(email);
        if (user == null)
        {
            return null;
        }
        return new IdentityInfo { Id = user.Id, Email = user.UserName! };
    }
}
