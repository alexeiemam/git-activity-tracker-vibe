/**
 * When in the day commits are recorded, at a glance: an actogram (one thin
 * column per date, time of day running down it, a mark per commit) beside a
 * punch card (weekday × hour) of the person's typical week.
 *
 * These are authored-commit clocks in each author's own time zone. They show
 * when changes were recorded, not hours worked, availability or effort.
 */
import {dayNumber,dateAtDay,validDate} from './domain.js?v=personas-20261204-42';
import {scheduleById} from './working-patterns.js?v=personas-20261204-42';
import {intensityPosition} from './value-colour.js?v=personas-20261204-42';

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
 *
 * `offDays` are columns that are not working days in the person's schedule.
 * Work on them can widen the usual day but never narrow it: the boundaries
 * come from working days, and a boundary computed with the off days as well
 * replaces one only where it is earlier (start, early) or later (end, late).
 * A short Saturday fix therefore cannot pull the line in. Where a window has
 * too few working days to say anything, all its days are used.
 */
function spanStats(spans) {
  const firsts=spans.map(s=>s.first),lasts=spans.map(s=>s.last);
  return {start:median(firsts),end:median(lasts),early:quantile(firsts,.25),late:quantile(lasts,.75)};
}

export function usualHours(points, {offDays=[]}={}) {
  const off=new Set(offDays);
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
    const working=window.filter(d=>!off.has(d));
    const all=spanStats(window.map(d=>byDay.get(d)));
    if(working.length<USUAL_MIN_DAYS||working.length===window.length){samples.push({day,...all});continue;}
    const base=spanStats(working.map(d=>byDay.get(d)));
    samples.push({day,start:Math.min(base.start,all.start),early:Math.min(base.early,all.early),end:Math.max(base.end,all.end),late:Math.max(base.late,all.late)});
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
/** Lines added plus deleted, the day view's "Line churn", for one commit. */
function commitLines(commit) {
  if(Array.isArray(commit.files)&&commit.files.length) return commit.files.reduce((n,f)=>n+(Number(f.added)||0)+(Number(f.deleted)||0),0);
  return (Number(commit.additions)||0)+(Number(commit.deletions)||0);
}

/** The one ink every mark in this view is drawn in; the person's own colour is only a swatch by their name. */
export const CLOCK_INK = '#202924';
/**
 * Commit size is how dark the ink is, in four steps: light is small, dark is
 * big. Hue on a 3px mark reads as a category, so size gets lightness only.
 */
export const SIZE_TONES = Object.freeze(['#b9c2bc','#86938b','#4f5d55','#202924']);
/** Commits that change no text lines (merges, binary files, empty commits) are an open mark. */
export const NO_LINES_TONE = '#ffffff';
/** Above this many commits the scale tops out at the 95th percentile: one vendored or generated commit would otherwise make every other mark the lightest step. */
export const SIZE_CAP_MIN_COMMITS = 20;
export const SIZE_CAP_PERCENTILE = .95;

/**
 * Commit size: lines added plus deleted, the day view's "Line churn", mapped by
 * square root of value like the day view, over every commit on the board so
 * people can be compared. Its own range, though: one commit is not one day.
 * Sizes past the cap share the darkest step.
 */
export function commitSizeScale(model) {
  const sizes=model.rows.flatMap(r=>r.points.map(p=>p.lines)).filter(n=>n>0).sort((a,b)=>a-b);
  if(!sizes.length) return {minPositive:null,max:0,top:0,capped:false};
  const top=sizes.at(-1);
  const max=sizes.length>=SIZE_CAP_MIN_COMMITS?sizes[Math.min(sizes.length-1,Math.ceil(sizes.length*SIZE_CAP_PERCENTILE)-1)]:top;
  return {minPositive:sizes[0],max,top,capped:max<top};
}
export const commitSizePosition = (lines, scale) => lines>0?(intensityPosition(Math.min(lines,scale.max),scale)??0):null;
/** The step (0–3) for a commit's size, or null when it changes no lines. */
export function commitSizeStep(lines, scale) {
  const at=commitSizePosition(lines,scale);
  return at===null?null:Math.min(SIZE_TONES.length-1,Math.floor(at*SIZE_TONES.length));
}
export function commitSizeColour(lines, scale) {
  const step=commitSizeStep(lines,scale);
  return step===null?NO_LINES_TONE:SIZE_TONES[step];
}
/** The smallest size in each step, for the key. */
export function commitSizeBreaks(scale) {
  if(!scale?.minPositive) return [];
  const lo=Math.sqrt(scale.minPositive),hi=Math.sqrt(scale.max);
  return SIZE_TONES.map((_,i)=>i?Math.ceil((lo+(hi-lo)*i/SIZE_TONES.length)**2):scale.minPositive);
}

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
      if(day>=start)points.push({day:day-start,minute,y,hash:commit.hash,lines:commitLines(commit)});
      punch[weekdayOf(day)][Math.floor(y/60)]++;
      if(minute>=CLOCK_BAND.from&&minute<CLOCK_BAND.to)inBand++;
      if(!schedule.isWorkingDay(commit.date))offDay++;
    }
    const offDays=[];
    for(let d=0;d<days;d++) if(!schedule.isWorkingDay(dateAtDay(start+d)))offDays.push(d);
    const usual=usualHours(points,{offDays});
    return {id:c.id,name:c.displayName??c.name??String(c.id),points,punch,offDays,timed,untimed,
      usual,gaps:usualGaps(points,usual).map(g=>({...g,fromDate:dateAtDay(start+g.from),toDate:dateAtDay(start+g.to),silenceFromDate:g.silenceFrom===null?null:dateAtDay(start+g.silenceFrom),silenceToDate:g.silenceTo===null?null:dateAtDay(start+g.silenceTo)})),
      inBandShare:timed?inBand/timed:null,offDayShare:timed?offDay/timed:null};
  });
  return {from,to,days,rows};
}

/**
 * Date-axis scales. Scroll and Zoom have fixed geometry; Fit takes whatever day
 * width fits the card at Scroll's height. Zoom also grows the hour, because
 * commits minutes apart sit on top of each other at 3.5px an hour.
 */
export const CLOCK_SCALES = Object.freeze({
  scroll:Object.freeze({dayW:CLOCK_DAY_WIDTH,hourH:3.5}),
  fit:Object.freeze({dayW:CLOCK_DAY_WIDTH,hourH:3.5}),
  zoom:Object.freeze({dayW:14,hourH:8}),
});
export const clockScaleOf = scale => CLOCK_SCALES[scale]?scale:'scroll';
/** One commit mark's side in px: as large as the column and hour allow, never vanishing in Fit. */
export const dotSize = (dayW,hourH) => Math.min(5,Math.max(1.6,Math.min(dayW-.4,hourH*.75)));

const CELL_W=7, CELL_H=12, LABEL_W=20;
// The punch card is as tall as the actogram at Scroll (7 × 12 = 24 × 3.5), so rows line up.
const pct = share => share==null?'—':`${Math.round(share*100)}%`;
const hh = h => String(h).padStart(2,'0');
const offsetHours = hour => sinceDayStart(hour*60)/60;
/**
 * Hour lines and labels, with 04:00 at the top. Clock lines are dashed (midnight a little darker); solid lines belong to the person.
 * 09 and 17 are labelled where their reference lines are; no grid line sits
 * within an hour of them, so the two never read as ordinary grid.
 */
const hourMarks = hourH => hourH>=6
  ? {grid:[13,21,0],labels:[4,9,13,17,21,0]}
  : {grid:[13,0],labels:[4,9,17,0]};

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
/** A break this long or longer with no commits at all reads as "quiet"; shorter, it is "thin" activity. */
export const QUIET_DAYS = 14;
/**
 * The breaks between drawn usual-day ribbons, and what is in them: the
 * longest stretch with no commits that overlaps the break (`silence`, from
 * `silenceFrom` to `silenceTo`, measured to the commits either side), the days with any commits and with two or more (the ones the
 * ribbon counts). A break with a silence of QUIET_DAYS or more is `quiet`
 * (time away from this repository); otherwise it is `thin` (commits, but too
 * few days with two or more for a ribbon). Days are column indices.
 */
export function usualGaps(points, usual) {
  const runs=usualRuns(usual),perDay=new Map();
  for(const {day} of points)perDay.set(day,(perDay.get(day)||0)+1);
  const days=[...perDay.keys()],first=Math.min(...days),last=Math.max(...days);
  const gaps=[];
  for(let i=0;i<runs.length-1;i++) {
    const from=runs[i].at(-1).day+1,to=runs[i+1][0].day-1;
    if(to<from)continue;
    let active=0,counting=0,commits=0,silence=0,silenceFrom=null;
    for(let d=from;d<=to;d++) {
      const n=perDay.get(d)||0;
      if(n){active++;commits+=n;if(n>1)counting++;continue;}
      // A silence is measured from the last commit before it to the next one
      // after, even past the break's edges: the ribbons reach into it, since
      // each sample looks two weeks either side.
      let a=d,b=d;
      while(a-1>=first&&!perDay.get(a-1))a--;
      while(b+1<=last&&!perDay.get(b+1))b++;
      if(b-a+1>silence){silence=b-a+1;silenceFrom=a;}
      d=Math.max(d,Math.min(b,to));
    }
    gaps.push({from,to,days:to-from+1,active,counting,commits,silence,silenceFrom,silenceTo:silenceFrom===null?null:silenceFrom+silence-1,kind:silence>=QUIET_DAYS?'quiet':'thin'});
  }
  return gaps;
}
const weeks = days => Math.max(1,Math.round(days/7));
/** The short label drawn in a break. */
export const gapLabel = gap => gap.kind==='quiet'?`${weeks(gap.silence)} wk quiet`:'thin';

export function usualRuns(usual) {
  const runs=[];let run=[];
  for(const point of usual) {
    if(point.start===null){if(run.length)runs.push(run);run=[];continue;}
    run.push(point);
  }
  if(run.length)runs.push(run);
  return runs.filter(r=>r.length>=USUAL_MIN_RUN);
}
const yAt = (y,g) => (y/60*g.hourH).toFixed(1);
const xAt = (day,g) => (day*g.dayW+g.dayW/2).toFixed(2);
const xy = (p,key,g) => `${xAt(p.day,g)},${yAt(p[key],g)}`;
/** A filled ribbon between two keys, out along one edge and back along the other. */
const ribbon = (run,top,bottom,g,cls) => `<polygon class="${cls}" points="${[...run.map(p=>xy(p,top,g)),...[...run].reverse().map(p=>xy(p,bottom,g))].join(' ')}"/>`;
/** The usual-day ribbons (drawn beneath the marks) and their edge lines (drawn above). */
function usualDay(usual, g, colour) {
  const runs=usualRuns(usual);
  return {
    under:`<g class="clock-usual-day" fill="${colour}">${runs.map(r=>ribbon(r,'early','late',g,'clock-usual-outer')+ribbon(r,'start','end',g,'clock-usual-inner')).join('')}</g>`,
    over:`<g class="clock-usual-lines">${runs.map(r=>['start','end'].map(k=>`<polyline class="clock-usual" points="${r.map(p=>xy(p,k,g)).join(' ')}"/>`).join('')).join('')}</g>`,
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

function actogram(row, model, colour, g, sizes) {
  const width=model.days*g.dayW,height=24*g.hourH;
  // Runs of days off become one tinted column each, not one per day. At Fit
  // widths a day is under a pixel and the tint only reads as hatching.
  const runs=[];
  for(const d of g.dayW<1.5?[]:row.offDays){const last=runs.at(-1);if(last&&last.to===d-1)last.to=d;else runs.push({from:d,to:d});}
  const above=sinceDayStart(CLOCK_BAND.from)/60*g.hourH,below=sinceDayStart(CLOCK_BAND.to)/60*g.hourH;
  const off=runs.map(r=>`<rect class="clock-offday" x="${r.from*g.dayW}" y="0" width="${(r.to-r.from+1)*g.dayW}" height="${height}"/>`).join('');
  // 09:00 and 17:00 are two lines, not a fill: the usual-day ribbon is the
  // only filled area, so grey means one thing.
  const band=`<g class="clock-band">${[above,below].map(y=>`<line x1="0" x2="${width}" y1="${y}" y2="${y}"/>`).join('')}</g>`;
  const grid=hourMarks(g.hourH).grid.map(h=>`<line class="clock-grid${h===0?' is-midnight':''}" x1="0" x2="${width}" y1="${offsetHours(h)*g.hourH}" y2="${offsetHours(h)*g.hourH}"/>`).join('');
  // Marks stay legible when Fit packs many days into a pixel: they overlap and
  // darken instead of shrinking away.
  // Every commit is one circle of one size; how dark it is gives its size.
  // Darker marks are drawn last, so where marks overlap the larger ones show.
  // (Mark size is kept for counts, in the typical week.)
  const r=(dotSize(g.dayW,g.hourH)/2).toFixed(2);
  const marks=row.points.map(p=>({p,step:commitSizeStep(p.lines,sizes)})).sort((a,b)=>(a.step??-1)-(b.step??-1));
  const dots=marks.map(({p,step})=>`<circle cx="${(p.day*g.dayW+g.dayW/2).toFixed(2)}" cy="${(p.y/60*g.hourH).toFixed(1)}" r="${r}"${step===null?' class="is-empty"':` fill="${SIZE_TONES[step]}"`}/>`).join('');
  const usual=usualDay(row.usual,g,colour);
  // Each break between ribbons gets a faint bracket at the top, and a label
  // where it fits (8px mono is about 5px a character).
  const gaps=`<g class="clock-gaps">${(row.gaps||[]).map((gap,i)=>{
    const x0=gap.from*g.dayW,x1=(gap.to+1)*g.dayW,label=gapLabel(gap),fits=x1-x0>=label.length*5+6;
    return `<g class="clock-gap" data-gap-index="${i}" tabindex="0" role="button" aria-label="${gapText(gap)}"><rect class="clock-gap-area" x="${x0.toFixed(2)}" y="0" width="${(x1-x0).toFixed(2)}" height="${height}"/><line x1="${(x0+1).toFixed(2)}" x2="${(x1-1).toFixed(2)}" y1="2.5" y2="2.5"/>${fits?`<text x="${((x0+x1)/2).toFixed(2)}" y="${g.hourH>=6?13:11}" text-anchor="middle">${label}</text>`:''}</g>`;
  }).join('')}</g>`;
  // A faint stroke per day from its first to its last commit: the real boundaries, under the marks.
  // Thin, and left out where a day is under 1.5px: there they only add grey.
  const spans=g.dayW<1.5?'':`<g class="clock-spans" stroke="${colour}" stroke-width="${Math.min(1,Math.max(.6,g.dayW*.35)).toFixed(2)}">${daySpans(row.points).map(s=>{const x=xAt(s.day,g);return `<line x1="${x}" x2="${x}" y1="${yAt(s.first,g)}" y2="${yAt(s.last,g)}"/>`;}).join('')}</g>`;
  return `<svg class="clock-actogram" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${row.name}: ${row.timed} timed commits from ${model.from} to ${model.to}, ${pct(row.inBandShare)} between 09:00 and 17:00">${off}${usual.under}${grid}${band}${gaps}${spans}<g class="clock-dots">${dots}</g>${usual.over}</svg>`;
}

function punchCard(row, colour) {
  const max=Math.max(1,...row.punch.flat());
  const w=24*CELL_W,h=7*CELL_H;
  const band=`<g class="clock-band">${[CLOCK_BAND.from,CLOCK_BAND.to].map(m=>sinceDayStart(m)/60*CELL_W).map(x=>`<line x1="${x}" x2="${x}" y1="0" y2="${h}"/>`).join('')}</g>`;
  const dots=row.punch.flatMap((hours,day)=>hours.map((n,hour)=>n?`<circle cx="${hour*CELL_W+CELL_W/2}" cy="${day*CELL_H+CELL_H/2}" r="${(.7+2.8*Math.sqrt(n/max)).toFixed(2)}"><title>${WEEKDAYS[day]}${hour+4>=24?' (night after)':''} ${hh((hour+4)%24)}:00–${hh((hour+5)%24)}:00 · ${n} commit${n===1?'':'s'}</title></circle>`:'')).join('');
  const grid=[13,0].map(hr=>`<line class="clock-grid${hr===0?' is-midnight':''}" x1="${offsetHours(hr)*CELL_W}" x2="${offsetHours(hr)*CELL_W}" y1="0" y2="${h}"/>`).join('');
  const days=WEEKDAYS.map((d,i)=>`<text x="-4" y="${i*CELL_H+CELL_H/2+3}" text-anchor="end">${d.slice(0,2)}</text>`).join('');
  return `<svg class="clock-punch" width="${w+LABEL_W}" height="${h}" viewBox="${-LABEL_W} 0 ${w+LABEL_W} ${h}" role="img" aria-label="${row.name}'s typical week: commits by weekday and hour">${band}${grid}${days}<g fill="${colour}">${dots}</g></svg>`;
}

/**
 * The whole board. `colourOf(id)` gives each person's colour, shown only as
 * a swatch by their name (the charts are all one ink), and `esc`
 * escapes text. Rows share one date axis; names and punch cards stay put
 * while the actograms scroll sideways. `scale` is scroll, fit or zoom; Fit
 * passes the `dayWidth` that fits the card.
 */
export function renderClockPulse(model, {colourOf=()=>'#1d5f86', esc=String, dayWidth, scale, fit=false}={}) {
  if(!model.rows.length||!model.days) return '';
  const key=clockScaleOf(scale??(fit?'fit':'scroll'));
  const g={...CLOCK_SCALES[key]};
  if(dayWidth>0)g.dayW=dayWidth;
  const ticks=monthTicks(model,g.dayW),width=model.days*g.dayW;
  const axis=`<svg class="clock-axis" width="${width}" height="16" viewBox="0 0 ${width} 16" aria-hidden="true">${ticks.map(t=>`<line x1="${t.x}" x2="${t.x}" y1="${t.year?2:t.label?9:12}" y2="16"/>${t.label?`<text x="${t.x+2}" y="10">${esc(t.label)}</text>`:''}`).join('')}</svg>`;
  const hours=`<div class="clock-hours" style="height:${24*g.hourH}px" aria-hidden="true">${hourMarks(g.hourH).labels.map(h=>`<span style="top:${offsetHours(h)*g.hourH}px">${hh(h)}</span>`).join('')}</div>`;
  const punchAxis=`<svg class="clock-punch-axis" width="${24*CELL_W+LABEL_W}" height="16" viewBox="${-LABEL_W} 0 ${24*CELL_W+LABEL_W} 16" aria-hidden="true">${[...[4,9,17,0].map(h=>[offsetHours(h),h]),[24,4]].map(([x,h])=>`<text x="${x*CELL_W}" y="12" text-anchor="middle">${hh(h)}</text>`).join('')}</svg>`;
  const toggle=`<div class="segmented clock-fit" role="group" aria-label="Date axis">${[['fit','Fit'],['scroll','Scroll'],['zoom','Zoom']].map(([k,label])=>`<button type="button" class="segment ${k===key?'active':''}" data-action="clock-scale" data-clock-scale="${k}" aria-pressed="${k===key}">${label}</button>`).join('')}</div>`;
  const sizes=commitSizeScale(model);
  const rows=model.rows.map(row=>{
    const colour=CLOCK_INK,swatch=colourOf(row.id);
    return `<div class="clock-row"><div class="clock-fixed"><div class="clock-person"><strong title="${esc(row.name)}"><i class="clock-swatch" style="background:${swatch}" aria-hidden="true"></i>${esc(row.name)}</strong><div class="clock-stats"><small>${pct(row.inBandShare)} in 09–17</small><small>${pct(row.offDayShare)} on days off</small>${row.untimed?`<small>${row.untimed} without a time</small>`:''}</div><div class="clock-readout" aria-live="polite"></div></div>${punchCard(row,colour)}${hours}</div><div class="clock-plot" data-person-id="${esc(row.id)}"${row.timed?' data-action="clock-day"':''}>${row.timed?actogram(row,model,colour,g,sizes):'<span class="clock-empty">No timed commits in these dates</span>'}</div></div>`;
  }).join('');
  return `<div class="clock-board is-${key}" data-from="${esc(model.from)}" data-scale="${key}" data-day-width="${g.dayW}" data-hour-height="${g.hourH}"><div class="clock-row clock-head"><div class="clock-fixed"><span class="clock-person">${toggle}</span><span class="clock-punch-head"><small>TYPICAL WEEK</small>${punchAxis}</span><span class="clock-hours"></span></div><div class="clock-plot">${axis}</div></div>${rows}<span class="clock-hover" hidden></span><span class="clock-ring" hidden></span></div>`;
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

/**
 * What the pointer at (x, y) in actogram px is on: a commit mark, with every
 * commit sharing that exact spot (`hashes`), or, away from any mark, the whole
 * day under it (`hashes` empty). Null when nothing with commits is near.
 */
export function clockPick(points, x, y, {dayW,hourH}, reach=6) {
  let best=null,distance=Infinity;
  for(const p of points) {
    const d=Math.hypot(p.day*dayW+dayW/2-x,p.y/60*hourH-y);
    if(d<distance){distance=d;best=p;}
  }
  if(best&&distance<=Math.max(4,dotSize(dayW,hourH))) {
    const same=points.filter(p=>p.day===best.day&&p.y===best.y);
    return {day:best.day,y:best.y,hashes:same.map(p=>p.hash)};
  }
  const day=clockDayAt(points,x,dayW,reach);
  return day===null?null:{day,y:null,hashes:[]};
}

/** The nearest earlier or later day with commits, for stepping with the arrow keys. */
export function clockStepDay(points, day, direction) {
  let best=null;
  for(const p of points) if(direction>0?p.day>day&&(best===null||p.day<best):p.day<day&&(best===null||p.day>best))best=p.day;
  return best;
}

const shortDate = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const shortDay = date => date?new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}):'';
const clock = minute => `${hh(Math.floor(minute/60))}:${hh(minute%60)}`;
const fmt = n => Number(n||0).toLocaleString('en-GB');

/**
 * The quiet hover readout beside a person's name: the commit under the
 * pointer (`commits` sharing that minute, the first described), or, with no
 * commit picked, the day's count and first-to-last time from `dayPoints`.
 */
/** One line describing a ribbon break, as text (for labels) or markup (for the readout). */
export function gapText(gap) {
  if(!gap) return '';
  return gap.kind==='quiet'
    ?`Ribbon break: ${weeks(gap.silence)} week${weeks(gap.silence)===1?'':'s'} with no commits, ${shortDay(gap.silenceFromDate)} – ${shortDay(gap.silenceToDate)}`
    :`Ribbon break: thin activity, ${gap.active} active day${gap.active===1?'':'s'} in ${weeks(gap.days)} week${weeks(gap.days)===1?'':'s'}, ${gap.counting} with two or more commits`;
}
export const gapReadout = gap => gap?`<span class="clock-readout-gap">${gapText(gap)}</span>`:'';

export function clockReadout({date, commits=[], dayPoints=[], gap=null}, esc=String) {
  if(commits.length) {
    const c=commits[0],more=commits.length>1?` <span class="clock-readout-more">+${commits.length-1} at this minute</span>`:'';
    const files=c.files?.length??0;
    return `<span class="clock-readout-when">${esc(clock(c.hour*60+(c.minute??0)))} · ${esc(shortDate(c.date))}</span><span class="clock-readout-subject">${esc(c.subject||'(No subject)')}${more}</span><span class="clock-readout-size"><b class="number-add">+${fmt(c.additions)}</b> <b class="number-del">−${fmt(c.deletions)}</b> · ${files} file${files===1?'':'s'}</span><span class="clock-readout-hint">Click for the day</span>`;
  }
  const minutes=dayPoints.map(p=>p.minute),ys=dayPoints.map(p=>p.y);
  const first=minutes[ys.indexOf(Math.min(...ys))],last=minutes[ys.indexOf(Math.max(...ys))];
  const n=dayPoints.length;
  return `<span class="clock-readout-when">${esc(shortDate(date))}</span><span class="clock-readout-subject">${n} commit${n===1?'':'s'}${n>1?` · ${clock(first)}–${clock(last)}`:n?` · ${clock(first)}`:''}</span>${gapReadout(gap)}<span class="clock-readout-hint">Click for the day</span>`;
}

/** The size key: an open mark for no lines, then the four steps with the smallest size in each. */
function sizeKey(scale) {
  const mark=(tone,cls='')=>`<i class="clock-key-mark${cls}"${tone?` style="background:${tone}"`:''}></i>`;
  if(!scale?.minPositive) return `<span>${mark(SIZE_TONES[2])}One commit, at its authored time</span>`;
  const breaks=commitSizeBreaks(scale);
  const steps=SIZE_TONES.map((tone,i)=>`${mark(tone)}${fmt(breaks[i])}`).join(' ');
  return `<span class="clock-key-sizes" title="Lines added plus deleted (the day view's Line churn), square root by value over every commit shown. ${scale.capped?`The darkest step starts below the 95th percentile, ${fmt(scale.max)} lines; the largest commit is ${fmt(scale.top)}. `:''}Each step is labelled with the smallest size in it.">One commit, darker when larger: ${mark('',' is-empty')}0 ${steps}+ lines</span>`;
}

export function clockLegend(model) {
  return `<div class="clock-key"><span><i class="clock-key-band"></i>09:00–17:00 reference (dashed lines are the clock; solid lines are the person)</span><span><i class="clock-key-off"></i>Day off in their schedule</span>${sizeKey(model?commitSizeScale(model):null)}<span><i class="clock-key-span"></i>One day, first to last commit (Scroll and Zoom)</span><span><i class="clock-key-usual-inner"></i>Usual commit day: median first to last commit, 4 weeks</span><span><i class="clock-key-usual-outer"></i>Longer days: earlier quarter of first commits to later quarter of last</span><span><i class="clock-key-gap"></i>Ribbon break: “quiet” is 2+ weeks with no commits; “thin” is commits on too few days</span><span>Days run 04:00–04:00, so late nights stay with their evening</span><span class="clock-key-note">Author's own clock, not hours worked</span></div><p class="clock-help">Point at a commit to read it beside the name; point at a day's empty hours for the day, or at a ribbon break for what it was (click to keep it). Click to open the day; then ↑ ↓ step through its commits and ← → through days.</p>`;
}
