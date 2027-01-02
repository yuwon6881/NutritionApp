/** Source files, by name, whose code is downloaded in full before it is imported (see `splitModules.ts`). */
export const SPLIT_MODULES=[
  'WeekNutritionCard','HabitCalendars','WeightProgressCard','EnergyProgressCard','PhysiquePhotos','Coach','ActivityCards','WeightHistoryCard',
  'FoodDiary','FoodScanInbox','LogFood','WeightEntryDialog','AiAssistantPanel',
] as const;
export type SplitModule=typeof SPLIT_MODULES[number];

/** The element in the built page that lists each module's files. */
export const SPLIT_FILES_ID='split-files';
