using Chartmaker.Api.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace Chartmaker.Api.Data;

/// <summary>
/// EF Core model for stored definitions. The model is provider-neutral; each provider has a thin subclass so that
/// it gets its own migration set (<c>Data/Migrations/Sqlite</c>, <c>Data/Migrations/SqlServer</c>).
/// Application code always depends on this base type.
/// </summary>
public abstract class ChartmakerDbContext(DbContextOptions options) : DbContext(options)
{
    public const int NameMaxLength = 200;
    public const int DescriptionMaxLength = 2000;
    public const int UserMaxLength = 256;

    public DbSet<Definition> Definitions => Set<Definition>();

    public DbSet<DefinitionVersion> DefinitionVersions => Set<DefinitionVersion>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);

        var typeConverter = new ValueConverter<DefinitionType, string>(t => t.ToWire(), s => WireNames.ParseType(s));
        var visibilityConverter = new ValueConverter<Visibility, string>(v => v.ToWire(), s => WireNames.ParseVisibility(s));

        modelBuilder.Entity<Definition>(e =>
        {
            e.ToTable("Definitions");
            e.HasKey(d => d.Id);
            e.Property(d => d.Id).ValueGeneratedNever();
            e.Property(d => d.Type).HasConversion(typeConverter).HasMaxLength(32).IsUnicode(false);
            e.Property(d => d.Name).HasMaxLength(NameMaxLength).IsRequired();
            e.Property(d => d.Description).HasMaxLength(DescriptionMaxLength);
            e.PrimitiveCollection(d => d.Tags);
            e.Property(d => d.BodyJson).IsRequired();
            e.Property(d => d.OwnerId).HasMaxLength(UserMaxLength).IsRequired();
            e.Property(d => d.OwnerName).HasMaxLength(UserMaxLength).IsRequired();
            e.Property(d => d.Visibility).HasConversion(visibilityConverter).HasMaxLength(16).IsUnicode(false);
            e.Property(d => d.Version).IsConcurrencyToken();
            e.HasQueryFilter(d => d.DeletedAt == null);
            e.HasIndex(d => new { d.Type, d.Visibility });
            e.HasIndex(d => new { d.OwnerId, d.Type });
            e.HasIndex(d => d.UpdatedAt);
            e.HasMany(d => d.Versions).WithOne().HasForeignKey(v => v.DefinitionId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<DefinitionVersion>(e =>
        {
            e.ToTable("DefinitionVersions");
            e.HasKey(v => new { v.DefinitionId, v.Version });
            e.Property(v => v.Name).HasMaxLength(NameMaxLength).IsRequired();
            e.Property(v => v.Description).HasMaxLength(DescriptionMaxLength);
            e.PrimitiveCollection(v => v.Tags);
            e.Property(v => v.BodyJson).IsRequired();
            e.Property(v => v.Visibility).HasConversion(visibilityConverter).HasMaxLength(16).IsUnicode(false);
            e.Property(v => v.ChangeKind).HasMaxLength(64).IsUnicode(false).IsRequired();
            e.Property(v => v.ChangedBy).HasMaxLength(UserMaxLength).IsRequired();
            e.Property(v => v.ChangedByName).HasMaxLength(UserMaxLength).IsRequired();
            // No query filter here: versions are only ever read after loading their (soft-delete-filtered) parent.
        });

        // All timestamps are UTC; make sure values read back carry DateTimeKind.Utc (SQLite stores text).
        var utc = new ValueConverter<DateTime, DateTime>(v => v.ToUniversalTime(), v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
        var utcNullable = new ValueConverter<DateTime?, DateTime?>(
            v => v.HasValue ? v.Value.ToUniversalTime() : v,
            v => v.HasValue ? DateTime.SpecifyKind(v.Value, DateTimeKind.Utc) : v);
        foreach (var entity in modelBuilder.Model.GetEntityTypes())
        {
            foreach (var property in entity.GetProperties())
            {
                if (property.ClrType == typeof(DateTime))
                {
                    property.SetValueConverter(utc);
                }
                else if (property.ClrType == typeof(DateTime?))
                {
                    property.SetValueConverter(utcNullable);
                }
            }
        }
    }
}

/// <summary>SQLite flavour (development, tests, small single-server installs).</summary>
public sealed class SqliteChartmakerDbContext(DbContextOptions<SqliteChartmakerDbContext> options) : ChartmakerDbContext(options);

/// <summary>SQL Server flavour (production).</summary>
public sealed class SqlServerChartmakerDbContext(DbContextOptions<SqlServerChartmakerDbContext> options) : ChartmakerDbContext(options);

/// <summary>Design-time factory used by <c>dotnet ef</c> for the SQLite migration set.</summary>
internal sealed class SqliteDesignTimeFactory : IDesignTimeDbContextFactory<SqliteChartmakerDbContext>
{
    public SqliteChartmakerDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<SqliteChartmakerDbContext>().UseSqlite("Data Source=design-time.db").Options);
}

/// <summary>Design-time factory used by <c>dotnet ef</c> for the SQL Server migration set (no connection is opened).</summary>
internal sealed class SqlServerDesignTimeFactory : IDesignTimeDbContextFactory<SqlServerChartmakerDbContext>
{
    public SqlServerChartmakerDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<SqlServerChartmakerDbContext>()
            .UseSqlServer("Server=(localdb)\\design-time;Database=Chartmaker;Trusted_Connection=True;TrustServerCertificate=True")
            .Options);
}
