using System.Reflection;
using System.Xml.Linq;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Architecture.Tests;

// The module and onion rules, checked two ways:
//  1. Project references (the .csproj files): catches a forbidden reference even before any code uses it.
//  2. Compiled assembly references (reflection): catches code that uses a project it only reaches
//     transitively, e.g. the Host using a module's Domain type through Infrastructure.
public class ArchitectureTests
{
    private static readonly string[] Modules = ["Identity", "Quotes", "Collections", "Notifications"];
    private static readonly string[] Layers = ["Domain", "Application", "Infrastructure", "Contracts"];
    private const string Host = "Quotes.Host", SharedKernel = "SharedKernel", Messaging = "Messaging";

    private static readonly string SrcDir = Path.Combine(FindCapstoneRoot(), "src");

    // Project name -> names of the projects it references directly.
    private static readonly Dictionary<string, string[]> ProjectRefs =
        Directory.GetFiles(SrcDir, "*.csproj", SearchOption.AllDirectories).ToDictionary(
            p => Path.GetFileNameWithoutExtension(p),
            p => XDocument.Load(p).Descendants("ProjectReference")
                .Select(r => Path.GetFileNameWithoutExtension(r.Attribute("Include")!.Value.Replace('\\', '/')))
                .ToArray());

    private static readonly HashSet<string> OurProjects = [.. ProjectRefs.Keys];

    private static (string Module, string Layer)? Parse(string project) =>
        project.Split('.') is [var m, var l] && Modules.Contains(m) && Layers.Contains(l) ? (m, l) : null;

    private static IEnumerable<string> ModuleProjects(string layer) => Modules.Select(m => $"{m}.{layer}");

    // Our assemblies that `project`'s compiled code actually references.
    private static string[] CompiledRefs(string project) =>
        Assembly.Load(project).GetReferencedAssemblies().Select(a => a.Name!).Where(OurProjects.Contains).ToArray();

    public static TheoryData<string> AllModuleProjects() => [.. Modules.SelectMany(m => Layers.Select(l => $"{m}.{l}"))];
    public static TheoryData<string> AllProjects() => [.. ProjectRefs.Keys.Order()];

    // ---------- shape ----------

    [Fact]
    public void Solution_HasExactlyTheExpectedProjects()
    {
        string[] expected = [Host, SharedKernel, Messaging, .. AllModuleProjects()];

        Assert.Equal(expected.Order(), ProjectRefs.Keys.Order());
    }

    // ---------- onion rule (project references) ----------

    [Theory]
    [MemberData(nameof(AllModuleProjects))]
    public void ProjectReferences_FollowTheOnionRule(string project)
    {
        var (module, layer) = Parse(project)!.Value;
        var otherContracts = Modules.Where(m => m != module).Select(m => $"{m}.Contracts");

        string[] allowed = layer switch
        {
            "Domain" => [SharedKernel],
            "Contracts" => [Messaging],
            "Application" => [$"{module}.Domain", $"{module}.Contracts", Messaging, SharedKernel, .. otherContracts],
            "Infrastructure" => [$"{module}.Application", $"{module}.Contracts", Messaging, SharedKernel, .. otherContracts],
            _ => throw new InvalidOperationException(layer),
        };

        Assert.All(ProjectRefs[project], r => Assert.Contains(r, allowed));
    }

    [Fact]
    public void Domain_ReferencesNothingButSharedKernel_NotEvenEfCoreOrAspNet()
    {
        foreach (var project in ModuleProjects("Domain"))
        {
            Assert.All(ProjectRefs[project], r => Assert.Equal(SharedKernel, r));
            var refs = Assembly.Load(project).GetReferencedAssemblies().Select(a => a.Name!).ToArray();
            Assert.DoesNotContain(refs, r => r.StartsWith("Microsoft.EntityFrameworkCore") || r.StartsWith("Microsoft.AspNetCore"));
            Assert.All(refs.Where(OurProjects.Contains), r => Assert.Equal(SharedKernel, r));
        }
    }

    [Fact]
    public void BuildingBlocks_ReferenceNoModuleAndNoHost()
    {
        Assert.Empty(ProjectRefs[SharedKernel]);
        Assert.Empty(ProjectRefs[Messaging]);
    }

    // ---------- module boundaries ----------

    [Theory]
    [MemberData(nameof(AllProjects))]
    public void NoProject_ReferencesAnotherModuleExceptItsContracts(string project)
    {
        var own = Parse(project)?.Module;
        var crossModule = ProjectRefs[project].Concat(CompiledRefs(project))
            .Select(r => (Ref: r, Parsed: Parse(r)))
            .Where(x => x.Parsed is { } p && p.Module != own && project != Host);

        Assert.All(crossModule, x => Assert.Equal("Contracts", x.Parsed!.Value.Layer));
    }

    [Theory]
    [MemberData(nameof(AllModuleProjects))]
    public void CompiledCode_UsesOnlyAllowedLayers(string project)
    {
        var (module, layer) = Parse(project)!.Value;
        // Compiled code may also use its own inner layers reached transitively (Infrastructure -> Domain).
        string[] ownAllowed = layer switch
        {
            "Domain" => [],
            "Contracts" => [],
            "Application" => [$"{module}.Domain", $"{module}.Contracts"],
            _ => [$"{module}.Application", $"{module}.Domain", $"{module}.Contracts"],
        };

        foreach (var r in CompiledRefs(project))
        {
            if (r is SharedKernel or Messaging) continue;
            var parsed = Parse(r);
            Assert.True(parsed is { Layer: "Contracts" } && parsed.Value.Module != module || ownAllowed.Contains(r),
                $"{project} must not use {r}");
        }
    }

    // ---------- host ----------

    [Fact]
    public void Host_ReferencesOnlyModuleInfrastructure()
    {
        string[] infrastructure = [.. ModuleProjects("Infrastructure")];

        Assert.Equal(infrastructure.Order(), ProjectRefs[Host].Order());                    // every module, nothing else
        Assert.All(CompiledRefs(Host), r => Assert.Contains(r, infrastructure));            // and no transitive shortcuts
    }

    // ---------- registration ----------

    [Theory]
    [MemberData(nameof(ModuleNames))]
    public void EachModule_ExposesOneAddModuleExtension(string module)
    {
        var methods = Assembly.Load($"{module}.Infrastructure").GetExportedTypes()
            .SelectMany(t => t.GetMethods(BindingFlags.Public | BindingFlags.Static))
            .Where(m => m.Name.StartsWith("Add") && m.Name.EndsWith("Module"))
            .ToList();

        var method = Assert.Single(methods);
        Assert.Equal($"Add{module}Module", method.Name);
        Assert.Equal([typeof(IServiceCollection), typeof(IConfiguration)], method.GetParameters().Select(p => p.ParameterType));
        Assert.Equal(typeof(IServiceCollection), method.ReturnType);
    }

    public static TheoryData<string> ModuleNames() => [.. Modules];

    private static string FindCapstoneRoot()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
            if (File.Exists(Path.Combine(dir.FullName, "Quotes.Capstone.slnx"))) return dir.FullName;
        throw new InvalidOperationException("Quotes.Capstone.slnx not found above the test output folder.");
    }
}
