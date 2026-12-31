export type RecordBase={id:string;revision:number;deleted:boolean};
export type Nutrients={name:string;calories:number;protein:number|null;fat:number|null;carbs:number|null;fiber:number|null;source:string};
/** What a food's per-100 nutrients, servings and portions are measured in; liquids published per 100 ml use 'ml'. */
export type Measure='g'|'ml';
export type Portion={label:string;grams:number};
export type FoodLastPortion={quantity:number;unit:'g'|'serving';portionLabel:string|null;portionGrams:number|null;measure?:Measure};
export type FoodSearchResult=Nutrients&{servingGrams:number;servingCalories?:number|null;portions?:Portion[];code?:string|null;basis?:'per100g'|'unverified';measure?:Measure;logged?:boolean;lastPortion?:FoodLastPortion|null;
  /** Set on a row that is one of the person's own saved foods, merged into search on the device. */
  saved?:'custom'|'recipe'};
export type PortionBasis={quantity:number;unit:'g'|'serving';portionLabel:string|null;portionGrams:number|null;measure?:Measure};
export type Entry=RecordBase&Nutrients&{date:string;time?:string|null;portionLabel?:string|null;portionGrams?:number|null;quantity:number;unit:'g'|'serving';measure?:Measure};
export type Food=RecordBase&Nutrients&{servingGrams:number;measure?:Measure;favourite:boolean;barcode?:string|null;ingredientsJson:string;portionsJson:string;cookedYieldGrams:number|null};
export type WeightContextCode='high_sodium'|'high_carb'|'alcohol'|'poor_sleep'|'stress'|'hard_training'|'bloating'|'menstrual_cycle'|'digestion'|'dehydration'|'low_carb'|'illness'|'travel'|'other_temporary'|'genuine_change'|'unsure';
// An imported weigh-in came from Google Health; any edit makes it the user's own (manual).
export type WeightSource='manual'|'google_health';
export type Weight=RecordBase&{date:string;kg:number;context?:WeightContextCode|null;source?:WeightSource};
export type Day=RecordBase&{date:string;status:'incomplete'|'complete'|'fasting'|'not_logged'};
export type ActivityLevel='none'|'lifting'|'cardio'|'cardio_lifting';
export type Profile={age:number;dateOfBirth:string|null;heightCm:number;weightKg:number;sex:'male'|'female';activity:number;activityLevel?:ActivityLevel|null;goal:'lose'|'maintain'|'gain';maintenance:number|null;proteinGrams:number|null;resistanceTraining:boolean;pregnancyOrBreastfeeding:boolean;medicalNutrition:boolean;timeZone:string;phaseMode?:'open'|'duration'|'weight';phaseStart?:string|null;durationWeeks?:number|null;targetWeightKg?:number|null;phaseStartWeightKg?:number|null;goalRatePercent?:number|null;distributionShares?:number[]|null;energyAdjustmentPercent?:number|null;proteinPercent?:number|null;carbsPercent?:number|null;fatPercent?:number|null;macroPreset?:string|null};
export type ProfileDraft=Omit<Profile,'sex'|'goal'>&{sex:Profile['sex']|'';goal:Profile['goal']|''};
export type GoalProgress={mode:string;goal?:string;percent:number|null;complete:boolean;estimatedFinish:string|null;phaseEnd:string|null;trendWeight:number|null;scaleWeight?:number|null;startWeight?:number|null;targetWeight?:number|null;remaining?:number|null;weeklyChange:number|null;explanation:string;durationReached?:boolean;scaleReached?:boolean;trendReached?:boolean;reachedBy?:string|null;reachedOn?:string|null;awaitingTrend?:boolean;optimisticFinish?:string|null;
  /** At the target already, but this many weigh-ins short of being reached. Worked out on the device. */
  weighInsToConfirm?:number|null};
export type EnergyEvidence={windowDays:number;loggedDays:number;coverage:number;weighIns:number;weighInSpanDays:number;meanIntake:number;slopeKgPerDay:number;noiseKg:number;waterFlaggedDays:number;confidence:number;contextExcluded?:number;contextReinstated?:number;contextSettling?:number;unloggedDays?:number;unloggedMeanIntake?:number|null;unloggedTrendGap?:number|null;lowLoggedDays?:number};
export type PlanDiff={previousCalories:number|null;proposedCalories:number|null;previousExpenditure:number|null;proposedExpenditure:number|null;previousProtein:number|null;proposedProtein:number|null;previousCarbs:number|null;proposedCarbs:number|null;previousFat:number|null;proposedFat:number|null;previousEffectiveGoal:string;proposedEffectiveGoal:string};
/** Which limit set a target: the 100 kcal weekly step or the lowest target Coach gives. */
export type TargetLimit='weekly_step'|'minimum';
/** A weekly change the server left out because it was smaller than Coach applies; kcal is signed. */
export type CoachResult={eligible:boolean;adaptive:boolean;calories:number|null;expenditure:number|null;protein:number|null;fat:number|null;carbs:number|null;explanation:string;version:string;weeklyCalories?:number|null;dailyCalories?:number[]|null;goalRatePercent?:number|null;effectiveGoal?:string;phaseComplete?:boolean;goalProgress?:GoalProgress;evidence?:EnergyEvidence|null;proteinFixed?:boolean;targetLimit?:TargetLimit|null};
export type CoachPreview={revision:number;result:CoachResult;canAccept:boolean;holdReason:string|null;weekStart:string;nextCheckIn:string;changes:PlanDiff|null;evidence:EnergyEvidence|null};
export type Plan=RecordBase&{date:string;inputRevision:number;profileRevision:number;coachingSettingsRevision?:number;cadenceRevision?:number;cadenceChangedDate?:string|null;checkInWeekday?:number;resultJson:string};
export type GoalHistorySnapshot={date:string;profileRevision:number;goal:string;startKg:number|null;scaleKg:number|null;trendKg:number|null;complete:boolean;completedOn?:string|null};
export type CheckInDecision=RecordBase&{weekStart:string;checkInWeekday?:number;date:string;decision:string;inputRevision:number;resultJson:string};
export type PhaseDecision=RecordBase&{date:string;profileRevision:number;reachedBy:string;decision:string};
export type TrajectoryPoint={date:string;revision:number;expenditure:number|null;suggestedCalories:number|null;confidence:number;holdReason:string|null;algorithmVersion:string;trendWeightKg:number|null};
export type AcceptedTargetInterval={start:string;end:string;calories:number|null;weeklyCalories:number|null;dailyCalories:number[]|null;protein?:number|null;carbs?:number|null;fat?:number|null;proteinFixed?:boolean};
export type WeightUnit='kg'|'lb';
export type EnergyUnit='kcal'|'kj';
export type HeightUnit='cm'|'ft-in';
export type MissingDayAction='ask'|'fasting'|'not_logged';
export type WeightGoalMetric='scale'|'trend';
export type UnitPreferences={weight:WeightUnit;energy:EnergyUnit;height:HeightUnit};
export type ProgressTab='weight'|'energy'|'body'|'activity';
export type WeightChartView='both'|'scale'|'trend';
export type EnergyChartView='intake'|'balance'|'maintenance'|'coaching';
export type TodayNutritionView='remaining'|'current';
export type CoachingSettings={checkInWeekday:number;revision:number;changedDate?:string|null;cadenceRevision?:number;cadenceChangedDate?:string|null;weightUnit?:WeightUnit;energyUnit?:EnergyUnit;heightUnit?:HeightUnit;missingDayAction?:MissingDayAction;weightGoalMetric?:WeightGoalMetric;progressTab?:ProgressTab|null;weightChartView?:WeightChartView|null;activityView?:'steps'|'workouts'|null;energyChartView?:EnergyChartView|null;todayNutritionView?:TodayNutritionView|null;weightPeriod?:ProgressPeriod|null;energyPeriod?:ProgressPeriod|null};
export type AppState={id:string;displayName:string;revision:number;profileRevision:number;foodRevision?:number;diaryRevision?:number;trajectoryRevision?:number;bodyRevision?:number;settings?:CoachingSettings;profile:Profile|null;start:string;end:string;entries:Entry[];foods:Food[];weights:Weight[];weightTrendSeed?:Weight[];energyEstimates?:TrajectoryPoint[];acceptedTargetIntervals?:AcceptedTargetInterval[];days:Day[];plans:Plan[];goalHistory?:GoalHistorySnapshot[];checkIns?:CheckInDecision[];phaseDecisions?:PhaseDecision[];trainingSummaries?:TrainingSummary[];trainingSyncedAt?:string|null;workoutConnected?:boolean;workoutWarning?:string|null};
export type DatedDiaryDay={date:string;entries:Entry[];day?:Day;revision:number;fetchedAt:number};
export type DiaryRangeResponse={from:string;to:string;revision:number;entries:Entry[];days:Day[]};
export type BootstrapResponse=Omit<AppState,'foods'|'trainingSummaries'>;
export type FoodsResponse={foods:Food[];revision:number;foodRevision?:number};
export type TrainingResponse={summaries:TrainingSummary[];workoutConnected?:boolean;workoutWarning?:string|null};
export type TrainingSummary={id:string;status:'scheduled'|'in_progress'|'completed'|'upcoming';localDate:string;actualDate?:string|null;startedAt:string|null;finishedAt:string|null;workoutName:string;muscleGroups:string[];workingSetCount:number;externalVolumeKg:number|null;systemVolumeKg:number|null;averageRpe:number|null;programWeek?:number|null;programPosition?:number|null};
/** `holdUntil` is local only: an undoable deletion is not sent before that time (see lib/heldMutations). */
export type Mutation={id:string;kind:'profile'|'settings'|'entry'|'food'|'weight'|'weight_move'|'day';recordId:string;expectedRevision:number;data:unknown;delete:boolean;holdUntil?:number;retryAt?:number};
export type MutationConflict={id:string;mutation:Mutation;message:string;date:string|null;createdAt:number};
export type AiFood={name:string;quantity:number;unit:'g'|'serving';portionLabel?:string|null;portionGrams?:number|null;calories:number;protein:number|null;fat:number|null;carbs:number|null;fiber:number|null;notes:string};
export type AiEstimate={foods:AiFood[];questions:string[];explanation:string};
export type PhysiqueAngle='front'|'side'|'back';
export type PhysiquePhotoDraft={id:string;angle:PhysiqueAngle;imageBase64:string};
export type PhysiqueDraft={id:string;versionId?:string;date:string;photos:PhysiquePhotoDraft[];error?:string;retryAt?:number};
export type PhysiquePhoto={id:string;setId:string;date:string;angle:PhysiqueAngle;bytes:number;status:string;generation?:string|null};
export type BodyMeasurementKey='neckCm'|'shouldersCm'|'chestCm'|'waistCm'|'hipsCm'|'leftBicepsCm'|'rightBicepsCm'|'leftForearmCm'|'rightForearmCm'|'leftThighCm'|'rightThighCm'|'leftCalfCm'|'rightCalfCm'|'bodyFatPercent';
export type BodyMeasurements=Record<BodyMeasurementKey,number|null>;
export type BodyWeightContext={scaleKg:number|null;scaleDate:string|null;trendKg:number|null;trendDate:string|null;capturedAt:string|null;calculationVersion:string|null;provenance:string};
export type BodyPhotoIntent=PhysiquePhotoDraft;
export type BodyRecord={id:string;date:string;creationOrder:number;revision:number;deleted:boolean;created:string;updated:string;measurements:BodyMeasurements;weightContext:BodyWeightContext;photos:PhysiquePhoto[]};
export type BodyPage={accountId:string;revision:number;configured:boolean;usedBytes:number;maxBytes:number;records:BodyRecord[];nextCursor:string|null;hasMore:boolean};
export type BodyDraft={id:string;date:string;measurements:Partial<Record<BodyMeasurementKey,number|null>>;photos:BodyPhotoIntent[];action?:'save'|'delete';removePhotoIds?:string[];photoSet?:boolean;deletePhotoIds?:string[];deleteMutationIds?:Record<string,string>;mutationId:string;photoMutationId?:string;weightContext?:BodyWeightContext;omitScale?:boolean;omitTrend?:boolean;expectedRevision:number;serverRevision?:number;error?:string;retryAt?:number;steps?:BodyDraftStep[]};
export type BodyDraftStep={path:string;input:unknown;revision?:number};
export type ProgressPeriod='week'|'month'|'six-months'|'year'|'all';
export type ProgressGrouping={weight:'daily';energy:'daily'|'weekly'|'monthly'};
/** `outsideTrend` says why a reading has no trend of its own: its temporary context code, or `outlier`. */
export type ProgressWeightPoint={date:string;scaleKg:number;trendKg:number|null;outsideTrend?:string|null};
export type ProgressWeightStatistics={count:number|null;averageKg:number|null;minimumKg:number|null;maximumKg:number|null;firstKg:number|null;latestKg:number|null;latestTrendKg:number|null;trendChangeKg:number|null;trendPending?:boolean};
export type ProgressWeightSummary={statistics:ProgressWeightStatistics;series:ProgressWeightPoint[];editableWeighIns:Weight[];previous?:ProgressWeightPoint|null;historyUnavailable?:boolean};
export type ProgressEnergyBucket={balanceDays?:number;recordedBalance?:number|null;date:string;end:string;intake:number|null;maintenance:number|null;balance:number|null;complete:boolean;days:number;loggedDays:number};
export type ProgressEnergyStatistics={balanceDays?:number;days:number;loggedDays:number;completeDays:number;totalIntake:number|null;averageIntake:number|null;averageMaintenance:number|null;totalBalance:number|null;surplusDays:number;deficitDays:number};
export type ProgressEstimatePoint=Pick<TrajectoryPoint,'date'|'revision'|'expenditure'|'suggestedCalories'|'holdReason'>;
export type ProgressEnergySummary={statistics:ProgressEnergyStatistics;series:ProgressEnergyBucket[];estimates?:ProgressEstimatePoint[]};
export type ProgressSummary={period:ProgressPeriod;start:string;end:string;revision:number;grouping:ProgressGrouping;weight:ProgressWeightSummary;energy:ProgressEnergySummary;awaitingSynchronization?:boolean};
export type LocalData={state:AppState;queue:Mutation[];conflicts?:MutationConflict[];foodsLoaded?:boolean;photoDrafts?:PhysiqueDraft[];bodyDrafts?:BodyDraft[];history?:Record<string,AppState>;progress?:Record<string,ProgressSummary>;
  /** The server's validator for `state`, kept with it so a launch re-reads the diary only when something changed. */
  bootstrapEtag?:string};
export const blankNutrients:Nutrients={name:'',calories:0,protein:null,fat:null,carbs:null,fiber:null,source:'manual'};

export type SyncAcknowledgement={revision:number;days?:Day[]|null;weights?:Weight[]|null;entries?:Entry[]|null;bootstrapEtag?:string|null};
