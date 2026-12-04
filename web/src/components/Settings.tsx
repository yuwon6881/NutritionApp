import {useState} from 'react';
import {AppVersionInfo} from './AppVersionInfo';
import {Bell,Compass,HardDrive,Link2,LogOut,SlidersHorizontal} from 'lucide-react';
import type {NutritionStore} from '../useNutritionStore';
import {activeTheme,chooseTheme,type Theme} from '../lib/theme';
import {initials} from '../lib/format';
import {Button} from './ui/Button';
import {CardFeedback} from './ui/CardFeedback';
import {GoogleHealthSettings} from './GoogleHealthSettings';
import { PersonalApiTokenCard } from './PersonalApiTokenCard';
import {ConnectedApps} from './ConnectedApps';
import {NotificationsSettings} from './NotificationsSettings';
import {LocalDataSettings} from './LocalDataSettings';
import {DataExport} from './DataExport';
import {DiarySettings,GeneralSettings} from './SettingsPreferences';
import {SettingsNav,SettingsSection,type SettingsSectionLink} from './SettingsLayout';

const sections:SettingsSectionLink[]=[
  {id:'settings-general',label:'General',icon:SlidersHorizontal},
  {id:'settings-diary',label:'Diary & coaching',icon:Compass},
  {id:'settings-notifications',label:'Notifications',icon:Bell},
  {id:'settings-connections',label:'Connected apps',icon:Link2},
  {id:'settings-device',label:'This device',icon:HardDrive}
];

export function Settings({store,onLogout}:{store:NutritionStore;onLogout:()=>Promise<void>}){
  const [error,setError]=useState('');
  const [theme,setTheme]=useState<Theme>(activeTheme);
  const state=store.state!;

  const signOut=()=>void (async()=>{
    setError('');
    try{await onLogout();}catch(ex){setError((ex as Error).message);}
  })();
  const changeTheme=(next:Theme)=>{setTheme(next);chooseTheme(next);};
  const [general,diary,notifications,connections,device]=sections;

  return <div className="settings-page">
    <header className="page-heading settings-heading">
      <h1 data-page-heading tabIndex={-1}>Settings</h1>
    </header>

    <section className="panel settings-account" aria-labelledby="account-title">
      <span className="settings-avatar" aria-hidden="true">{initials(state.displayName)}</span>
      <div className="settings-account-copy">
        <h2 id="account-title">Fitness Account</h2>
        <strong className="settings-account-name">{state.displayName}</strong>
        <p>Sign-in, password, and security are managed by Fitness Account.</p>
      </div>
      <Button variant="secondary" onClick={signOut}><LogOut size={16} aria-hidden="true"/>Sign out</Button>
    </section>
    {error&&<CardFeedback title="Settings action failed" message={error}/>}

    <div className="settings-shell">
      <SettingsNav links={sections}/>
      <div className="settings-sections">
        <SettingsSection {...general} title="General">
          <GeneralSettings store={store} theme={theme} onTheme={changeTheme}/>
        </SettingsSection>
        <SettingsSection {...diary} title="Diary & coaching">
          <DiarySettings store={store}/>
        </SettingsSection>
        <SettingsSection {...notifications} title="Notifications" description="Reminder text never shows your food, weight, or account.">
          <NotificationsSettings store={store}/>
        </SettingsSection>
        <SettingsSection {...connections} layout="plain" title="Connected apps" description="Connected services never change your calorie or macro targets.">
          <GoogleHealthSettings/>
          <PersonalApiTokenCard />
          <ConnectedApps store={store}/>
        </SettingsSection>
        <SettingsSection {...device} title="This device">
          <DataExport/>
          <LocalDataSettings accountId={state.id} onLogout={onLogout}/>
          <AppVersionInfo/>
        </SettingsSection>
      </div>
    </div>
  </div>;
}
