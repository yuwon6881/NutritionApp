import type {ReactNode} from 'react';
import {ChevronRight,type LucideIcon} from 'lucide-react';
import type {SettingsSectionId} from '../lib/settingsSections';
import {Button} from './ui/Button';
import {SelectionIndicator} from './ui/Motion';
import {PageTitle} from './ui/PageBack';

export interface SettingsMenuItem {
  id:SettingsSectionId;
  label:string;
  icon:LucideIcon;
  /** What the section holds or is set to now, so the menu answers most questions by itself. */
  summary:string;
}

export const settingsTitleId=(id:SettingsSectionId)=>`settings-${id}-title`;
export const settingsMenuId=(id:SettingsSectionId)=>`settings-menu-${id}`;

/**
 * A titled settings group. `card` wraps the rows in one panel; `plain` lets the group hold its own cards.
 * Beside the menu it is part of the Settings page; opened on its own it is the page.
 */
export function SettingsSection({id,title,description,layout='card',onBack,children}:{
  id:SettingsSectionId;
  title:string;
  description?:ReactNode;
  layout?:'card'|'plain';
  /** The way back to the menu when the section is the page; none beside the menu. */
  onBack?:()=>void;
  children:ReactNode;
}){
  const Title=onBack?'h1':'h2';
  const heading=<Title id={settingsTitleId(id)} data-page-heading={onBack?true:undefined} tabIndex={-1}>{title}</Title>;
  return <section id={`settings-${id}`} className="settings-section" aria-labelledby={settingsTitleId(id)}>
    <header className="settings-section-header">
      {onBack?<PageTitle back="Back to Settings" onBack={onBack}>{heading}</PageTitle>:heading}
      {description&&<p>{description}</p>}
    </header>
    {layout==='card'?<div className="panel settings-card">{children}</div>:<div className="settings-stack">{children}</div>}
  </section>;
}

/** Every section by name and current state: beside the open section from 1024 px, on its own below that. */
export function SettingsMenu({items,active,onOpen}:{
  items:readonly SettingsMenuItem[];
  active:SettingsSectionId|null;
  onOpen:(id:SettingsSectionId)=>void;
}){
  return <nav className="settings-nav" aria-label="Settings sections">
    <SelectionIndicator active={active??''} className="settings-nav-list">
      {items.map(({id,label,summary,icon:Icon})=><Button
        key={id}
        presentation="plain"
        id={settingsMenuId(id)}
        data-selection-key={id}
        className={`settings-nav-row${active===id?' is-current':''}`}
        aria-current={active===id?'true':undefined}
        aria-labelledby={`${settingsMenuId(id)}-label`}
        aria-describedby={`${settingsMenuId(id)}-summary`}
        onClick={()=>onOpen(id)}
      >
        <Icon size={20} className="settings-nav-icon" aria-hidden="true"/>
        <span className="settings-nav-text">
          <span id={`${settingsMenuId(id)}-label`} className="settings-nav-label">{label}</span>
          <span id={`${settingsMenuId(id)}-summary`} className="settings-nav-summary">{summary}</span>
        </span>
        <ChevronRight size={18} className="settings-nav-chevron" aria-hidden="true"/>
      </Button>)}
    </SelectionIndicator>
  </nav>;
}
