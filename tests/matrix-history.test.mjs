import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {IMPACT_MATRIX_LIMIT, impactMatrixWindow, impactReleaseMatrix, impactReleaseMatrixCsv} from '../assets/impact-view.js';
import {intensityStyle,makeIntensityScale} from '../assets/value-colour.js';

const releases=Array.from({length:428},(_,i)=>{
  const year=2020+Math.floor(i/72);
  const month=String(1+Math.floor((i%72)/6)).padStart(2,'0');
  const day=String(1+i%6).padStart(2,'0');
  return {hash:`id-${i}`,tag:`v${year}.${i}`,date:`${year}-${month}-${day}`,transition:'patch',
    driver:{login:i===427?'@publisher':''},cells:['Ada','Ben','Cleo'].map((name,j)=>({name,id:`${j}`,value:i===427&&j===2?10000:j===0?2:(i%11),share:i%20,
    drove:i===427 && j===0,footprint:{commits:i%17,pathsCount:5,areasCount:2,churn:i*2}}))};
});
const model={metric:'commits',referenceLabel:'all imported contributors',releases};

test('every release in the scope is shown in one continuous matrix, oldest to newest',()=>{
  const window=impactMatrixWindow(releases);
  assert.equal(window.total,428);
  assert.equal(window.capped,false);
  assert.deepEqual(window.releases.map(r=>r.hash),releases.map(r=>r.hash));
  const markup=impactReleaseMatrix(model,{selectedHash:'id-427'});
  assert.equal((markup.match(/data-matrix-release="/g)||[]).length,428);
  assert.match(markup,/All 428 releases in these dates · v2020\.0 to v2025\.427/);
  assert.match(markup,/Jump to a tagged release/);
  assert.match(markup,/Export all 428/);
  assert.match(markup,/data-matrix-release="id-427" class="is-selected"/);
  assert.doesNotMatch(markup,/impact-matrix-page|Older|Newer|RELEASES PER PAGE|RELEASE YEAR/);
});

test('only a very large scope is cut, to its newest releases, and says so',()=>{
  const many=Array.from({length:IMPACT_MATRIX_LIMIT+50},(_,i)=>({...releases[i%428],hash:`big-${i}`,tag:`t${i}`}));
  const window=impactMatrixWindow(many);
  assert.equal(window.capped,true);
  assert.equal(window.shown,IMPACT_MATRIX_LIMIT);
  assert.equal(window.releases[0].hash,'big-50');
  assert.equal(window.releases.at(-1).hash,`big-${IMPACT_MATRIX_LIMIT+49}`);
  const markup=impactReleaseMatrix({...model,releases:many});
  const n=x=>x.toLocaleString('en-GB');
  assert.ok(markup.includes(`Newest ${n(IMPACT_MATRIX_LIMIT)} of ${n(IMPACT_MATRIX_LIMIT+50)} releases in these dates`));
  assert.ok(markup.includes(`Export all ${n(IMPACT_MATRIX_LIMIT+50)}`));
});

test('the exact same numerical value keeps one colour across the whole history',()=>{
  const markup=impactReleaseMatrix(model,{});
  const scale=makeIntensityScale(releases.flatMap(r=>r.cells.map(c=>c.value)));
  assert.ok(markup.includes(`style="${intensityStyle(2,scale)}"`));
  assert.match(markup,/one scale for the entire scoped release history/);
});

test('CSV contains all release-contributor pairs',()=>{
  const csv=impactReleaseMatrixCsv(model);
  assert.equal(csv.trimEnd().split('\r\n').length,1+428*3);
  assert.match(csv,/"v2020\.0"/);
  assert.match(csv,/"v2025\.427"/);
  assert.match(csv,/"Yes"/);
  const malicious={...model,releases:[{...releases[0],tag:'=BAD()',["cells"]:[{...releases[0].cells[0],name:'@evil()'}]}]};
  const safe=impactReleaseMatrixCsv(malicious);
  assert.match(safe,/"'=BAD\(\)"/);
  assert.match(safe,/"'@evil\(\)"/);
  const undefinedShare=impactReleaseMatrixCsv({...model,releases:[{...releases[0],cells:[{...releases[0].cells[0],share:null,value:null}]}]});
  assert.match(undefinedShare,/"","0","","5"/);
});

test('the matrix opens on the newest releases and jumps scroll a release into view',async()=>{
  const app=await readFile(new URL('../assets/app.js',import.meta.url),'utf8');
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  assert.match(app,/case 'impact-matrix-release-select':if\(t\.value\)matrixJump/);
  assert.match(app,/scroll\.scrollLeft=scroll\.scrollWidth/);
  assert.doesNotMatch(app,/impactMatrixPage|impactMatrixYear|impactMatrixSize|impactMatrixMode/);
  const version=html.match(/assets\/app\.js\?v=([^"\s]+)/)?.[1];
  assert.match(version,/^[a-z][\w-]+-20\d{6}-\d+$/);
});
