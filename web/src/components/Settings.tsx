import {useLayoutEffect,useRef,useState} from 'react';
import {AppVersionInfo} from './AppVersionInfo';
import {Bell,Compass,HardDrive,Link2,LogOut,SlidersHorizontal} from 'lucide-react';
import type {NutritionStore} from '../useNutritionStore';
import {activeTheme,chooseTheme,type Theme} from '../lib/theme';
import {initials} from '../lib/format';
import {unitsFor} from '../lib/units';
import {useBackLayer} from '../lib/useBackLayer';
import type {SettingsSectionId} from '../lib/settingsSections';
import {Button} from './ui/Button';
import {CardFeedback} from './ui/CardFeedback';
import {MotionPanel} from './ui/Motion';
import {useWindowTier} from './ui/useWindowTier';
import {GoogleHealthSettings} from './GoogleHealthSettings';
import { PersonalApiTokenCard } from './PersonalApiTokenCard';
import {ConnectedApps} from './ConnectedApps';
import {NotificationsSettings} from './NotificationsSettings';
import {LocalDataSettings} from './LocalDataSettings';
import {DataExport} from './DataExport';
import {DiarySettings,GeneralSettings,weekdayLabel} from './SettingsPreferences';
import './settings-layout.css';
import {SettingsMenu,settingsMenuId,SettingsSection,settingsTitleId,type SettingsMenuItem} from './SettingsLayout';

export function Settings({store,section,onSection,onLogout}:{
  store:NutritionStore;
  /** The section to show; none is the menu, except where a section always sits beside it. */
  section:SettingsSectionId|null;
  onSection:(section:SettingsSectionId|null)=>void;
  onLogout:()=>Promise<void>;
}){
  const [error,setError]=useState('');
  const [theme,setTheme]=useState<Theme>(activeTheme);
  const state=store.state!;
  const units=unitsFor(state.settings);
  const page=useWindowTier()!=='expanded';
  const shown=section??(page?null:'general');
  const opened=page&&shown!==null;
  // Opened on its own, a section is the page, and its title carries the way back.
  const back=page?()=>onSection(null):undefined;
  useBackLayer(opened,()=>onSection(null));

  // Focus follows the page: into the section just opened, and back to the row it was opened from.
  const previous=useRef(shown);
  useLayoutEffect(()=>{
    const from=previous.current;
    previous.current=shown;
    if(from===shown)return;
    if(page)window.scrollTo({top:0,behavior:'instant'});
    const target=shown?settingsTitleId(shown):from?settingsMenuId(from):null;
    if(target)document.getElementById(target)?.focus({preventScroll:true});
  },[shown,page]);

  const signOut=()=>void (async()=>{
    setError('');
    try{await onLogout();}catch(ex){setError((ex as Error).message);}
  })();
  const changeTheme=(next:Theme)=>{setTheme(next);chooseTheme(next);};

  const menu:SettingsMenuItem[]=[
    {id:'general',label:'General',icon:SlidersHorizontal,summary:`${theme==='dark'?'Dark':'Light'} · ${units.weight}, ${units.energy==='kj'?'kJ':'kcal'}, ${units.height==='cm'?'cm':'ft and in'}`},
    {id:'diary',label:'Diary & coaching',icon:Compass,summary:`Check-in on ${weekdayLabel(state.settings?.checkInWeekday)}`},
    {id:'notifications',label:'Notifications',icon:Bell,summary:'Reminders and estimates'},
    {id:'connections',label:'Connected apps',icon:Link2,summary:'Google Health and Workout'},
    {id:'device',label:'This device',icon:HardDrive,summary:'Export, data and version'}
  ];

  // A section opened on its own stands behind the menu, so it comes from the right and the menu from the left.
  return <MotionPanel className="settings-page" motionKey={page?shown??'menu':'beside'} direction={shown?1:-1}>
    {!opened&&<>
      <header className="page-heading settings-heading">
        <h1 data-page-heading tabIndex={-1}>Settings</h1>
      </header>
      <section className="panel settings-account" aria-labelledby="account-title">
        <span className="settings-avatar" aria-hidden="true">{initials(state.displayName)}</span>
        <div className="settings-account-copy">
          <h2 id="account-title">Fitness Account</h2>
          <strong className="settings-account-name">{state.displayName}</strong>
        </div>
        <Button variant="secondary" onClick={signOut}><LogOut size={16} aria-hidden="true"/>Sign out</Button>
      </section>
    </>}
    {error&&<CardFeedback title="Settings action failed" message={error}/>}

    <div className="settings-shell">
      {!opened&&<SettingsMenu items={menu} active={shown} onOpen={onSection}/>}
      {shown&&<div className="settings-sections" key={shown}>
        {shown==='general'&&<SettingsSection id="general" onBack={back} title="General">
          <GeneralSettings store={store} theme={theme} onTheme={changeTheme}/>
        </SettingsSection>}
        {shown==='diary'&&<SettingsSection id="diary" onBack={back} title="Diary & coaching">
          <DiarySettings store={store}/>
        </SettingsSection>}
        {shown==='notifications'&&<SettingsSection id="notifications" onBack={back} title="Notifications" description="Reminders show no personal details.">
          <NotificationsSettings store={store}/>
        </SettingsSection>}
        {shown==='connections'&&<SettingsSection id="connections" onBack={back} layout="plain" title="Connected apps">
          <GoogleHealthSettings/>
          <PersonalApiTokenCard />
          <ConnectedApps store={store}/>
        </SettingsSection>}
        {shown==='device'&&<SettingsSection id="device" onBack={back} title="This device">
          <DataExport/>
          <LocalDataSettings accountId={state.id} onLogout={onLogout}/>
          <AppVersionInfo/>
        </SettingsSection>}
      </div>}
    </div>
  </MotionPanel>;
}
