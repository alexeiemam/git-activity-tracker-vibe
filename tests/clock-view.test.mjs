import test from 'node:test';
import assert from 'node:assert/strict';
import {clockActivity, renderClockPulse, clockLegend, clockDayAt, usualHours, CLOCK_BAND, USUAL_MIN_DAYS} from '../assets/clock-view.js';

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

test('usual hours are weekly medians of each day\'s first and last commit, silent where days are too few',()=>{
  const points=[];
  for(let day=0;day<60;day++){points.push({day,minute:9*60+day},{day,minute:17*60});}
  points.push({day:30,minute:23*60}); // one late night barely moves a median
  const usual=usualHours(points);
  assert.deepEqual(usual.map(p=>p.day),[0,7,14,21,28,35,42,49,56]);
  assert.ok(usual.every(p=>p.start!==null));
  assert.equal(usual[4].end,17*60,'the late night on day 30 does not drag the usual end');
  assert.ok(usual.at(-1).start>usual[0].start,'a drifting start shows as the line moving');
  assert.equal(usual[4].start,9*60+28-.5,'a straight drift survives smoothing unchanged');
  assert.ok(usualHours(Array.from({length:30},(_,day)=>({day,minute:600}))).every(p=>p.start===null),'single-commit days say nothing about a span');
  const sparse=usualHours(Array.from({length:USUAL_MIN_DAYS},(_,i)=>({day:i*20,minute:600})));
  assert.ok(sparse.every(p=>p.start===null),'days far apart never pool into one window');
  assert.deepEqual(usualHours([]),[]);
});

test('hovering snaps to the nearest day with commits, within reach',()=>{
  const points=[{day:2,minute:600},{day:10,minute:600}];
  assert.equal(clockDayAt(points,7.5,3),2);
  assert.equal(clockDayAt(points,31,3),10);
  assert.equal(clockDayAt(points,20,3),null);
  assert.equal(clockDayAt(points,4.5,.5),10,'at Fit widths the nearest day with commits still wins');
});

test('Fit draws the same marks into a narrower axis and marks itself',()=>{
  const model=clockActivity(index,people,{from:'2026-03-01',to:'2026-03-08'},{workingDaysById});
  const wide=renderClockPulse(model,{});
  const fit=renderClockPulse(model,{fit:true,dayWidth:1});
  assert.match(wide,/data-day-width="3"/);
  assert.match(fit,/class="clock-board is-fit"/);
  assert.match(fit,/data-day-width="1"/);
  assert.match(fit,/class="clock-actogram" width="8"/);
  assert.equal((fit.match(/<rect x="/g)||[]).length,5);
  assert.match(fit,/data-clock-fit="fit" aria-pressed="true"/);
  assert.match(wide,/data-action="clock-day"/);
});

test('steady multi-commit days draw the usual start and end as two lines',()=>{
  const activity=[];
  for(let d=1;d<=28;d++){const date=`2026-02-${String(d).padStart(2,'0')}`;activity.push(commit(1,date,9,15),commit(1,date,17,40));}
  const model=clockActivity({activity},[{id:1,displayName:'Ada'}],{from:'2026-02-01',to:'2026-02-28'},{workingDaysById});
  assert.ok(model.rows[0].usual.every(p=>p.start===555&&p.end===1060));
  const html=renderClockPulse(model,{});
  assert.equal((html.match(/class="clock-usual"/g)||[]).length,2);
  assert.match(clockLegend(),/Usual first and last commit/);
});
