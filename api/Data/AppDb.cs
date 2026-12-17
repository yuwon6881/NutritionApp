using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Data;

public sealed class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public Guid? CurrentUser { get; set; }
    public bool MaintenanceAccess { get; set; }
    public DbSet<PersonalApiToken> PersonalApiTokens => Set<PersonalApiToken>();
    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<Session> Sessions => Set<Session>();
    public DbSet<DiaryEntry> Entries => Set<DiaryEntry>();
    public DbSet<Food> Foods => Set<Food>();
    public DbSet<PublicFoodProduct> PublicFoodProducts => Set<PublicFoodProduct>();
    public DbSet<Weight> Weights => Set<Weight>();
    public DbSet<DayStatus> Days => Set<DayStatus>();
    public DbSet<AcceptedPlan> Plans => Set<AcceptedPlan>();
    public DbSet<CheckInDecision> CheckIns => Set<CheckInDecision>();
    public DbSet<PhaseDecision> PhaseDecisions => Set<PhaseDecision>();
    public DbSet<MutationReceipt> Receipts => Set<MutationReceipt>();
    public DbSet<ScanJob> Scans => Set<ScanJob>();
    public DbSet<AiUsage> Usage => Set<AiUsage>();
    public DbSet<PhysiquePhoto> Photos => Set<PhysiquePhoto>();
    public DbSet<PhotoObjectDeletion> PhotoObjectDeletions => Set<PhotoObjectDeletion>();
    public DbSet<BodyRecord> BodyRecords => Set<BodyRecord>();
    public DbSet<DailyExpenditureEstimate> ExpenditureEstimates => Set<DailyExpenditureEstimate>();
    public DbSet<GoogleHealthConnection> GoogleHealthConnections => Set<GoogleHealthConnection>();
    public DbSet<GoogleHealthOAuthState> GoogleHealthOAuthStates => Set<GoogleHealthOAuthState>();
    public DbSet<GoogleHealthWeightSyncWork> GoogleHealthWeightSyncWork => Set<GoogleHealthWeightSyncWork>();
    public DbSet<GoogleHealthNutritionSyncWork> GoogleHealthNutritionSyncWork => Set<GoogleHealthNutritionSyncWork>();
    public DbSet<GoogleHealthBodyFatSyncWork> GoogleHealthBodyFatSyncWork => Set<GoogleHealthBodyFatSyncWork>();
    public DbSet<IntegrationGrant> IntegrationGrants => Set<IntegrationGrant>();
    public DbSet<WorkoutSummaryCache> WorkoutSummaries => Set<WorkoutSummaryCache>();
    public DbSet<NutritionPushSubscription> NutritionPushSubscriptions => Set<NutritionPushSubscription>();
    public DbSet<NutritionCheckInReminderPreference> NutritionCheckInReminderPreferences => Set<NutritionCheckInReminderPreference>();
    public DbSet<NutritionPushReminderDelivery> NutritionPushReminderDeliveries => Set<NutritionPushReminderDelivery>();
    public DbSet<AiConversation> AiConversations => Set<AiConversation>();
    public DbSet<AiConversationTurn> AiConversationTurns => Set<AiConversationTurn>();

    protected override void OnModelCreating(ModelBuilder m)
    {
        var personalToken = m.Entity<PersonalApiToken>();
        personalToken.HasQueryFilter(x => x.UserId == CurrentUser);
        personalToken.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        personalToken.HasIndex(x => x.Hash).IsUnique();
        personalToken.HasIndex(x => x.ExpiresAt);
        personalToken.Property(x => x.Name).HasMaxLength(80);
        personalToken.Property(x => x.Hash).HasMaxLength(64);
        m.Entity<AppUser>().HasIndex(x => x.IdentitySubject).IsUnique();
        m.Entity<AppUser>().Property(x => x.DisplayName).HasMaxLength(120);
        m.Entity<AppUser>().Property(x => x.CheckInWeekday).HasDefaultValue(1);
        m.Entity<AppUser>().Property(x => x.MissingDayAction).HasDefaultValue("ask");
        m.Entity<AppUser>().Property(x => x.WeightGoalMetric).HasDefaultValue("scale");
        m.Entity<Food>().Property(x => x.PortionsJson).HasDefaultValue("[]");
        m.Entity<Food>().Property(x => x.Measure).HasDefaultValue(Measures.Grams).HasMaxLength(2);
        m.Entity<DiaryEntry>().Property(x => x.Measure).HasDefaultValue(Measures.Grams).HasMaxLength(2);
        m.Entity<Weight>().Property(x => x.Context).HasMaxLength(32);
        m.Entity<Weight>().Property(x => x.Source).HasMaxLength(16).HasDefaultValue(WeightSources.Manual);
        m.Entity<Weight>().Property(x => x.ExternalId).HasMaxLength(256);
        m.Entity<Weight>().ToTable("Weights", table =>
            table.HasCheckConstraint("CK_Weights_Source", "\"Source\" IN ('manual', 'google_health')"));
        m.Entity<GoogleHealthConnection>().Property(x => x.WeightImportFailureCode).HasMaxLength(64);
        m.Entity<GoogleHealthConnection>().Property(x => x.WeightImportFailureMessage).HasMaxLength(300);
        m.Entity<PublicFoodProduct>().HasKey(x => new { x.ProviderId, x.Code });
        m.Entity<PublicFoodProduct>().Property(x => x.ProviderId).HasMaxLength(32);
        m.Entity<PublicFoodProduct>().HasIndex(x => x.ExpiresAt);
        m.Entity<Session>().HasKey(x => x.Hash);
        m.Entity<Session>().HasIndex(x => x.Expires);
        m.Entity<MutationReceipt>().HasKey(x => new { x.UserId, x.Id });
        m.Entity<MutationReceipt>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<AiUsage>().HasKey(x => new { x.UserId, x.Date });
        m.Entity<AiUsage>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<DailyExpenditureEstimate>().HasKey(x => new { x.UserId, x.Date });
        m.Entity<DailyExpenditureEstimate>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<GoogleHealthConnection>().HasKey(x => x.UserId);
        m.Entity<GoogleHealthConnection>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<GoogleHealthConnection>().HasIndex(x => x.GoogleIdHash).IsUnique();
        m.Entity<GoogleHealthConnection>().Property(x => x.Revision).IsConcurrencyToken();
        m.Entity<GoogleHealthOAuthState>().HasKey(x => x.State);
        m.Entity<GoogleHealthOAuthState>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<GoogleHealthOAuthState>().HasIndex(x => x.ExpiresAt);
        m.Entity<GoogleHealthWeightSyncWork>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<GoogleHealthWeightSyncWork>().HasIndex(x => new { x.UserId, x.WeightId }).IsUnique();
        m.Entity<GoogleHealthWeightSyncWork>().HasIndex(x => new { x.ProcessingState, x.NextAttemptAt });
        m.Entity<GoogleHealthNutritionSyncWork>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<GoogleHealthNutritionSyncWork>().HasIndex(x => new { x.UserId, x.EntryId }).IsUnique();
        m.Entity<GoogleHealthNutritionSyncWork>().HasIndex(x => new { x.ProcessingState, x.NextAttemptAt });
        m.Entity<GoogleHealthBodyFatSyncWork>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<GoogleHealthBodyFatSyncWork>().HasIndex(x => new { x.UserId, x.BodyRecordId }).IsUnique();
        m.Entity<GoogleHealthBodyFatSyncWork>().HasIndex(x => new { x.ProcessingState, x.NextAttemptAt });
        m.Entity<NutritionPushSubscription>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<NutritionPushSubscription>().HasKey(x => x.Id);
        m.Entity<NutritionPushSubscription>().Property(x => x.DeviceId).HasMaxLength(200);
        m.Entity<NutritionPushSubscription>().Property(x => x.Platform).HasMaxLength(16).HasDefaultValue("web");
        m.Entity<NutritionPushSubscription>().Property(x => x.FcmToken).HasMaxLength(4096);
        m.Entity<NutritionPushSubscription>().HasIndex(x => new { x.UserId, x.DeviceId }).IsUnique();
        m.Entity<NutritionPushSubscription>().HasIndex(x => x.UpdatedAt);
        m.Entity<NutritionCheckInReminderPreference>().HasKey(x => x.UserId);
        m.Entity<NutritionCheckInReminderPreference>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<NutritionCheckInReminderPreference>().Property(x => x.TimeZoneId).HasMaxLength(120);
        m.Entity<NutritionCheckInReminderPreference>().Property(x => x.LocalTime).HasColumnType("time without time zone");
        m.Entity<NutritionCheckInReminderPreference>().HasIndex(x => new { x.Enabled, x.Weekday, x.LocalTime });
        m.Entity<NutritionPushReminderDelivery>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<NutritionPushReminderDelivery>().Property(x => x.DeviceId).HasMaxLength(200);
        m.Entity<NutritionPushReminderDelivery>().Property(x => x.Status).HasMaxLength(16);
        m.Entity<NutritionPushReminderDelivery>().Property(x => x.LeaseId).HasMaxLength(32);
        m.Entity<NutritionPushReminderDelivery>().Property(x => x.LeaseId).IsConcurrencyToken();
        m.Entity<NutritionPushReminderDelivery>().HasIndex(x => new { x.UserId, x.DeviceId, x.ReminderDate })
            .HasDatabaseName("IX_NutritionPushReminderDeliveries_User_Device_Date")
            .IsUnique();
        m.Entity<NutritionPushReminderDelivery>().HasIndex(x => new { x.Status, x.NextAttemptAt, x.LeaseUntil });
        m.Entity<NutritionPushReminderDelivery>().HasIndex(x => x.ExpiresAt);
        m.Entity<NutritionCheckInReminderPreference>().ToTable("NutritionCheckInReminderPreferences", table =>
            table.HasCheckConstraint("CK_NutritionCheckInReminderPreferences_Weekday", "\"Weekday\" >= 0 AND \"Weekday\" <= 6"));
        m.Entity<NutritionPushReminderDelivery>().ToTable("NutritionPushReminderDeliveries", table =>
        {
            table.HasCheckConstraint("CK_NutritionPushReminderDeliveries_Status", "\"Status\" IN ('sending', 'retry', 'sent', 'disabled', 'failed')");
            table.HasCheckConstraint("CK_NutritionPushReminderDeliveries_Attempts", "\"Attempts\" >= 0");
        });
        // Deleting an account must take its sessions, idempotency receipts, and usage counters with it.
        OwnedByUser<Session>(m); OwnedByUser<MutationReceipt>(m); OwnedByUser<AiUsage>(m); OwnedByUser<DailyExpenditureEstimate>(m);
        OwnedByUser<GoogleHealthConnection>(m); OwnedByUser<GoogleHealthOAuthState>(m); OwnedByUser<GoogleHealthWeightSyncWork>(m);
        OwnedByUser<GoogleHealthNutritionSyncWork>(m); OwnedByUser<GoogleHealthBodyFatSyncWork>(m);
        OwnedByUser<NutritionPushSubscription>(m); OwnedByUser<NutritionCheckInReminderPreference>(m); OwnedByUser<NutritionPushReminderDelivery>(m);
        Configure<IntegrationGrant>(m); Configure<WorkoutSummaryCache>(m);
        m.Entity<IntegrationGrant>().HasIndex(x => new { x.UserId, x.Peer }).IsUnique();
        m.Entity<WorkoutSummaryCache>().HasIndex(x => x.UserId).IsUnique();
        Configure<DiaryEntry>(m); Configure<Food>(m); Configure<Weight>(m); Configure<GoogleHealthWeightSyncWork>(m);
        Configure<GoogleHealthNutritionSyncWork>(m); Configure<GoogleHealthBodyFatSyncWork>(m);
        Configure<DayStatus>(m); Configure<AcceptedPlan>(m); Configure<CheckInDecision>(m); Configure<PhaseDecision>(m); Configure<ScanJob>(m);
        Configure<PhysiquePhoto>(m); Configure<PhotoObjectDeletion>(m);
        m.Entity<PhotoObjectDeletion>().HasIndex(x => new { x.Status, x.NextAttemptAt, x.Id });
        Configure<BodyRecord>(m);
        m.Entity<BodyRecord>().HasIndex(x=>new {x.UserId,x.Deleted,x.Date,x.CreationOrder});
        m.Entity<BodyRecord>().HasIndex(x=>new {x.UserId,x.Deleted,x.DeletedAt,x.Id});
        m.Entity<BodyRecord>().HasIndex(x=>new {x.UserId,x.CreationOrder}).IsUnique();
        m.Entity<BodyRecord>().OwnsOne(x=>x.Measurements, owned=>
        {
            foreach(var field in typeof(BodyMeasurements).GetProperties())
                owned.Property(field.Name).HasColumnName(field.Name);
        });
        m.Entity<BodyRecord>().Navigation(x=>x.Measurements).IsRequired();
        // SetId remains a compatibility relationship by identity only: legacy photo sets
        // predate BodyRecord rows, so a database FK would reject their migration and
        // account deletion. The service enforces the account-owned association.
        m.Entity<PhysiquePhoto>().HasIndex(x=>new { x.UserId,x.Date });
        m.Entity<PhysiquePhoto>().HasIndex(x=>new { x.UserId,x.SetId });
        // Serves the keyset walk and the used-bytes total as index-only reads however many photos accumulate.
        m.Entity<PhysiquePhoto>().HasIndex(x=>new { x.UserId,x.Deleted,x.Status,x.Date,x.SetId }).IncludeProperties(x=>x.Bytes);
        // The hourly sweep only ever looks at the few rows still in flight.
        m.Entity<PhysiquePhoto>().HasIndex(x=>new { x.Status,x.Created }).HasFilter("\"Status\" IN ('deleting','uploading')");
        m.Entity<MutationReceipt>().HasIndex(x=>x.Created);
        m.Entity<DiaryEntry>().HasIndex(x => new { x.UserId, x.Date });
        m.Entity<Food>().HasIndex(x => new { x.UserId, x.Barcode, x.Deleted });
        m.Entity<Food>().HasIndex(x => new { x.UserId, x.Deleted, x.DeletedAt, x.Id });
        m.Entity<Weight>().HasIndex(x => new { x.UserId, x.Date }).IsUnique();
        m.Entity<DayStatus>().HasIndex(x => new { x.UserId, x.Date }).IsUnique();
        m.Entity<AcceptedPlan>().HasIndex(x => new { x.UserId, x.Date });
        m.Entity<AcceptedPlan>().Property(x => x.CheckInWeekday).HasDefaultValue(1);
        m.Entity<CheckInDecision>().HasIndex(x => new { x.UserId, x.WeekStart });
        m.Entity<CheckInDecision>().Property(x => x.CheckInWeekday).HasDefaultValue(1);
        m.Entity<PhaseDecision>().HasIndex(x => new { x.UserId, x.ProfileRevision }).IsUnique();
        m.Entity<ScanJob>().HasIndex(x => x.Created);
        m.Entity<ScanJob>().Property(x => x.NotifyDeviceId).HasMaxLength(200);
        m.Entity<DailyExpenditureEstimate>().HasIndex(x => new { x.UserId, x.Date });
        m.Entity<DailyExpenditureEstimate>().HasIndex(x => new { x.UserId, x.SourceRevision });
        m.Entity<DailyExpenditureEstimate>().ToTable("DailyExpenditureEstimates", table =>
        {
            table.HasCheckConstraint("CK_DailyExpenditureEstimates_Confidence", "\"Confidence\" >= 0 AND \"Confidence\" <= 1");
            table.HasCheckConstraint("CK_DailyExpenditureEstimates_Expenditure", "\"Expenditure\" IS NULL OR \"Expenditure\" >= 0");
            table.HasCheckConstraint("CK_DailyExpenditureEstimates_SuggestedCalories", "\"SuggestedCalories\" IS NULL OR \"SuggestedCalories\" >= 0");
        });

        m.Entity<AiConversation>().HasKey(x => x.Id);
        m.Entity<AiConversation>().Property(x => x.Version).IsConcurrencyToken();
        m.Entity<AiConversation>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<AiConversation>().HasIndex(x => x.UserId).IsUnique();
        m.Entity<AiConversation>().HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);

        m.Entity<AiConversationTurn>().HasKey(x => x.Id);
        m.Entity<AiConversationTurn>().HasIndex(x => x.CreatedAt);
        m.Entity<AiUsage>().HasIndex(x => x.Date);
        m.Entity<AiConversationTurn>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<AiConversationTurn>().HasIndex(x => new { x.ConversationId, x.ClientTurnId }).IsUnique();
        m.Entity<AiConversationTurn>().HasIndex(x => new { x.ConversationId, x.CreatedAt });
        m.Entity<AiConversationTurn>().HasOne(x => x.Conversation).WithMany(x => x.Turns).HasForeignKey(x => x.ConversationId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<AiConversationTurn>().HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
    private static void OwnedByUser<T>(ModelBuilder m) where T : class
        => m.Entity<T>().HasOne<AppUser>().WithMany().HasForeignKey("UserId").OnDelete(DeleteBehavior.Cascade);
    private void Configure<T>(ModelBuilder m) where T : OwnedRecord
    {
        m.Entity<T>().HasBaseType((Type?)null);
        m.Entity<T>().HasKey(x => new { x.UserId, x.Id });
        m.Entity<T>().HasQueryFilter(x => x.UserId == CurrentUser);
        m.Entity<T>().Property(x => x.Revision).IsConcurrencyToken();
        OwnedByUser<T>(m);
    }
    public override Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        foreach (var entry in ChangeTracker.Entries<PersonalApiToken>().Where(e => e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
            if (CurrentUser != entry.Entity.UserId || entry.Property(x => x.UserId).IsModified)
                throw new InvalidOperationException("Personal API token ownership violation.");
        foreach (var entry in ChangeTracker.Entries<OwnedRecord>().Where(e => e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
        {
            if (!MaintenanceAccess && (CurrentUser == null || entry.Entity.UserId != CurrentUser))
                throw new InvalidOperationException("Record ownership violation.");
            if (entry.State != EntityState.Added && entry.Property(x => x.UserId).IsModified)
                throw new InvalidOperationException("Record ownership cannot change.");
        }
        foreach(var entry in ChangeTracker.Entries<MutationReceipt>().Where(e=>e.State is EntityState.Added or EntityState.Modified))
            if(entry.Entity.UserId!=CurrentUser) throw new InvalidOperationException("Receipt ownership violation.");
        foreach(var entry in ChangeTracker.Entries<AiUsage>().Where(e=>e.State is EntityState.Added or EntityState.Modified))
            if(!MaintenanceAccess&&entry.Entity.UserId!=CurrentUser) throw new InvalidOperationException("Usage ownership violation.");
        foreach(var entry in ChangeTracker.Entries<DailyExpenditureEstimate>().Where(e=>e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
            if(!MaintenanceAccess&&entry.Entity.UserId!=CurrentUser) throw new InvalidOperationException("Trajectory ownership violation.");
        foreach(var entry in ChangeTracker.Entries<GoogleHealthConnection>().Where(e=>e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
            if(!MaintenanceAccess&&entry.Entity.UserId!=CurrentUser) throw new InvalidOperationException("Google Health connection ownership violation.");
        foreach(var entry in ChangeTracker.Entries<GoogleHealthOAuthState>().Where(e=>e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
            if(!MaintenanceAccess&&entry.Entity.UserId!=CurrentUser) throw new InvalidOperationException("OAuth state ownership violation.");
        foreach(var entry in ChangeTracker.Entries<GoogleHealthWeightSyncWork>().Where(e=>e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
            if(!MaintenanceAccess&&entry.Entity.UserId!=CurrentUser) throw new InvalidOperationException("Google Health weight work ownership violation.");
        foreach(var entry in ChangeTracker.Entries<NutritionPushSubscription>().Where(e=>e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
            if(!MaintenanceAccess&&entry.Entity.UserId!=CurrentUser) throw new InvalidOperationException("Nutrition push subscription ownership violation.");
        foreach(var entry in ChangeTracker.Entries<NutritionCheckInReminderPreference>().Where(e=>e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
            if(!MaintenanceAccess&&entry.Entity.UserId!=CurrentUser) throw new InvalidOperationException("Nutrition reminder preference ownership violation.");
        foreach(var entry in ChangeTracker.Entries<NutritionPushReminderDelivery>().Where(e=>e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
            if(!MaintenanceAccess&&entry.Entity.UserId!=CurrentUser) throw new InvalidOperationException("Nutrition push delivery ownership violation.");
        foreach (var entry in ChangeTracker.Entries<AiConversation>().Where(e => e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
            if (!MaintenanceAccess && (CurrentUser == null || entry.Entity.UserId != CurrentUser)) throw new InvalidOperationException("Conversation ownership violation.");
        foreach (var entry in ChangeTracker.Entries<AiConversationTurn>().Where(e => e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
            if (!MaintenanceAccess && (CurrentUser == null || entry.Entity.UserId != CurrentUser)) throw new InvalidOperationException("Turn ownership violation.");
        return base.SaveChangesAsync(cancellationToken);
    }
}
