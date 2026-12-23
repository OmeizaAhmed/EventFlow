using Microsoft.AspNetCore.Mvc;
using EventFlow.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using EventFlow.Application.DTOs;
using EventFlow.Application.Services;
using EventFlow.Presentation.Api.Controllers;
using EventFlow.Infrastructure.Authentication;
[ApiController]
[Route("api/projects")]
[Authorize(Policy = "ValidUserId")]
public class ProjectsController : ControllerBase
{
    private readonly IProjectService _projectService;
    private readonly ICurrentUser _currentUser;

    public ProjectsController(IProjectService projectService, ICurrentUser currentUser)
    {
        _projectService = projectService;
        _currentUser = currentUser;
    }

    //create project
    [HttpPost]
    [ProducesResponseType<ProjectResponse>(201)]
    public async Task<IActionResult> CreateProject([FromBody] CreateProjectRequest request)
    {
        var response = await _projectService.CreateProjectAsync(_currentUser.UserId, request.Name);
        return CreatedAtAction(nameof(GetProjectById), new { projectId = response.ProjectId }, response);
    }

    // Get all projects for the authenticated user
    [HttpGet]
    [ProducesResponseType<ProjectResponse[]>(200)]
    public async Task<IActionResult> GetProjects()
    {
        var projects = await _projectService.GetProjectsByUserIdAsync(_currentUser.UserId);
        return Ok(projects);
    }

    [StrictQuery]
    [HttpGet("{projectId}")]
    public Task<ProjectResponse> GetProjectById(Guid projectId, [FromServices] DashboardService dashboard,
        CancellationToken ct, [FromQuery] bool includeDeadLetterCount = false) =>
        dashboard.ContextAsync(projectId, includeDeadLetterCount, ct);

    [StrictQuery]
    [HttpGet("{projectId}/overview")]
    public Task<Overview> Overview(Guid projectId, [FromServices] DashboardService dashboard, CancellationToken ct) =>
        dashboard.OverviewAsync(projectId, ct);

    [HttpPut("{projectId}")]
    [ProducesResponseType<ProjectResponse>(200)]
    public async Task<IActionResult> UpdateProject(Guid projectId, [FromBody] ProjectRequest request)
    {
        var project = await _projectService.UpdateProjectAsync(projectId, _currentUser.UserId, request.Name);
        return Ok(project);
    }

    // Activate a project
    [HttpPost("{projectId}/activate")]
    [ProducesResponseType(204)]
    public async Task<IActionResult> ActivateProject(Guid projectId)
    {
        await _projectService.ActivateProjectAsync(projectId, _currentUser.UserId);
        return NoContent();
    }

    // Deactivate a project
    [HttpPost("{projectId}/deactivate")]
    [ProducesResponseType(204)]
    public async Task<IActionResult> DeactivateProject(Guid projectId)
    {
        await _projectService.DeactivateProjectAsync(projectId, _currentUser.UserId);
        return NoContent();
    }

    

    

    public record CreateProjectRequest(string Name);
  
}
