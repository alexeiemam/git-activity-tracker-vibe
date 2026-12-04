import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {keptSession,setKeptSession} from '../assets/local-history.js';

test('the kept-session pointer round-trips, and lapses after 30 days without a save',()=>{
  setKeptSession(null);
  assert.equal(keptSession(),null);
  setKeptSession({id:'abcdef123456',savedAt:Date.now(),label:'12 commits'});
  assert.equal(keptSession().label,'12 commits');
  setKeptSession({id:'abcdef123456',savedAt:Date.now()-31*86400_000,label:'old'});
  assert.equal(keptSession(),null,'an expired copy is not offered');
  setKeptSession({id:'../bad',savedAt:Date.now()});
  assert.equal(keptSession(),null,'only well-formed ids are trusted');
  setKeptSession(null);
});

test('keeping is autosaved after changes, replaced by a new session and fully cleared when off',()=>{
  const app=readFileSync(new URL('../assets/app.js',import.meta.url),'utf8');
  assert.match(app,/function scheduleKeep/);
  assert.match(app,/if\(fresh\)await clearLocalHistory\(\)/,'a new session replaces the kept one');
  assert.match(app,/await clearLocalHistory\(\)\.catch\(\(\)=>\{\}\);\s*setKeptSession\(null\)/,'turning it off deletes every stored copy');
  assert.doesNotMatch(app,/enableLocalLinks|local-copy-url/);
});
