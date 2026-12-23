
namespace EventFlow.Domain.Exceptions;
using System.Net;

public class AppException : Exception
{
    public HttpStatusCode StatusCode { get; }

    public string? Code { get; init; }
    public string? Field { get; init; }

    public AppException(string message, HttpStatusCode statusCode = HttpStatusCode.InternalServerError) : base(message)
    {
        StatusCode = statusCode;
    }

}