import test from 'node:test';
import assert from 'node:assert/strict';
import {clockActivity, renderClockPulse, clockLegend, CLOCK_BAND} from '../assets/clock-view.js';

const commit=(groupId,date,hour,minute)=>({groupId,date,hour,minute,files:[]});
const index={activity:[
  commit(1,'2026-03-02',9,30),   // Monday, in band
  commit(1,'2026-03-02',16,59),  // Monday, in band
  commit(1,'2026-03-02',22,10),  // Monday, late
  commit(1,'2026-03-07',11,0),   // Saturday, a day off
  {groupId:1,date:'2026-03-03',files:[]}, // no clock
  commit(2,'2026-03-04',8,0),
  commit(1,'2026-02-01',12,0),   // outside the dates
]};
const people=[{id:1,displayName:'Ada'},{id:2,displayName:'Ben'},{id:3,displayName:'Cleo'}];
const workingDaysById={1:[1,2,3,4,5],2:[1,2,3,4,5],3:[1,2,3,4,5]}; // Sunday is 0

test('each timed commit lands on its date and authored minute; untimed ones are counted, not placed',()=>{
  const model=clockActivity(index,people,{from:'2026-03-01',to:'2026-03-08'},{workingDaysById});
  assert.equal(model.days,8);
  const ada=model.rows[0];
  assert.deepEqual(ada.points,[{day:1,minute:570},{day:1,minute:1019},{day:1,minute:1330},{day:6,minute:660}]);
  assert.equal(ada.untimed,1);
  assert.equal(ada.timed,4);
  assert.equal(ada.inBandShare,3/4);
  assert.equal(ada.offDayShare,1/4);
  assert.deepEqual(ada.offDays,[0,6,7]);
});

test('the punch card counts commits by weekday (Monday first) and hour',()=>{
  const [ada,ben,cleo]=clockActivity(index,people,{from:'2026-03-01',to:'2026-03-08'},{workingDaysById}).rows;
  assert.equal(ada.punch[0][9],1);
  assert.equal(ada.punch[0][16],1);
  assert.equal(ada.punch[0][22],1);
  assert.equal(ada.punch[5][11],1);
  assert.equal(ada.punch.flat().reduce((a,b)=>a+b,0),4);
  assert.equal(ben.punch[2][8],1);
  assert.equal(ben.inBandShare,0);
  assert.equal(cleo.timed,0);
  assert.equal(cleo.inBandShare,null);
});

test('the board draws one actogram mark per commit, the reference band and a quiet empty state',()=>{
  const model=clockActivity(index,people,{from:'2026-03-01',to:'2026-03-08'},{workingDaysById});
  const html=renderClockPulse(model,{colourOf:()=>'#123456'});
  assert.equal((html.match(/class="clock-actogram"/g)||[]).length,2);
  assert.equal((html.match(/<rect x="/g)||[]).length,5);
  assert.match(html,/75% in 09–17/);
  assert.match(html,/1 without a time/);
  assert.match(html,/No timed commits in these dates/);
  assert.match(html,/Mon 09:00–10:00 · 1 commit/);
  assert.equal(CLOCK_BAND.from,540);
  assert.match(clockLegend(),/not hours worked/);
  assert.equal(renderClockPulse(clockActivity(index,people,{from:'2026-03-09',to:'2026-03-01'})),'');
});
