using System.Text.Json;
using System.Text.Json.Nodes;
using EventFlow.Application.DTOs;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Recovery;
using EventFlow.Presentation.Api.Middlewares;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.OpenApi;

namespace EventFlow.Presentation.Api;

internal static class ApiDocumentation
{
    public static void Configure(OpenApiOptions options)
    {
        options.AddDocumentTransformer((document, _, _) =>
        {
            document.Info.Title = "EventFlow API";
            document.Info.Description = "Implemented dashboard and ingestion operations. Project roles require active membership. " +
                "Use the six v2 directories for new clients. Legacy lists remain complete during migration. " +
                "Do not log request bodies, searches or credentials.";
            document.Servers = [new OpenApiServer { Url = "/" }];
            document.Components ??= new();
            document.Components.SecuritySchemes = new Dictionary<string, IOpenApiSecurityScheme>
            {
                ["userJwt"] = new OpenApiSecurityScheme { Type = SecuritySchemeType.Http, Scheme = "bearer", BearerFormat = "JWT" },
                ["liveBearer"] = new OpenApiSecurityScheme { Type = SecuritySchemeType.Http, Scheme = "bearer", BearerFormat = "Live API key" },
                ["liveKey"] = new OpenApiSecurityScheme { Type = SecuritySchemeType.ApiKey, Name = "X-API-Key", In = ParameterLocation.Header },
                ["refresh"] = new OpenApiSecurityScheme { Type = SecuritySchemeType.ApiKey, Name = "refreshToken", In = ParameterLocation.Cookie }
            };
            return Task.CompletedTask;
        });
        options.AddOperationTransformer(Describe);
        options.AddSchemaTransformer((schema, context, _) =>
        {
            var type = context.JsonTypeInfo.Type;
            if (type == typeof(Overview)) schema.Required?.Remove("setup");
            if (type == typeof(DeliveryPage<DeliveryAttemptOutput>) || type == typeof(DeliveryPage<RecoveryChainItem>))
                schema.Properties?.Remove("summary");
            if (type == typeof(ApiProblem)) schema.Required?.UnionWith(["type", "title", "error"]);
            if (schema.Properties != null)
            {
                foreach (var (name, property) in schema.Properties)
                {
                    if (property is not OpenApiSchema field) continue;
                    switch (name)
                    {
                        case "items": field.MaxItems = 100; break;
                        case "recentEvents" or "recentDeliveries" or "needsAttention": field.MaxItems = 5; break;
                        case "byStatus": Counts(field, Enum.GetNames<DeliveryStatus>()); break;
                        case "statusCounts": Counts(field, ["All", "Active", "Inactive"]); break;
                        case "typeCounts": Counts(field, ["All", "Live", "Test"]); break;
                        case "eventType": field.MaxLength = 100; field.MinLength = 1; break;
                        case "url" or "endpointUrl": field.MaxLength = 2048; break;
                        case "description": field.MaxLength = 1024; break;
                        case "name": field.MaxLength = 200; break;
                        case "firstName" or "lastName": field.MaxLength = 50; break;
                        case "status" when type == typeof(ReplayBatchSummary):
                            DescribeField(field, name, "History"); break;
                        case "outcome" when type == typeof(ReplayItemSummary):
                            DescribeField(field, name, "ReplayItemSummary"); break;
                        case "status" when type == typeof(DeliverySummary):
                            DescribeField(field, name, "Deliveries"); break;
                        case "status" when type == typeof(KeyMetadata) || type == typeof(ApiKeyResponse):
                            DescribeField(field, name, "Keys"); break;
                    }
                }
            }
            if (type == typeof(ReplayCounts)) schema.Required?.UnionWith(["completed", "remaining"]);
            if (type == typeof(ConfirmDestinationRequest))
            {
                schema.AdditionalPropertiesAllowed = false;
                schema.Required = new HashSet<string> { "expectedVersion", "destinationRevision" };
                if (schema.Properties!["expectedVersion"] is OpenApiSchema version)
                {
                    version.Type = JsonSchemaType.Integer;
                    version.Minimum = "0";
                }
            }
            if (type == typeof(ConfirmReplayRequest))
            {
                schema.AdditionalPropertiesAllowed = false;
                schema.Required = new HashSet<string> { "previewId" };
            }
            if (type == typeof(ReplayPreviewRequest))
            {
                schema.AdditionalPropertiesAllowed = false;
                schema.Description = "Use endpointId with range or from and before. Alternatively supply only " +
                    "parentBatchId to select failed items from a finished batch. Either mode accepts speed. Omit unused filters.";
                foreach (var (name, property) in schema.Properties!)
                    if (property is OpenApiSchema field)
                    {
                        field.Type = JsonSchemaType.String;
                        DescribeField(field, name, "Preview");
                    }
            }
            if (context.JsonTypeInfo.Type == typeof(EditProfile))
            {
                schema.MinProperties = 1;
                schema.AdditionalPropertiesAllowed = false;
                foreach (var field in schema.Properties!.Values.OfType<OpenApiSchema>())
                {
                    field.Type = JsonSchemaType.String;
                    field.MaxLength = 50;
                    field.MinLength = 1;
                    field.Pattern = @"\S";
                }
            }
            if (context.JsonTypeInfo.Type == typeof(EndpointSearch) || context.JsonTypeInfo.Type == typeof(KeySearch))
            {
                schema.AdditionalPropertiesAllowed = false;
                foreach (var (name, property) in schema.Properties!)
                    if (property is OpenApiSchema value)
                    {
                        if (name is not ("page" or "pageSize")) value.Type = JsonSchemaType.String;
                        DescribeField(value, name, context.JsonTypeInfo.Type == typeof(KeySearch) ? "Keys" : "Endpoints");
                    }
            }
            return Task.CompletedTask;
        });
    }

    private static void Counts(OpenApiSchema schema, string[] labels)
    {
        schema.Required = labels.ToHashSet();
        schema.Properties = labels.ToDictionary(label => label, _ => (IOpenApiSchema)new OpenApiSchema
            { Type = JsonSchemaType.Integer, Format = "int64", Minimum = "0" });
        schema.AdditionalProperties = null;
        schema.AdditionalPropertiesAllowed = false;
    }

    private static async Task Describe(OpenApiOperation op, OpenApiOperationTransformerContext context, CancellationToken ct)
    {
        var route = context.Description.ActionDescriptor.RouteValues;
        if (!route.TryGetValue("controller", out var controller) || controller == null ||
            !route.TryGetValue("action", out var action) || action == null) return;
        var id = controller + "_" + action;
        op.OperationId = id;
        op.Summary = System.Text.RegularExpressions.Regex.Replace(action, "(?<=[a-z])(?=[A-Z])", " ") + " (" + controller + ")";
        var publish = id == "Events_CreateEvent";
        var auth = controller == "Auth";
        var jwt = !publish && (!auth || action is "Me" or "Edit" or "Secure");
        OpenApiSecurityRequirement Scheme(string name) => new() { [new OpenApiSecuritySchemeReference(name, context.Document)] = [] };
        op.Security = publish ? [Scheme("liveKey"), Scheme("liveBearer")] : jwt ? [Scheme("userJwt")]
            : action == "Refresh" ? [Scheme("refresh")] : action == "Logout" ? [Scheme("refresh"), new()] : [];
        op.Description = Permission(controller!, action) + " " + (id switch
        {
            "Auth_Edit" => "Supply one or both names only. Maximum 50 characters before trimming. Null, unknown and protected fields are rejected. Returns the current profile without tokens.",
            "Auth_Register" => "Names 1–50 characters, email up to 100. Password requires 8 or more characters with uppercase, lowercase, digit and nonalphanumeric.",
            "Projects_GetProjectById" => "Request includeDeadLetterCount=true for all dead letters, including those already read.",
            "Projects_Overview" => "Current totals and up to five newest events, deliveries and combined Failed/DeadLetter rows each. Only managers receive setup.",
            "Events_CreateEvent" => "Idempotency-Key is required. Trim and lowercase event type (1–100). JSON-equivalent retries reuse the receipt. Different input returns 409 idempotency_conflict. Inactive-project rejection is configurable.",
            "Events_List" => "Exact stored event type and ID. Filter on event creation time.",
            "Recovery_DeadLetters" => "One incident per delivery chain. Time bounds apply to the first dead letter. " +
                "Counts ignore the recovery tab. NeedsReview includes unverifiable records. Sort by the selected time field.",
            "Recovery_RelatedDeliveries" => "Original and replay history for the first dead letter. Browsing leaves read receipts unchanged.",
            "Recovery_History" => "Project batches by start time. Unstarted batches sort by acceptance and are excluded by start filters.",
            "Recovery_Batch" => "Snapshot of progress, selection, current destination, approval and links. Eligible for retry reflects current recovery of terminal failures.",
            "Recovery_Items" => "Original batch outcomes with current recovery and latest replay attempt metadata. Counts ignore outcome. Order by position, default ascending. Pages start at 1, default size 25, maximum 100.",
            "Recovery_ConfirmDestination" => "Requires Idempotency-Key. Approve the current destination revision against the reviewed blocked batch version. A changed batch or endpoint returns 409. Repeat the same command for its original receipt for 24 hours.",
            "Recovery_Confirm" => "Enabled projects only. Accept exactly one reviewed preview. Requires Idempotency-Key. " +
                "Same caller, project, key and preview return the initial 202 receipt for 24 hours. " +
                "Use the Location header for the batch resource. Returns 503 while acceptance is disabled.",
            "Recovery_Preview" => "Preview a single active endpoint across all pages. Freeze up to 1,000 eligible sources " +
                "for 10 minutes without sending or reserving work. No preview ID is issued for zero eligible deliveries. " +
                "Use RFC 3339 offsets at microsecond precision, inclusive start and exclusive end. " +
                "Slow, Standard and Fast select 1, 5 and 20 attempts per second. Per project, allow 10 open previews " +
                "per actor and 100 overall. Each server allows 30 requests per minute per actor and project.",
            "Deliveries_List" => "Exact IDs and stored type. includeSummary adds project totals and all six status counts after every filter except status. Creation dates refer to the delivery.",
            "Deliveries_Get" => "Returns stored payload, attempt count and current endpoint information. Render payload as untrusted text.",
            "Deliveries_UnreadDeadLetters" => "Shared project count of dead letters with no first reader.",
            "Deliveries_MarkAllDeadLettersRead" => "Marks every unread dead letter in this project as read for the team. Preserves previous readers, timestamps and delivery history. Returns the remaining unread count.",
            "Deliveries_MarkDeadLetterRead" => "Records the first reader and UTC time for the project. Repeating the request preserves both. Returns the remaining unread count. Other delivery statuses return 409.",
            "Deliveries_Replay" => "Delivered, Failed or DeadLetter only. Project and destination must be active for new work. Optional Idempotency-Key reuses the original queued receipt for 24 hours per caller, project and source.",
            "Endpoints_GetEndpoint" => "hasDeliveryHistory is advisory. Deletion rechecks the constraint.",
            "Endpoints_DeleteEndpoint" => "409 endpoint_has_deliveries preserves history. Deactivate instead.",
            "Endpoints_SubscribeToEvent" or "Endpoints_UpdateSubscription" => "Event types are trimmed and lowercased, maximum 100 characters. Duplicate returns 409 subscription_exists.",
            "ApiKeys_RotateApiKey" => "Active project only. Save the replacement once. previousKey.revokedAt is the committed one-hour deadline. Repeat rotation returns 409.",
            "ApiKeys_CreateApiKey" or "Endpoints_CreateEndpoint" => "Active project only. Store the one-time secret securely.",
            "Directories_Projects" => "Search name or ID. statusCounts ignores status.",
            "Directories_Endpoints" => "Read-only. Search description, URL or ID in the body only. statusCounts ignores status.",
            "Directories_Keys" => "Read-only. Search public prefix or key ID only. typeCounts ignores type. nextChangeAt covers all project keys.",
            "Directories_Members" => "Search full name or user ID. rosterTotal includes inactive memberships and ignores filters.",
            "Directories_Invitations" => "Search invitation or invitee ID. pendingTotal and nextChangeAt cover all pending invitations, excluding expiry at asOf.",
            "Directories_Subscriptions" => "Search event type or subscription ID within both parents.",
            _ => ""
        });
        if (controller == "Directories" || id is "Events_List" or "Deliveries_List" or "Recovery_DeadLetters" or "Recovery_RelatedDeliveries" or "Recovery_History")
            op.Description += " Pages start at 1, default size 25, maximum 100. Dates tie-break by ascending ID. " +
                (controller == "Directories" ? "Trimmed case-insensitive literal substring search." : "RFC 3339 with offset. Inclusive start, exclusive end.");
        foreach (var parameter in op.Parameters?.OfType<OpenApiParameter>() ?? [])
        {
            if (parameter.In == ParameterLocation.Query)
            {
                parameter.Name = JsonNamingPolicy.CamelCase.ConvertName(parameter.Name!);
                if (parameter.Schema is OpenApiSchema schema)
                    DescribeField(schema, parameter.Name, controller == "Deliveries" ? controller : action);
            }
            if (parameter.In == ParameterLocation.Header && parameter.Schema is OpenApiSchema header)
            {
                parameter.Required = publish || id is "Recovery_Confirm" or "Recovery_ConfirmDestination";
                header.MinLength = 1;
                header.MaxLength = 200;
                parameter.Example = "order-42";
            }
        }
        if (op.RequestBody?.Content?.TryGetValue("application/json", out var body) == true)
            body.Example = id switch
            {
                "Auth_Edit" => new JsonObject { ["firstName"] = "Ella" },
                "Recovery_Confirm" => new JsonObject { ["previewId"] = "8ec0ff18-2171-459d-8fba-8b292be246e0" },
                "Recovery_ConfirmDestination" => new JsonObject { ["destinationRevision"] = "f6ffea9b-bbae-43fd-9d3b-9daabbfec351", ["expectedVersion"] = 7 },
                "Recovery_Preview" => new JsonObject { ["endpointId"] = "efa812d0-4fab-4c37-a89b-c4e608fcaac1",
                    ["range"] = "3h", ["timeField"] = "deadLetteredAt", ["speed"] = "Standard" },
                "Directories_Endpoints" => new JsonObject { ["q"] = "inventory", ["status"] = "Active" },
                "Directories_Keys" => new JsonObject { ["type"] = "Live", ["status"] = "GracePeriod" },
                "ApiKeys_RotateApiKey" => new JsonObject { ["isLive"] = true },
                "Events_CreateEvent" => new JsonObject { ["eventType"] = "order.placed", ["payload"] = new JsonObject { ["id"] = 42 } },
                _ => null
            };

        context.Document!.Components ??= new();
        context.Document.Components.Schemas ??= new Dictionary<string, IOpenApiSchema>();
        if (!context.Document.Components.Schemas.ContainsKey(nameof(ApiProblem)))
            context.Document.Components.Schemas[nameof(ApiProblem)] =
                await context.GetOrCreateSchemaAsync(typeof(ApiProblem), cancellationToken: ct);
        var problem = new OpenApiSchemaReference(nameof(ApiProblem), context.Document);
        var statuses = new List<int> { 400, 500 };
        if (id is "Recovery_Preview" or "Recovery_Confirm" or "Recovery_ConfirmDestination") statuses.Add(429);
        if (id == "Recovery_Items") statuses.Add(409);
        if (id is "Recovery_Confirm" or "Recovery_Preview") statuses.Add(503);
        if (jwt || publish || action == "Refresh") statuses.Add(401);
        if (op.RequestBody != null) statuses.Add(415);
        if (!auth && id is not ("Projects_GetProjects" or "Projects_CreateProject"))
            statuses.AddRange([403, 404]);
        if (context.Description.HttpMethod != "GET" && controller != "Directories" && action is not ("Logout" or "Refresh" or "MarkAllDeadLettersRead"))
        {
            if (action is not ("Edit" or "Login")) statuses.Add(409);
            if (context.Description.HttpMethod != "DELETE" && action is not ("Replay" or "MarkDeadLetterRead" or "Preview" or "Confirm" or "ConfirmDestination")) statuses.Add(422);
        }
        foreach (var status in statuses)
            op.Responses![status.ToString()] = new OpenApiResponse
            {
                Description = ReasonPhrases.GetReasonPhrase(status) + (status is 401 or 403 ? ". Authentication challenges may be empty." : ""),
                Content = new Dictionary<string, OpenApiMediaType> { ["application/problem+json"] = new OpenApiMediaType { Schema = problem } }
            };
        if (controller == "Recovery" && op.Responses!.GetValueOrDefault("202")?.Content?.TryGetValue("application/json", out var receipt) == true)
            receipt.Example = ReplayExamples.For(action!);
        if (op.Responses!.GetValueOrDefault("202")?.Content?.TryGetValue("application/json", out var queued) == true && publish)
            queued.Example = JsonNode.Parse("""{"eventId":"efa812d0-4fab-4c37-a89b-c4e608fcaac1","createdAt":"2026-12-23T12:00:00Z","deliveryCount":1}""");
        if (op.Responses!.GetValueOrDefault("202") is OpenApiResponse accepted)
            accepted.Headers = new Dictionary<string, IOpenApiHeader> { ["Location"] = new OpenApiHeader
                { Description = "Detail URL, requiring a member JWT.", Schema = new OpenApiSchema { Type = JsonSchemaType.String } } };
        if (op.Responses!.GetValueOrDefault("200")?.Content?.TryGetValue("application/json", out var success) == true)
            success.Example = id switch
            {
                _ when controller == "Recovery" => ReplayExamples.For(action!),
                "Auth_Edit" => JsonNode.Parse("""{"userId":"efa812d0-4fab-4c37-a89b-c4e608fcaac1","email":"ella@example.com","firstName":"Ella","lastName":"Davis","roles":[]}"""),
                "Directories_Projects" or "Directories_Endpoints" => JsonNode.Parse("""{"items":[],"page":1,"pageSize":25,"totalCount":0,"statusCounts":{"All":0,"Active":0,"Inactive":0},"asOf":"2026-12-23T12:00:00Z"}"""),
                _ => null
            };
    }

    private static string Permission(string controller, string action) => (controller, action) switch
    {
        ("Auth", "Me" or "Edit" or "Secure") or ("Projects", "GetProjects" or "CreateProject") or ("Directories", "Projects") => "Signed-in user.",
        ("Auth", "Refresh" or "Logout") => "Browser refresh cookie.",
        ("Auth", _) => "Public.",
        ("Events", "CreateEvent") => "Live project API key only.",
        ("Recovery", "Preview" or "Confirm" or "ConfirmDestination") => "Owner, Admin or Developer.",
        ("Recovery", _) => "Active project member.",
        ("Projects", "UpdateProject") or ("Deliveries", "Replay" or "MarkDeadLetterRead" or "MarkAllDeadLettersRead") => "Owner, Admin or Developer.",
        ("ProjectMembers", "TransferOwnership") => "Owner only. Target must be an active Admin.",
        ("ProjectInvitations", "Get") => "Invitee or active project manager.",
        ("ProjectInvitations", "Incoming" or "Accept" or "Decline") => "Invited account only.",
        ("ProjectMembers", "List" or "Get") or ("Endpoints", "GetEndpoint" or "GetEndpoints")
            or ("Projects", "GetProjectById" or "Overview") or ("Directories", "Endpoints" or "Members")
            or ("Deliveries" or "Events", _) => "Active project member.",
        ("ProjectMembers" or "ProjectInvitations", _) => "Owner or Admin. Only the owner can manage admins or admin invitations.",
        _ => "Owner or Admin."
    };

    private static void DescribeField(OpenApiSchema schema, string name, string list)
    {
        void Choices(params string[] values) => schema.Enum = values.Select(v => (JsonNode)JsonValue.Create(v)!).ToList();
        switch (name)
        {
            case "page": schema.Type = JsonSchemaType.Integer; schema.Pattern = null; schema.Minimum = "1"; schema.Maximum = "1000000"; schema.Default = 1; break;
            case "pageSize": schema.Type = JsonSchemaType.Integer; schema.Pattern = null; schema.Minimum = "1"; schema.Maximum = "100"; schema.Default = 25; break;
            case "q": schema.MaxLength = list switch { "Endpoints" => 2048, "Invitations" or "Keys" => 36, "Subscriptions" => 100, _ => 200 }; break;
            case "type": Choices("Live", "Test"); break;
            case "role": Choices(list == "Invitations" ? ["Admin", "Developer", "ReadOnly"] : Enum.GetNames<ProjectMembershipRole>()); break;
            case "status" when list == "History": Choices(Enum.GetNames<ReplayBatchStatus>()); break;
            case "outcome" when list == "Items": Choices([.. Enum.GetNames<ReplayItemStatus>(), "Remaining"]); break;
            case "outcome": Choices(Enum.GetNames<ReplayItemStatus>()); break;
            case "startedFrom" or "startedBefore": schema.Format = "date-time"; break;
            case "status":
                if (list == "Deliveries") Choices(Enum.GetNames<DeliveryStatus>());
                else if (list == "Keys") Choices("Active", "GracePeriod", "Revoked");
                else Choices("Active", "Inactive");
                break;
            case "sortBy" when list == "DeadLetters": Choices("deadLetteredAt", "createdAt"); break;
            case "sortBy" when list == "History": Choices("startedAt"); schema.Default = "startedAt"; break;
            case "sortBy" when list == "Items": Choices("position"); schema.Default = "position"; break;
            case "sortBy": var field = list == "Invitations" ? "expiresAt" : "createdAt"; Choices(field); schema.Default = field; break;
            case "range": Choices("15m", "30m", "1h", "3h", "6h", "12h", "24h", "7d"); break;
            case "timeField": Choices("deadLetteredAt", "createdAt"); schema.Default = "deadLetteredAt"; break;
            case "recovery": Choices(Enum.GetNames<RecoveryStatus>()); break;
            case "speed": Choices("Slow", "Standard", "Fast"); schema.Default = "Standard"; break;
            case "from" or "before": schema.Format = "date-time"; break;
            case "direction": Choices("asc", "desc"); schema.Default = list is "Members" or "Invitations" or "Items" ? "asc" : "desc"; break;
            case "createdFrom" or "createdBefore": schema.Format = "date-time"; break;
        }
    }
}
