using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using Chartmaker.Api.Endpoints;

namespace Chartmaker.Api.Tests.Infrastructure;

/// <summary>Small helpers for calling the API in tests.</summary>
public static class TestApi
{
    public static readonly JsonSerializerOptions Json = CreateOptions();

    private static JsonSerializerOptions CreateOptions()
    {
        var o = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        o.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
        return o;
    }

    public static async Task<DefinitionDto> CreateAsync(
        HttpClient client, string type, string name, object? body = null, string[]? tags = null, string? description = null, string? visibility = null)
    {
        var response = await client.PostAsJsonAsync("/api/definitions", new
        {
            type,
            name,
            description,
            tags,
            visibility,
            body = body ?? DefaultBody(type),
        }, Json);
        await ExpectAsync(response, HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<DefinitionDto>(Json))!;
    }

    public static object DefaultBody(string type) => type switch
    {
        "chart" => new { mark = "bar", title = "Hours by week" },
        "dashboard" => new { panels = new[] { new { id = "p1" } } },
        _ => new { setting = true },
    };

    public static async Task<T> ReadAsync<T>(HttpResponseMessage response) => (await response.Content.ReadFromJsonAsync<T>(Json))!;

    public static async Task<JsonNode> ReadNodeAsync(HttpResponseMessage response) => JsonNode.Parse(await response.Content.ReadAsStringAsync())!;

    /// <summary>Asserts the status code, showing the response body on failure.</summary>
    public static async Task ExpectAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        if (response.StatusCode != expected)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.Fail($"Expected {(int)expected} {expected} but got {(int)response.StatusCode} {response.StatusCode}: {body}");
        }
    }

    public static HttpRequestMessage Put(string url, object body, string? ifMatch = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Put, url) { Content = JsonContent.Create(body, options: Json) };
        if (ifMatch is not null)
        {
            request.Headers.TryAddWithoutValidation("If-Match", ifMatch);
        }

        return request;
    }

    public static string Unique(string prefix) => $"{prefix}-{Guid.NewGuid():N}"[..(prefix.Length + 9)];
}
