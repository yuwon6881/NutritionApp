import {PencilLine,Zap} from 'lucide-react';
import {Button} from './ui/Button';

/** The two quiet ways to add a food without a search, on the trailing edge under the search field. */
export function FoodEntryShortcuts({onQuickAdd,onManualEntry}:{onQuickAdd:()=>void;onManualEntry:()=>void}){
  return <div className="dialog-toolbar food-entry-shortcuts">
    <Button variant="tertiary" size="sm" onClick={onQuickAdd}><Zap size={16} aria-hidden="true"/>Quick add</Button>
    <Button variant="tertiary" size="sm" onClick={onManualEntry}><PencilLine size={16} aria-hidden="true"/>Manual entry</Button>
  </div>;
}
