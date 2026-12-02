/**
 * When in the day commits are recorded, at a glance: an actogram (one thin
 * column per date, time of day running down it, a mark per commit) beside a
 * punch card (weekday × hour) of the person's typical week.
 *
 * These are authored-commit clocks in each author's own time zone. They show
 * when changes were recorded, not hours worked, availability or effort.
 */
import {dayNumber,dateAtDay,validDate} from './domain.js?v=personas-20261202-25';
import {scheduleById} from './working-patterns.js?v=personas-20261202-25';

/** The reference band shaded on both charts: 09:00–17:00. */
export const CLOCK_BAND = Object.freeze({from:9*60,to:17*60});
const WEEKDAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
// 1970-01-01 (day 0) was a Thursday; Monday is 0.
const weekdayOf = day => (day+3)%7;
const minuteOf = commit => Number.isInteger(commit.hour)&&commit.hour>=0&&commit.hour<24&&
  Number.isInteger(commit.minute)&&commit.minute>=0&&commit.minute<60 ? commit.hour*60+commit.minute : null;

/**
 * Per person: every timed commit as {day, minute} (day counted from `from`),
 * a 7×24 punch card, and plain shares for the summary. Untimed commits are
 * counted, never placed.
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
    let untimed=0,inBand=0,offDay=0;
    for(const commit of byId.get(String(c.id))) {
      const minute=minuteOf(commit);
      if(minute===null){untimed++;continue;}
      const day=dayNumber(commit.date);
      points.push({day:day-start,minute});
      punch[weekdayOf(day)][Math.floor(minute/60)]++;
      if(minute>=CLOCK_BAND.from&&minute<CLOCK_BAND.to)inBand++;
      if(!schedule.isWorkingDay(commit.date))offDay++;
    }
    const offDays=[];
    for(let d=0;d<days;d++) if(!schedule.isWorkingDay(dateAtDay(start+d)))offDays.push(d);
    const timed=points.length;
    return {id:c.id,name:c.displayName??c.name??String(c.id),points,punch,offDays,timed,untimed,
      inBandShare:timed?inBand/timed:null,offDayShare:timed?offDay/timed:null};
  });
  return {from,to,days,rows};
}

// The punch card is as tall as the actogram (7 × 12 = 24 × 3.5), so rows line up.
const DAY_W=3, HOUR_H=3.5, PLOT_H=24*HOUR_H, CELL_W=7, CELL_H=12, LABEL_W=20;
const pct = share => share==null?'—':`${Math.round(share*100)}%`;
const hh = h => String(h).padStart(2,'0');

/** Months along the actogram's date axis. */
function monthTicks(model) {
  const start=dayNumber(model.from),ticks=[];
  for(let d=0;d<model.days;d++) {
    const date=dateAtDay(start+d);
    if(d===0||date.endsWith('-01')) ticks.push({x:d*DAY_W,label:new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB',{month:'short',year:'2-digit',timeZone:'UTC'}),year:date.endsWith('-01-01')});
  }
  return ticks;
}

function actogram(row, model, colour) {
  const width=model.days*DAY_W;
  // Runs of days off become one tinted rect each, not one per day, and only
  // outside the 09–17 band, so the band stays one unbroken reference line.
  const runs=[];
  for(const d of row.offDays){const last=runs.at(-1);if(last&&last.to===d-1)last.to=d;else runs.push({from:d,to:d});}
  const band=`<rect class="clock-band" x="0" y="${CLOCK_BAND.from/60*HOUR_H}" width="${width}" height="${(CLOCK_BAND.to-CLOCK_BAND.from)/60*HOUR_H}"/>`;
  const above=CLOCK_BAND.from/60*HOUR_H,below=CLOCK_BAND.to/60*HOUR_H;
  const off=runs.map(r=>{const x=r.from*DAY_W,w=(r.to-r.from+1)*DAY_W;return `<rect class="clock-offday" x="${x}" y="0" width="${w}" height="${above}"/><rect class="clock-offday" x="${x}" y="${below}" width="${w}" height="${PLOT_H-below}"/>`;}).join('');
  const grid=[6,12,18].map(h=>`<line class="clock-grid" x1="0" x2="${width}" y1="${h*HOUR_H}" y2="${h*HOUR_H}"/>`).join('');
  const dots=row.points.map(p=>`<rect x="${p.day*DAY_W+.3}" y="${(p.minute/60*HOUR_H-1.3).toFixed(1)}" width="2.6" height="2.6"/>`).join('');
  return `<svg class="clock-actogram" width="${width}" height="${PLOT_H}" viewBox="0 0 ${width} ${PLOT_H}" role="img" aria-label="${row.name}: ${row.timed} timed commits from ${model.from} to ${model.to}, ${pct(row.inBandShare)} between 09:00 and 17:00">${off}${band}${grid}<g class="clock-dots" fill="${colour}">${dots}</g></svg>`;
}

function punchCard(row, colour) {
  const max=Math.max(1,...row.punch.flat());
  const w=24*CELL_W,h=7*CELL_H;
  const band=`<rect class="clock-band" x="${CLOCK_BAND.from/60*CELL_W}" y="0" width="${(CLOCK_BAND.to-CLOCK_BAND.from)/60*CELL_W}" height="${h}"/>`;
  const dots=row.punch.flatMap((hours,day)=>hours.map((n,hour)=>n?`<circle cx="${hour*CELL_W+CELL_W/2}" cy="${day*CELL_H+CELL_H/2}" r="${(.7+2.8*Math.sqrt(n/max)).toFixed(2)}"><title>${WEEKDAYS[day]} ${hh(hour)}:00–${hh(hour+1)}:00 · ${n} commit${n===1?'':'s'}</title></circle>`:'')).join('');
  const grid=[6,12,18].map(hr=>`<line class="clock-grid" x1="${hr*CELL_W}" x2="${hr*CELL_W}" y1="0" y2="${h}"/>`).join('');
  const days=WEEKDAYS.map((d,i)=>`<text x="-4" y="${i*CELL_H+CELL_H/2+3}" text-anchor="end">${d.slice(0,2)}</text>`).join('');
  return `<svg class="clock-punch" width="${w+LABEL_W}" height="${h}" viewBox="${-LABEL_W} 0 ${w+LABEL_W} ${h}" role="img" aria-label="${row.name}'s typical week: commits by weekday and hour">${band}${grid}${days}<g fill="${colour}">${dots}</g></svg>`;
}

/**
 * The whole board. `colourOf(id)` gives each person's colour and `esc`
 * escapes text. Rows share one date axis; the punch cards and names stay put
 * while the actograms scroll sideways.
 */
export function renderClockPulse(model, {colourOf=()=>'#1d5f86', esc=String}={}) {
  if(!model.rows.length||!model.days) return '';
  const ticks=monthTicks(model),width=model.days*DAY_W;
  const axis=`<svg class="clock-axis" width="${width}" height="16" viewBox="0 0 ${width} 16" aria-hidden="true">${ticks.map(t=>`<line x1="${t.x}" x2="${t.x}" y1="${t.year?2:9}" y2="16"/><text x="${t.x+2}" y="10">${esc(t.label)}</text>`).join('')}</svg>`;
  const hours=`<div class="clock-hours" aria-hidden="true">${[0,6,12,18].map(h=>`<span style="top:${h*HOUR_H}px">${hh(h)}</span>`).join('')}</div>`;
  const punchAxis=`<svg class="clock-punch-axis" width="${24*CELL_W+LABEL_W}" height="16" viewBox="${-LABEL_W} 0 ${24*CELL_W+LABEL_W} 16" aria-hidden="true">${[0,6,12,18,24].map(h=>`<text x="${h*CELL_W}" y="12" text-anchor="middle">${hh(h)}</text>`).join('')}</svg>`;
  const rows=model.rows.map(row=>{
    const colour=colourOf(row.id);
    return `<div class="clock-row"><div class="clock-fixed"><div class="clock-person"><strong title="${esc(row.name)}">${esc(row.name)}</strong><small>${pct(row.inBandShare)} in 09–17</small><small>${pct(row.offDayShare)} on days off</small>${row.untimed?`<small>${row.untimed} without a time</small>`:''}</div>${punchCard(row,colour)}${hours}</div><div class="clock-plot">${row.timed?actogram(row,model,colour):'<span class="clock-empty">No timed commits in these dates</span>'}</div></div>`;
  }).join('');
  return `<div class="clock-board"><div class="clock-row clock-head"><div class="clock-fixed"><span class="clock-person"></span><span class="clock-punch-head"><small>TYPICAL WEEK</small>${punchAxis}</span><span class="clock-hours"></span></div><div class="clock-plot">${axis}</div></div>${rows}</div>`;
}

export function clockLegend() {
  return `<div class="clock-key"><span><i class="clock-key-band"></i>09:00–17:00 reference</span><span><i class="clock-key-off"></i>Day off in their schedule</span><span><i class="clock-key-dot"></i>One commit, at its authored time</span><span class="clock-key-note">Author's own clock, not hours worked</span></div>`;
}
