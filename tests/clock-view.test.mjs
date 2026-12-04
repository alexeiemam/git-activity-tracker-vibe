import test from 'node:test';
import assert from 'node:assert/strict';
import {usualGaps, gapLabel, gapReadout, QUIET_DAYS, commitSizeScale, commitSizeColour, commitSizeStep, NO_LINES_TONE, SIZE_TONES, clockActivity, renderClockPulse, clockLegend, clockReadout, clockDayAt, clockPick, clockStepDay, clockScaleOf, dotSize, usualHours, usualRuns, daySpans, sinceDayStart, CLOCK_BAND, USUAL_MIN_DAYS, USUAL_MIN_RUN, DAY_START} from '../assets/clock-view.js';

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
  assert.deepEqual(ada.points.map(p=>[p.day,p.minute,p.y]),[[1,570,330],[1,1019,779],[1,1330,1090],[6,660,420]]);
  assert.equal(ada.untimed,1);
  assert.equal(ada.timed,4);
  assert.equal(ada.inBandShare,3/4);
  assert.equal(ada.offDayShare,1/4);
  assert.deepEqual(ada.offDays,[0,6,7]);
});

test('the punch card counts commits by weekday (Monday first) and hour',()=>{
  const [ada,ben,cleo]=clockActivity(index,people,{from:'2026-03-01',to:'2026-03-08'},{workingDaysById}).rows;
  // Columns start at 04:00: column 0 is 04:00–05:00.
  assert.equal(ada.punch[0][9-4],1);
  assert.equal(ada.punch[0][16-4],1);
  assert.equal(ada.punch[0][22-4],1);
  assert.equal(ada.punch[5][11-4],1);
  assert.equal(ada.punch.flat().reduce((a,b)=>a+b,0),4);
  assert.equal(ben.punch[2][8-4],1);
  assert.equal(ben.inBandShare,0);
  assert.equal(cleo.timed,0);
  assert.equal(cleo.inBandShare,null);
});

test('the board draws one actogram mark per commit, the reference band and a quiet empty state',()=>{
  const model=clockActivity(index,people,{from:'2026-03-01',to:'2026-03-08'},{workingDaysById});
  const html=renderClockPulse(model,{colourOf:()=>'#123456'});
  assert.equal((html.match(/class="clock-actogram"/g)||[]).length,2);
  assert.equal([...html.matchAll(/<g class="clock-dots">(.*?)<\/g>/g)].flatMap(m=>m[1].match(/<circle /g)||[]).length,5);
  assert.match(html,/75% in 09–17/);
  assert.match(html,/1 without a time/);
  assert.match(html,/No timed commits in these dates/);
  assert.match(html,/Mon 09:00–10:00 · 1 commit/);
  assert.match(html,/>04<\/span>/,'the hour labels start at 04:00');
  assert.equal(CLOCK_BAND.from,540);
  assert.match(clockLegend(),/not hours worked/);
  assert.equal(renderClockPulse(clockActivity(index,people,{from:'2026-03-09',to:'2026-03-01'})),'');
});

test('usual hours are weekly medians of each day\'s first and last commit, silent where days are too few',()=>{
  const points=[];
  const at=(day,minute)=>({day,minute,y:sinceDayStart(minute)});
  for(let day=0;day<60;day++){points.push(at(day,9*60+day),at(day,17*60));}
  points.push(at(30,23*60)); // one late night barely moves a median
  const usual=usualHours(points);
  assert.deepEqual(usual.map(p=>p.day),[0,7,14,21,28,35,42,49,56]);
  assert.ok(usual.every(p=>p.start!==null));
  assert.equal(usual[4].end,sinceDayStart(17*60),'the late night on day 30 does not drag the usual end');
  assert.ok(usual.every(p=>p.early<=p.start&&p.late>=p.end),'the longer-days ribbon contains the usual day');
  assert.ok(usual.at(-1).start>usual[0].start,'a drifting start shows as the line moving');
  assert.equal(usual[4].start,sinceDayStart(9*60+28-.5),'a straight drift survives smoothing unchanged');
  assert.ok(usualHours(Array.from({length:30},(_,day)=>at(day,600))).every(p=>p.start===null),'single-commit days say nothing about a span');
  const sparse=usualHours(Array.from({length:USUAL_MIN_DAYS},(_,i)=>at(i*20,600)));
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
  assert.equal([...fit.matchAll(/<g class="clock-dots">(.*?)<\/g>/g)].flatMap(m=>m[1].match(/<circle /g)||[]).length,5);
  assert.match(fit,/data-clock-scale="fit" aria-pressed="true"/);
  assert.match(wide,/data-action="clock-day"/);
});

const dated=(from,days)=>Array.from({length:days},(_,i)=>new Date(Date.parse(`${from}T12:00:00Z`)+i*864e5).toISOString().slice(0,10));

test('steady multi-commit days draw the usual day as a ribbon with edge lines',()=>{
  const activity=dated('2026-01-01',70).flatMap(date=>[commit(1,date,9,15),commit(1,date,17,40)]);
  const model=clockActivity({activity},[{id:1,displayName:'Ada'}],{from:'2026-01-01',to:'2026-03-11'},{workingDaysById});
  assert.ok(model.rows[0].usual.every(p=>p.start===sinceDayStart(555)&&p.end===sinceDayStart(1060)));
  const html=renderClockPulse(model,{colourOf:()=>'#123456'});
  assert.equal((html.match(/class="clock-usual"/g)||[]).length,2);
  assert.equal((html.match(/class="clock-usual-inner"/g)||[]).length,1);
  assert.equal((html.match(/class="clock-usual-outer"/g)||[]).length,1);
  assert.ok(html.indexOf('clock-usual-inner')<html.indexOf('clock-dots')&&html.indexOf('class="clock-usual"')>html.indexOf('clock-dots'),'ribbons sit under the marks, edges over them');
  assert.match(clockLegend(),/Usual commit day/);
  assert.match(clockLegend(),/04:00–04:00/);
});

test('runs shorter than about six weeks are not drawn',()=>{
  const sample=(day,start)=>({day,start,end:start&&start+400,early:start,late:start&&start+500});
  const usual=[0,7,14,21,28].map(d=>sample(d,300)).concat([sample(35,null)],[42,49,56,63,70,77].map(d=>sample(d,300)));
  const runs=usualRuns(usual);
  assert.equal(runs.length,1);
  assert.equal(runs[0].length,USUAL_MIN_RUN);
  assert.equal(runs[0][0].day,42);
});

test('a late night stays with its evening: commits before 04:00 join the previous column',()=>{
  const activity=[commit(1,'2026-03-02',21,0),commit(1,'2026-03-03',1,30),commit(1,'2026-03-01',2,0)];
  const [ada]=clockActivity({activity},[{id:1,displayName:'Ada'}],{from:'2026-03-01',to:'2026-03-04'},{workingDaysById}).rows;
  assert.deepEqual(ada.points.map(p=>[p.day,p.minute,p.y]),[[1,1260,1020],[1,90,1290]],'01:30 plots below 21:00 in the same column');
  assert.equal(ada.timed,3,'a 02:00 commit on the first date belongs to the evening before the range: counted, not drawn');
  assert.equal(DAY_START,240);
  // 3 March 01:30 is Monday 2 March's night: Monday's 01:00 column, near the end of the row.
  assert.equal(ada.punch[0][Math.floor(sinceDayStart(90)/60)],1);
  assert.equal(ada.punch[0][Math.floor(sinceDayStart(90)/60)],ada.punch[0][21]);
});

test('each day with two or more commits gets one first-to-last span stroke, under the marks',()=>{
  const model=clockActivity(index,people,{from:'2026-03-01',to:'2026-03-08'},{workingDaysById});
  assert.deepEqual(daySpans(model.rows[0].points),[{day:1,first:330,last:1090,n:3}]);
  assert.deepEqual(daySpans([{day:0,y:5},{day:0,y:5},{day:2,y:9}]),[],'a single moment or a single commit is not a span');
  const html=renderClockPulse(model,{});
  const spans=[...html.matchAll(/<g class="clock-spans"[^>]*>(.*?)<\/g>/g)].map(m=>(m[1].match(/<line /g)||[]).length);
  assert.deepEqual(spans,[1,0],'Ada has one multi-commit day; Ben has none');
  assert.ok(html.indexOf('clock-spans')<html.indexOf('clock-dots'));
  assert.match(clockLegend(),/first to last commit/);
});

test('Zoom widens the days and grows the hour, so marks become targets',()=>{
  const model=clockActivity(index,people,{from:'2026-03-01',to:'2026-03-08'},{workingDaysById});
  const zoom=renderClockPulse(model,{scale:'zoom'});
  assert.match(zoom,/class="clock-board is-zoom"/);
  assert.match(zoom,/data-day-width="14" data-hour-height="8"/);
  assert.match(zoom,/class="clock-actogram" width="112" height="192"/);
  assert.match(zoom,/data-clock-scale="zoom" aria-pressed="true"/);
  assert.match(zoom,/class="clock-hours" style="height:192px"/);
  assert.equal(dotSize(14,8),5);
  assert.ok(dotSize(.3,3.5)>=1.6,'Fit marks never vanish');
  assert.equal(clockScaleOf('nonsense'),'scroll');
  assert.match(renderClockPulse(model,{}),/data-clock-scale="scroll" aria-pressed="true"/);
});

test('picking finds the commit under the pointer, every commit at that spot, or else the whole day',()=>{
  const g={dayW:14,hourH:8};
  const points=[{day:2,y:300,hash:'a'},{day:2,y:300,hash:'b'},{day:2,y:600,hash:'c'},{day:9,y:60,hash:'d'}];
  const xOf=day=>day*g.dayW+g.dayW/2,yOf=y=>y/60*g.hourH;
  assert.deepEqual(clockPick(points,xOf(2),yOf(600),g),{day:2,y:600,hashes:['c']});
  assert.deepEqual(clockPick(points,xOf(2)+2,yOf(300)-2,g).hashes,['a','b'],'two commits at the same minute are one mark');
  assert.deepEqual(clockPick(points,xOf(2),yOf(1200),g),{day:2,y:null,hashes:[]},'empty hours of a day pick the whole day');
  assert.equal(clockPick(points,xOf(5),yOf(300),g),null,'nothing near: no pick');
  assert.equal(clockStepDay(points,2,1),9);
  assert.equal(clockStepDay(points,9,-1),2);
  assert.equal(clockStepDay(points,9,1),null);
  const model=clockActivity({activity:[{...commit(1,'2026-03-02',9,0),hash:'h1'}]},[{id:1,displayName:'Ada'}],{from:'2026-03-01',to:'2026-03-03'},{workingDaysById});
  assert.equal(model.rows[0].points[0].hash,'h1','marks carry their commit');
  assert.match(clockLegend(),/↑ ↓ step through its commits/);
});

test('the hover readout describes the commit under the pointer, or else the day',()=>{
  const c={hash:'a',date:'2026-11-13',hour:17,minute:5,subject:'improve <API> client',additions:33,deletions:58,files:[{},{}]};
  const one=clockReadout({date:'2026-11-13',commits:[c]},s=>s.replace(/</g,'&lt;'));
  assert.match(one,/17:05 · Fri, 13 Nov 2026|17:05 · Fri 13 Nov 2026/);
  assert.match(one,/improve &lt;API> client/);
  assert.match(one,/\+33<\/b> <b class="number-del">−58<\/b> · 2 files/);
  assert.doesNotMatch(one,/at this minute/);
  assert.match(clockReadout({date:'2026-11-13',commits:[c,{...c,hash:'b'}]}),/\+1 at this minute/);
  const day=clockReadout({date:'2026-11-03',dayPoints:[{minute:1050,y:1050-240},{minute:90,y:90+1200},{minute:600,y:360}]});
  assert.match(day,/3 commits · 10:00–01:30/,'a late night ends the day after midnight');
  assert.match(day,/Click for the day/);
  const model=clockActivity(index,people,{from:'2026-03-01',to:'2026-03-08'},{workingDaysById});
  const html=renderClockPulse(model,{});
  assert.equal((html.match(/class="clock-readout"/g)||[]).length,3);
  assert.doesNotMatch(html,/clock-plot[^>]*title=/,'no native tooltip flies up over the marks');
});

test('each mark is one ink, darker for a larger commit, with a cap so one huge commit cannot flatten the rest',()=>{
  const sized=(lines,i)=>({groupId:1,date:`2026-03-${String(2+i%5).padStart(2,'0')}`,hour:10,minute:i%60,files:[{path:'a.js',added:lines,deleted:0}]});
  const sizes=[0,1,...Array.from({length:30},(_,i)=>10+i*10),50000];
  const model=clockActivity({activity:sizes.map(sized)},[{id:1,displayName:'Ada'}],{from:'2026-03-01',to:'2026-03-08'});
  assert.deepEqual(model.rows[0].points.map(p=>p.lines).sort((a,b)=>a-b),[...sizes].sort((a,b)=>a-b));
  const scale=commitSizeScale(model);
  assert.equal(scale.minPositive,1);
  assert.ok(scale.capped&&scale.max<50000&&scale.top===50000,'the darkest step starts at the 95th percentile');
  assert.equal(commitSizeColour(0,scale),NO_LINES_TONE);
  assert.equal(commitSizeColour(1,scale),SIZE_TONES[0]);
  assert.equal(commitSizeColour(50000,scale),SIZE_TONES.at(-1));
  assert.equal(commitSizeColour(scale.max,scale),SIZE_TONES.at(-1));
  for(const step of [0,1,2,3]) assert.ok(model.rows[0].points.some(p=>commitSizeStep(p.lines,scale)===step),`step ${step} is used`);
  const board=renderClockPulse(model,{scale:'zoom',colourOf:()=>'#dd7853'});
  const dots=board.match(/<g class="clock-dots">(.*?)<\/g>/)[1];
  assert.equal(new Set([...dots.matchAll(/ r="([\d.]+)"/g)].map(m=>m[1])).size,1,'mark size stays for counts, never commit size');
  assert.match(dots,/class="is-empty"/);
  assert.doesNotMatch(board.replace(/class="clock-swatch"[^>]*>/,''),/#dd7853/,'the person colour is only the swatch');
  assert.match(board,/class="clock-swatch" style="background:#dd7853"/);
  const legend=clockLegend(model);
  assert.match(legend,/darker when larger/);
  assert.match(legend,/\+ lines/);
});

test('09–17 is two lines, not a fill, so the usual-day ribbon is the only filled area; Fit leaves out the day strokes',()=>{
  const model=clockActivity(index,people,{from:'2026-03-01',to:'2026-03-08'},{workingDaysById});
  const html=renderClockPulse(model,{scale:'zoom'});
  assert.doesNotMatch(html,/<rect class="clock-band"/);
  assert.equal((html.match(/<g class="clock-band"><line [^>]*\/><line [^>]*\/><\/g>/g)||[]).length,5,'two timelines (people with commits) and three typical weeks');
  for(const w of html.matchAll(/class="clock-spans"[^>]*stroke-width="([\d.]+)"/g)) assert.ok(+w[1]<=1,'day strokes stay thin in Zoom');
  assert.doesNotMatch(renderClockPulse(model,{fit:true,dayWidth:1}),/class="clock-spans"/);
  assert.match(renderClockPulse(model,{scale:'scroll'}),/class="clock-spans"/);
});

test('days off can widen the usual day but never narrow it',()=>{
  const at=(day,y)=>({day,y,minute:(y+DAY_START)%1440});
  const points=[],offDays=[];
  for(let day=0;day<56;day++) {
    if(day%7>=3){offDays.push(day);continue;} // more days off than working days, so they could move a median
    points.push(at(day,300),at(day,780)); // 09:00–17:00 on working days
  }
  const base=usualHours(points,{offDays});
  // A short midday fix on each day off would pull the medians in if it counted.
  const short=[...points,...offDays.flatMap(d=>[at(d,480),at(d,510)])];
  const narrowed=usualHours(short,{offDays});
  const mid=i=>[base[i],narrowed[i]];
  for(let i=1;i<base.length-1;i++){const [b,n]=mid(i);if(b.start===null)continue;
    assert.ok(n.start<=b.start&&n.end>=b.end&&n.early<=b.early&&n.late>=b.late,'a short day off does not narrow the usual day');}
  assert.ok(usualHours(short).some((p,i)=>p.start!==null&&base[i].start!==null&&p.start>base[i].start),'without the schedule, the short days would have narrowed it');
  // A long day off session widens it.
  const long=[...points,...offDays.flatMap(d=>[at(d,120),at(d,1100)])];
  const widened=usualHours(long,{offDays});
  assert.ok(widened.some((p,i)=>p.start!==null&&base[i].start!==null&&(p.early<base[i].early||p.late>base[i].late)),'long days off can widen it');
});

test('breaks between ribbons say whether they were quiet or thin',()=>{
  const at=(day,y)=>({day,y,minute:(y+DAY_START)%1440});
  const busy=(from,to)=>Array.from({length:to-from},(_,i)=>[at(from+i,300),at(from+i,780)]).flat();
  // Ten busy weeks, five silent weeks, ten busy weeks.
  const quiet=[...busy(0,70),...busy(105,175)];
  const [gap]=usualGaps(quiet,usualHours(quiet));
  assert.equal(gap.kind,'quiet');
  assert.equal(gap.silence,35,'measured to the commits either side, not the ribbon ends');
  assert.equal(gap.active,0);
  assert.equal(gapLabel(gap),`${Math.round(gap.silence/7)} wk quiet`);
  // The same, but one single-commit day a week through the middle: commits, never a silence of two weeks.
  const thin=[...busy(0,70),...Array.from({length:5},(_,i)=>at(72+i*7,400)),...busy(105,175)];
  const [sparse]=usualGaps(thin,usualHours(thin));
  assert.equal(sparse.kind,'thin');
  assert.ok(sparse.active>=3&&sparse.counting===0&&sparse.silence<QUIET_DAYS);
  assert.equal(gapLabel(sparse),'thin');
  assert.match(gapReadout(sparse),/thin activity, \d+ active days in \d+ weeks, 0 with two or more commits/);
  assert.equal(gapReadout(null),'');
  assert.deepEqual(usualGaps(busy(0,70),usualHours(busy(0,70))),[],'one unbroken ribbon has no breaks');
});

test('the model carries dated breaks; the board labels them and the day readout explains them',()=>{
  const commit=(date,hour)=>({groupId:1,date,hour,minute:0,files:[]});
  const days=(from,n)=>Array.from({length:n},(_,i)=>new Date(Date.parse(`${from}T12:00:00Z`)+i*864e5).toISOString().slice(0,10));
  const activity=[...days('2026-01-01',70),...days('2026-04-15',70)].flatMap(d=>[commit(d,9),commit(d,17)]);
  const model=clockActivity({activity},[{id:1,displayName:'Ada'}],{from:'2026-01-01',to:'2026-06-30'});
  const [gap]=model.rows[0].gaps;
  assert.equal(gap.kind,'quiet');
  assert.ok(gap.silenceFromDate>='2026-03-11'&&gap.silenceToDate<'2026-04-15');
  const html=renderClockPulse(model,{scale:'scroll'});
  assert.match(html,/<g class="clock-gap" data-gap-index="0" tabindex="0" role="button" aria-label="Ribbon break: \d weeks with no commits, [^"]+"><rect class="clock-gap-area" [^>]*\/><line [^>]*\/><text [^>]*>\d wk quiet<\/text><\/g>/,'one focusable marker per break: area, bracket, label');
  assert.match(clockReadout({date:'2026-03-20',dayPoints:[],gap},String),/Ribbon break: \d weeks with no commits, \d+ Mar 2026 – \d+ Apr 2026/);
  const fit=renderClockPulse(model,{fit:true,dayWidth:.3});
  assert.doesNotMatch(fit,/wk quiet<\/text>/,'no label where it does not fit');
  assert.match(fit,/class="clock-gap" data-gap-index="0" tabindex="0"/,'the marker is still there to point at or focus');
  assert.match(clockLegend(model),/Ribbon break/);
});
