/**
 * When in the day commits are recorded, at a glance: an actogram (one thin
 * column per date, time of day running down it, a mark per commit) beside a
 * punch card (weekday × hour) of the person's typical week.
 *
 * These are authored-commit clocks in each author's own time zone. They show
 * when changes were recorded, not hours worked, availability or effort.
 */
import {dayNumber,dateAtDay,validDate} from './domain.js?v=personas-20261202-31';
import {scheduleById} from './working-patterns.js?v=personas-20261202-31';

/** The reference band shaded on both charts: 09:00–17:00. */
export const CLOCK_BAND = Object.freeze({from:9*60,to:17*60});
/** The usual start and end lines: medians over a centred window of this many days, sampled weekly, once enough days in it have commits. */
export const USUAL_WINDOW_DAYS = 28;
export const USUAL_STEP_DAYS = 7;
export const USUAL_MIN_DAYS = 6;
/** Runs of usual-hours samples shorter than this (about six weeks) are noise, not a trend, and are not drawn. */
export const USUAL_MIN_RUN = 6;
/**
 * Each column's day runs 04:00 to 04:00, the usual quietest hour, so a session
 * that carries past midnight stays with its evening instead of opening the
 * next date. Commits before 04:00 belong to the previous column.
 */
export const DAY_START = 4*60;
/** Default width of one date column; Fit replaces it with whatever fits the card. */
export const CLOCK_DAY_WIDTH = 3;

const WEEKDAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
// 1970-01-01 (day 0) was a Thursday; Monday is 0.
const weekdayOf = day => (day+3)%7;
const minuteOf = commit => Number.isInteger(commit.hour)&&commit.hour>=0&&commit.hour<24&&
  Number.isInteger(commit.minute)&&commit.minute>=0&&commit.minute<60 ? commit.hour*60+commit.minute : null;
const quantile = (values,q) => {
  const sorted=[...values].sort((a,b)=>a-b),i=(sorted.length-1)*q,lo=Math.floor(i);
  return lo===i?sorted[i]:sorted[lo]+(sorted[lo+1]-sorted[lo])*(i-lo);
};
const median = values => quantile(values,.5);
/** Minutes since the column's 04:00 start: 04:00 is 0, midnight 1200, 03:59 1439. */
export const sinceDayStart = minute => (minute-DAY_START+1440)%1440;
/** Clock time of a position measured from the day start. */
const clockAt = y => (y+DAY_START)%1440;

/**
 * The usual commit day: medians of each day's first and last commit (`start`,
 * `end`) over a USUAL_WINDOW_DAYS window centred on weekly samples, plus the
 * earlier quarter of first commits and later quarter of last commits
 * (`early`, `late`) for the longer days. Positions are `y`, minutes since the
 * 04:00 day start. A sample is null where too few days in its window say.
 */
export function usualHours(points) {
  const byDay=new Map();
  for(const {day,y} of points) {
    const span=byDay.get(day);
    byDay.set(day,span?{first:Math.min(span.first,y),last:Math.max(span.last,y),n:span.n+1}:{first:y,last:y,n:1});
  }
  // A single commit is both first and last; it says nothing about a day's span.
  for(const [day,span] of byDay)if(span.n<2)byDay.delete(day);
  const days=[...byDay.keys()].sort((a,b)=>a-b);
  if(!days.length)return [];
  const half=USUAL_WINDOW_DAYS/2,samples=[];
  for(let day=days[0];day<=days.at(-1);day+=USUAL_STEP_DAYS) {
    const window=days.filter(d=>d>=day-half&&d<day+half);
    if(window.length<USUAL_MIN_DAYS){samples.push({day,start:null,end:null,early:null,late:null});continue;}
    const firsts=window.map(d=>byDay.get(d).first),lasts=window.map(d=>byDay.get(d).last);
    samples.push({day,start:median(firsts),end:median(lasts),early:quantile(firsts,.25),late:quantile(lasts,.75)});
  }
  // Each sample is averaged with its neighbours, within an unbroken run, so the line reads as a trend, not a scribble.
  const smooth=key=>samples.map((p,i)=>{
    if(p[key]===null)return null;
    const near=[samples[i-1],p,samples[i+1]].filter(q=>q&&q[key]!==null).map(q=>q[key]);
    return near.reduce((a,b)=>a+b,0)/near.length;
  });
  const keys=['start','end','early','late'],smoothed=Object.fromEntries(keys.map(k=>[k,smooth(k)]));
  return samples.map((p,i)=>({day:p.day,...Object.fromEntries(keys.map(k=>[k,smoothed[k][i]]))}));
}

/**
 * Per person: every timed commit as {day, minute, y}: `day` is its column
 * counted from `from` (commits before 04:00 join the previous column), `minute`
 * its authored clock and `y` minutes since that column's 04:00 start;
 * a 7×24 punch card, the usual start and end lines, and plain shares for the
 * summary. Untimed commits are counted, never placed.
 */
export function clockActivity(index, contributors, {from,to}, {workingDaysById={}}={}) {
  if(!validDate(from)||!validDate(to)||from>to) return {from,to,days:0,rows:[]};
  const start=dayNumber(from),days=dayNumber(to)-start+1;
  const byId=new Map(contributors.map(c=>[String(c.id),[]]));
  for(const commit of index?.activity||[]) {
    if(commit.groupId==null||!validDate(commit.date)||commit.date<from||commit.date>to)continue;
    byId.get(String(commit.groupId))?.push(commit);
  }
  const rows=contributors.map(c=>{
    const schedule=scheduleById(workingDaysById,c.id);
    const punch=Array.from({length:7},()=>Array(24).fill(0));
    const points=[];
    let untimed=0,timed=0,inBand=0,offDay=0;
    for(const commit of byId.get(String(c.id))) {
      const minute=minuteOf(commit);
      if(minute===null){untimed++;continue;}
      timed++;
      const y=sinceDayStart(minute),day=dayNumber(commit.date)-(minute<DAY_START?1:0);
      // A 01:00 commit on the first date belongs to the evening before the range: counted, not drawn.
      if(day>=start)points.push({day:day-start,minute,y});
      punch[weekdayOf(day)][Math.floor(y/60)]++;
      if(minute>=CLOCK_BAND.from&&minute<CLOCK_BAND.to)inBand++;
      if(!schedule.isWorkingDay(commit.date))offDay++;
    }
    const offDays=[];
    for(let d=0;d<days;d++) if(!schedule.isWorkingDay(dateAtDay(start+d)))offDays.push(d);
    return {id:c.id,name:c.displayName??c.name??String(c.id),points,punch,offDays,timed,untimed,
      usual:usualHours(points),
      inBandShare:timed?inBand/timed:null,offDayShare:timed?offDay/timed:null};
  });
  return {from,to,days,rows};
}

const HOUR_H=3.5, PLOT_H=24*HOUR_H, CELL_W=7, CELL_H=12, LABEL_W=20;
// The punch card is as tall as the actogram (7 × 12 = 24 × 3.5), so rows line up.
const pct = share => share==null?'—':`${Math.round(share*100)}%`;
const hh = h => String(h).padStart(2,'0');
const at = y => (y/60*HOUR_H).toFixed(1);
/** Hour lines at 12:00, 18:00 and midnight, and their labels with 04:00 at the top. */
const GRID_HOURS=[12,18,0], LABEL_HOURS=[4,12,18,0];
const offsetHours = hour => sinceDayStart(hour*60)/60;

/** Months along the date axis; at narrow widths only every second, third or sixth month is named. */
function monthTicks(model, dayW) {
  const start=dayNumber(model.from),ticks=[];
  const step=[1,2,3,6,12].find(n=>n*30.4*dayW>=40)||12;
  for(let d=0;d<model.days;d++) {
    const date=dateAtDay(start+d),month=Number(date.slice(5,7))-1;
    if(!(d===0||date.endsWith('-01')))continue;
    const year=date.endsWith('-01-01');
    ticks.push({x:d*dayW,year,label:(d===0||month%step===0)?new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB',{month:'short',year:'2-digit',timeZone:'UTC'}):''});
  }
  // The first label is dropped when the next named tick would collide with it.
  if(ticks.length>1&&ticks[0].label){const next=ticks.slice(1).find(t=>t.label);if(next&&next.x-ticks[0].x<40)ticks[0].label='';}
  return ticks;
}

/** Unbroken runs of usual-hours samples, long enough to read as a trend. */
export function usualRuns(usual) {
  const runs=[];let run=[];
  for(const point of usual) {
    if(point.start===null){if(run.length)runs.push(run);run=[];continue;}
    run.push(point);
  }
  if(run.length)runs.push(run);
  return runs.filter(r=>r.length>=USUAL_MIN_RUN);
}
const xy = (p,key,dayW) => `${(p.day*dayW+dayW/2).toFixed(1)},${at(p[key])}`;
/** A filled ribbon between two keys, out along one edge and back along the other. */
const ribbon = (run,top,bottom,dayW,cls) => `<polygon class="${cls}" points="${[...run.map(p=>xy(p,top,dayW)),...[...run].reverse().map(p=>xy(p,bottom,dayW))].join(' ')}"/>`;
/** The usual-day ribbons (drawn beneath the marks) and their edge lines (drawn above). */
function usualDay(usual, dayW, colour) {
  const runs=usualRuns(usual);
  return {
    under:`<g class="clock-usual-day" fill="${colour}">${runs.map(r=>ribbon(r,'early','late',dayW,'clock-usual-outer')+ribbon(r,'start','end',dayW,'clock-usual-inner')).join('')}</g>`,
    over:`<g class="clock-usual-lines">${runs.map(r=>['start','end'].map(k=>`<polyline class="clock-usual" points="${r.map(p=>xy(p,k,dayW)).join(' ')}"/>`).join('')).join('')}</g>`,
  };
}

/** Each day's own first-to-last commit, for days with two or more commits. */
export function daySpans(points) {
  const byDay=new Map();
  for(const {day,y} of points) {
    const span=byDay.get(day);
    if(span){span.first=Math.min(span.first,y);span.last=Math.max(span.last,y);span.n++;}
    else byDay.set(day,{day,first:y,last:y,n:1});
  }
  return [...byDay.values()].filter(s=>s.n>1&&s.last>s.first).sort((a,b)=>a.day-b.day);
}

function actogram(row, model, colour, dayW) {
  const width=model.days*dayW;
  // Runs of days off become one tinted rect each, not one per day, and only
  // outside the 09–17 band, so the band stays one unbroken reference line.
  const runs=[];
  for(const d of dayW<1.5?[]:row.offDays){const last=runs.at(-1);if(last&&last.to===d-1)last.to=d;else runs.push({from:d,to:d});}
  const above=sinceDayStart(CLOCK_BAND.from)/60*HOUR_H,below=sinceDayStart(CLOCK_BAND.to)/60*HOUR_H;
  // At Fit widths a day is under a pixel and the tint only reads as hatching.
  const off=dayW<1.5?'':runs.map(r=>{const x=r.from*dayW,w=(r.to-r.from+1)*dayW;return `<rect class="clock-offday" x="${x}" y="0" width="${w}" height="${above}"/><rect class="clock-offday" x="${x}" y="${below}" width="${w}" height="${PLOT_H-below}"/>`;}).join('');
  const band=`<rect class="clock-band" x="0" y="${above}" width="${width}" height="${below-above}"/>`;
  const grid=GRID_HOURS.map(h=>`<line class="clock-grid${h===0?' is-midnight':''}" x1="0" x2="${width}" y1="${offsetHours(h)*HOUR_H}" y2="${offsetHours(h)*HOUR_H}"/>`).join('');
  // Marks stay legible when Fit packs many days into a pixel: they overlap and
  // darken instead of shrinking away.
  const size=Math.min(2.6,Math.max(1.6,dayW-.4));
  const dots=row.points.map(p=>`<rect x="${(p.day*dayW+dayW/2-size/2).toFixed(2)}" y="${(p.y/60*HOUR_H-size/2).toFixed(1)}" width="${size}" height="${size}"/>`).join('');
  const usual=usualDay(row.usual,dayW,colour);
  // A faint stroke per day from its first to its last commit: the real boundaries, under the marks.
  const spans=`<g class="clock-spans" stroke="${colour}" stroke-width="${Math.min(1.4,Math.max(.6,dayW*.45)).toFixed(2)}">${daySpans(row.points).map(s=>{const x=(s.day*dayW+dayW/2).toFixed(2);return `<line x1="${x}" x2="${x}" y1="${at(s.first)}" y2="${at(s.last)}"/>`;}).join('')}</g>`;
  return `<svg class="clock-actogram" width="${width}" height="${PLOT_H}" viewBox="0 0 ${width} ${PLOT_H}" role="img" aria-label="${row.name}: ${row.timed} timed commits from ${model.from} to ${model.to}, ${pct(row.inBandShare)} between 09:00 and 17:00">${off}${band}${usual.under}${grid}${spans}<g class="clock-dots" fill="${colour}">${dots}</g>${usual.over}</svg>`;
}

function punchCard(row, colour) {
  const max=Math.max(1,...row.punch.flat());
  const w=24*CELL_W,h=7*CELL_H;
  const band=`<rect class="clock-band" x="${sinceDayStart(CLOCK_BAND.from)/60*CELL_W}" y="0" width="${(CLOCK_BAND.to-CLOCK_BAND.from)/60*CELL_W}" height="${h}"/>`;
  const dots=row.punch.flatMap((hours,day)=>hours.map((n,hour)=>n?`<circle cx="${hour*CELL_W+CELL_W/2}" cy="${day*CELL_H+CELL_H/2}" r="${(.7+2.8*Math.sqrt(n/max)).toFixed(2)}"><title>${WEEKDAYS[day]}${hour+4>=24?' (night after)':''} ${hh((hour+4)%24)}:00–${hh((hour+5)%24)}:00 · ${n} commit${n===1?'':'s'}</title></circle>`:'')).join('');
  const grid=GRID_HOURS.map(hr=>`<line class="clock-grid${hr===0?' is-midnight':''}" x1="${offsetHours(hr)*CELL_W}" x2="${offsetHours(hr)*CELL_W}" y1="0" y2="${h}"/>`).join('');
  const days=WEEKDAYS.map((d,i)=>`<text x="-4" y="${i*CELL_H+CELL_H/2+3}" text-anchor="end">${d.slice(0,2)}</text>`).join('');
  return `<svg class="clock-punch" width="${w+LABEL_W}" height="${h}" viewBox="${-LABEL_W} 0 ${w+LABEL_W} ${h}" role="img" aria-label="${row.name}'s typical week: commits by weekday and hour">${band}${grid}${days}<g fill="${colour}">${dots}</g></svg>`;
}

/**
 * The whole board. `colourOf(id)` gives each person's colour and `esc`
 * escapes text. Rows share one date axis; names and punch cards stay put
 * while the actograms scroll sideways, unless `fit` squeezes them to `dayWidth`.
 */
export function renderClockPulse(model, {colourOf=()=>'#1d5f86', esc=String, dayWidth=CLOCK_DAY_WIDTH, fit=false}={}) {
  if(!model.rows.length||!model.days) return '';
  const dayW=dayWidth>0?dayWidth:CLOCK_DAY_WIDTH;
  const ticks=monthTicks(model,dayW),width=model.days*dayW;
  const axis=`<svg class="clock-axis" width="${width}" height="16" viewBox="0 0 ${width} 16" aria-hidden="true">${ticks.map(t=>`<line x1="${t.x}" x2="${t.x}" y1="${t.year?2:t.label?9:12}" y2="16"/>${t.label?`<text x="${t.x+2}" y="10">${esc(t.label)}</text>`:''}`).join('')}</svg>`;
  const hours=`<div class="clock-hours" aria-hidden="true">${LABEL_HOURS.map(h=>`<span style="top:${offsetHours(h)*HOUR_H}px">${hh(h)}</span>`).join('')}</div>`;
  const punchAxis=`<svg class="clock-punch-axis" width="${24*CELL_W+LABEL_W}" height="16" viewBox="${-LABEL_W} 0 ${24*CELL_W+LABEL_W} 16" aria-hidden="true">${[...LABEL_HOURS.map(h=>[offsetHours(h),h]),[24,4]].map(([x,h])=>`<text x="${x*CELL_W}" y="12" text-anchor="middle">${hh(h)}</text>`).join('')}</svg>`;
  const toggle=`<div class="segmented clock-fit" role="group" aria-label="Date axis">${[['scroll','Scroll'],['fit','Fit']].map(([key,label])=>`<button type="button" class="segment ${(key==='fit')===fit?'active':''}" data-action="clock-fit" data-clock-fit="${key}" aria-pressed="${(key==='fit')===fit}">${label}</button>`).join('')}</div>`;
  const rows=model.rows.map(row=>{
    const colour=colourOf(row.id);
    return `<div class="clock-row"><div class="clock-fixed"><div class="clock-person"><strong title="${esc(row.name)}">${esc(row.name)}</strong><small>${pct(row.inBandShare)} in 09–17</small><small>${pct(row.offDayShare)} on days off</small>${row.untimed?`<small>${row.untimed} without a time</small>`:''}</div>${punchCard(row,colour)}${hours}</div><div class="clock-plot" data-person-id="${esc(row.id)}"${row.timed?' data-action="clock-day" title="Hover a date for its commits; click to keep it open"':''}>${row.timed?actogram(row,model,colour,dayW):'<span class="clock-empty">No timed commits in these dates</span>'}</div></div>`;
  }).join('');
  return `<div class="clock-board ${fit?'is-fit':''}" data-from="${esc(model.from)}" data-day-width="${dayW}"><div class="clock-row clock-head"><div class="clock-fixed"><span class="clock-person">${toggle}</span><span class="clock-punch-head"><small>TYPICAL WEEK</small>${punchAxis}</span><span class="clock-hours"></span></div><div class="clock-plot">${axis}</div></div>${rows}<span class="clock-hover" hidden></span></div>`;
}

/** The date column under `x` (px from the actogram's left edge), snapped to the nearest day with commits within `reach` px. */
export function clockDayAt(points, x, dayW, reach=6) {
  let best=null,distance=Infinity;
  for(const {day} of points) {
    const d=Math.abs(day*dayW+dayW/2-x);
    if(d<distance){distance=d;best=day;}
  }
  return distance<=Math.max(reach,dayW/2)?best:null;
}

export function clockLegend() {
  return `<div class="clock-key"><span><i class="clock-key-band"></i>09:00–17:00 reference</span><span><i class="clock-key-off"></i>Day off in their schedule</span><span><i class="clock-key-dot"></i>One commit, at its authored time</span><span><i class="clock-key-span"></i>One day, first to last commit</span><span><i class="clock-key-usual-inner"></i>Usual commit day: median first to last commit, 4 weeks</span><span><i class="clock-key-usual-outer"></i>Longer days: earlier quarter of first commits to later quarter of last</span><span>Days run 04:00–04:00, so late nights stay with their evening</span><span class="clock-key-note">Author's own clock, not hours worked</span></div>`;
}
