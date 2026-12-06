import {expect,it} from 'vitest';
import {energyDisplay} from './energyDisplay';

it('uses separate coverage for intake and balance and keeps a known zero',()=>{
  const row={date:'2024-02-01',end:'2024-02-29',intake:54000,maintenance:58000,balance:null,recordedBalance:0,balanceDays:25,days:29,loggedDays:27,complete:false};
  expect(energyDisplay(row,true)).toMatchObject({intake:2000,maintenance:2000,balance:0,balanceDays:25});
  expect(energyDisplay({...row,recordedBalance:-2500},true).balance).toBe(-100);
  expect(energyDisplay({...row,recordedBalance:-2500},false).balance).toBe(-2500);
  expect(energyDisplay({...row,recordedBalance:null,balanceDays:0},true).balance).toBeNull();
});
