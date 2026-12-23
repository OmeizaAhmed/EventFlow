using EventFlow.Application.DTOs;
using EventFlow.Domain.Exceptions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace EventFlow.Presentation.Api.Controllers;

// MVC normally ignores unknown keys and binds the first of multiple scalar values.
// Validate against the action signature before model binding can discard that information.
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class StrictQueryAttribute : Attribute, IResourceFilter
{
    public void OnResourceExecuting(ResourceExecutingContext context)
    {
        var request = context.HttpContext.Request;
        if (context.ActionDescriptor.Parameters.Any(p => p.BindingInfo?.BindingSource == BindingSource.Body))
        {
            if (request.ContentLength == 0 || request.HttpContext.Features
                .Get<Microsoft.AspNetCore.Http.Features.IHttpRequestBodyDetectionFeature>()?.CanHaveBody == false)
                throw new BadRequestException("Supply a JSON request body.") { Field = "body" };
            if (!request.HasJsonContentType())
                throw new AppException("Use application/json.", System.Net.HttpStatusCode.UnsupportedMediaType)
                    { Code = "unsupported_media_type" };
        }
        var query = request.Query;
        if (query.Count == 0) return;

        var allowed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var parameter in context.ActionDescriptor.Parameters)
        {
            if (parameter.BindingInfo?.BindingSource != BindingSource.Query) continue;
            if (typeof(PageQuery).IsAssignableFrom(parameter.ParameterType))
                allowed.UnionWith(parameter.ParameterType.GetProperties().Select(p => p.Name));
            else
                allowed.Add(parameter.Name);
        }

        foreach (var (name, values) in query)
        {
            if (!allowed.Contains(name) || values.Count != 1 ||
                (!name.Equals("q", StringComparison.OrdinalIgnoreCase) && string.IsNullOrWhiteSpace(values[0])) ||
                values[0]?.Contains('\0') == true ||
                (name.EndsWith("Id", StringComparison.OrdinalIgnoreCase) && !Guid.TryParseExact(values[0], "D", out _)))
                throw new BadRequestException("Unsupported, repeated or invalid query parameter.") { Field = "query" };
        }
    }

    public void OnResourceExecuted(ResourceExecutedContext context) { }
}
