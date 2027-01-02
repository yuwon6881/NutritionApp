import {lazyDialog} from './ui/lazyDialog';

// Both open only from a food entry's action menu, so their code stays out of the first load.
export const CopyFoodDialog=lazyDialog(()=>import('./CopyFoodDialog').then(module=>module.CopyFoodDialog));
export const MoveFoodDialog=lazyDialog(()=>import('./MoveFoodDialog').then(module=>module.MoveFoodDialog));
