// OutboxOptionsTests.cs
// Day 20: the crash-simulation switches are honoured only in Development.
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using NSubstitute;

public class OutboxOptionsTests
{
    [Theory]
    [InlineData("Development", true)]
    [InlineData("Production", false)]
    [InlineData("Staging", false)]
    public void SimulationSwitches_SetInConfig_HonouredOnlyInDevelopment(string environment, bool expected)
    {
        var options = Resolve(environment, new()
        {
            ["Outbox:SimulatePublishFailure"] = "true",
            ["Outbox:SimulateCrashAfterPublish"] = "true",
        });

        options.SimulatePublishFailure.Should().Be(expected);
        options.SimulateCrashAfterPublish.Should().Be(expected);
    }

    [Fact]
    public void SimulationSwitches_NotConfigured_DefaultToFalseInDevelopment()
    {
        var options = Resolve("Development", new());

        options.SimulatePublishFailure.Should().BeFalse();
        options.SimulateCrashAfterPublish.Should().BeFalse();
    }

    private static OutboxOptions Resolve(string environment, Dictionary<string, string?> settings)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        var env = Substitute.For<IHostEnvironment>();
        env.EnvironmentName.Returns(environment);

        var services = new ServiceCollection();
        services.AddSingleton(env);
        services.AddOutbox(config);
        return services.BuildServiceProvider().GetRequiredService<IOptions<OutboxOptions>>().Value;
    }
}
