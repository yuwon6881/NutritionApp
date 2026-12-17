import type { NutritionStore } from '../useNutritionStore';
import type { Entry } from '../types';
import type { QuickAddPrefill } from './QuickAdd';

/** `batch` opens the unlogged foods; `scan` opens this date's finished label or failed scan. */
export type FoodOpenStep = 'selection' | 'quick' | 'batch' | 'scan';

export interface LogFoodProps {
  open: boolean;
  store: NutritionStore;
  date: string;
  editing?: Entry;
  onClose: () => void;
  onSaved: () => void;
  onReady?: () => void;
  initialAi?: boolean;
  initialTab?: 'search' | 'saved' | 'barcode' | 'ai';
  initialStep?: FoodOpenStep;
  initialTime?: string;
  initialQuery?: string;
  initialQuickAdd?: QuickAddPrefill;
  initialAiDescription?: string;
  restoreFocus?: HTMLElement | null;
}
