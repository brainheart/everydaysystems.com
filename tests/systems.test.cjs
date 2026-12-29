const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {derive, selectRows, readState, bounds, csv, validate} = require('../systems/app.js');
const catalog = {groups: [{id:'body', label:'Body', color:'#123456'}], systems: [{id:'a', name:'Alpha', group:'body'}, {id:'b', name:'Beta', group:'body'}, {id:'c', name:'Undated', group:'body'}]};
const episodes = [{number:1, title:'First episode', release_date:'2006-01-01', systems:{focus:['a'], mentions:['b']}}, {number:2, title:'Later, "episode"', release_date:'2026-01-01', systems:{focus:['a'], mentions:[]}}];
const pages = {homepages:{}, pages:[{date:'2002-06-11', title:'Early page', url:'https://example.com/early', systems:['a']}]};

test('a web source can precede podcasts; each relationship is counted once', () => {
  const rows = derive(catalog, episodes, pages);
  assert.equal(rows[0].first, '2002-06-11');
  assert.equal(rows[0].events[0].kind, 'web');
  assert.equal(rows[0].activity, 3);
  assert.equal(rows[1].events[0].kind, 'mention');
  assert.equal(rows[2].first, null);
});
test('live additions and corrected tags flow into derived rows', () => {
  const newer = {...catalog, systems:[...catalog.systems, {id:'d', name:'New', group:'body'}]};
  const updated = [...episodes, {number:3, title:'New episode', release_date:'2026-10-06', systems:{focus:['d'], mentions:['b']}}];
  const rows = derive(newer, updated, pages);
  assert.equal(rows.length, 4); assert.equal(rows[3].first, '2026-10-06'); assert.equal(rows[1].activity, 2);
  assert.equal(rows[3].color, '#123456');
});
test('live systems prefer a dedicated page, then a focus episode, then a mention', () => {
  const later = {number:3, title:'About Beta', release_date:'2020-01-01', systems:{focus:['b']}};
  const rows = derive(catalog,episodes,pages);
  assert.equal(rows[0].url,'https://podcast.everydaysystems.com/episode/1/');
  assert.equal(rows[1].url,'https://podcast.everydaysystems.com/episode/1/');
  assert.equal(rows[2].url,undefined);
  assert.equal(derive(catalog,[...episodes,later],pages)[1].url,'https://podcast.everydaysystems.com/episode/3/');
  const dedicated = {...pages,homepages:{b:'https://example.com/beta/'}};
  assert.equal(derive(catalog,[...episodes,later],dedicated)[1].url,dedicated.homepages.b);
});

test('inconsistent live metadata is rejected before replacing a saved pair', () => {
  assert.throws(() => validate(catalog, [{...episodes[0], systems:{focus:['new-id'], mentions:[]}}]));
  assert.throws(() => validate(catalog, [{...episodes[0], systems:{focus:['a'], mentions:['a']}}]));
});
test('missing dates sort last in both directions with deterministic ties', () => {
  const rows = derive(catalog, episodes, pages);
  for (const dir of ['asc','desc']) assert.equal(selectRows(rows, {...readState('', catalog.groups), dir}).at(-1).id, 'c');
});
test('literal search, family, and topic filters compose', () => {
  const topics = [{label:'Habits', keywords:[], systems:['a','b']}, {label:'Tracking', keywords:[], systems:['b']}];
  const rows = derive({...catalog,topics}, episodes, pages), state = readState('?q=early&families=body&topic=habits', catalog.groups, topics);
  assert.deepEqual(selectRows(rows, state).map(r=>r.id), ['a']);
  assert.equal(selectRows(rows, {...state,q:'['}).length, 0);
  assert.equal(selectRows(rows, {...state,topic:'tracking'}).length, 0);
  assert.ok(csv(rows).includes('"Habits, Tracking"'));
});
test('URL state discards invalid keys, dates, families and sizes', () => {
  const state = readState('?sort=__proto__&dir=no&from=2002-02-31&families=body,unknown,body&size=-1&page=-10', catalog.groups);
  assert.equal(state.sort,'first'); assert.equal(state.dir,'asc');
  assert.deepEqual(readState('?from=2003-02-01&to=2004-01-01',catalog.groups),readState('',catalog.groups));
  assert.deepEqual(state.families,['body']); assert.ok(!('size' in state) && !('page' in state));
});
test('timeline uses earliest indexed year through today, never future publication dates', () => {
  const rows = derive(catalog, [...episodes,{number:3,title:'Future',release_date:'2030-01-01',systems:{focus:['a'],mentions:[]}}], pages);
  const scale = bounds(rows,new Date(2026,9,6));
  assert.equal(scale.start,Date.parse('2002-01-01T00:00:00Z'));
  assert.equal(scale.end,Date.parse('2026-10-06T00:00:00Z'));
});
test('reference totals deduplicate a dated source and sort numerically', () => {
  const rows = derive(catalog,episodes,{...pages,pages:[...pages.pages,...pages.pages]});
  assert.equal(rows[0].activity,3);
  const state = readState('?sort=activity',catalog.groups);
  assert.equal(state.dir,'desc');
  assert.deepEqual(selectRows(rows,state).map(r=>r.activity),[3,1,0]);
  assert.equal(readState('?sort=source',catalog.groups).sort,'first');
});
test('CSV exports every selected row and preserves titles, dates and source URLs', () => {
  const output = csv(derive(catalog,episodes,pages));
  assert.ok(output.includes('Later, ""episode""')); // Part of the timeline cell.
  assert.ok(output.includes('https://example.com/early'));
  assert.ok(output.includes('"Undated"'));
  assert.equal(csv([]).split('\r\n').length,1);
});
test('curated references use real dates and resolve to the saved catalog', () => {
  const root = path.resolve(__dirname,'..');
  const html = fs.readFileSync(path.join(root,'systems/index.html'),'utf8');
  const snapshot = JSON.parse(html.match(/<script id="systems-data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
  const rows = derive(snapshot.catalog,snapshot.episodes,snapshot.pages);
  assert.equal(rows.length,snapshot.catalog.systems.length);
  const ids = new Set(rows.map(r=>r.id));
  const dedicated = JSON.parse(fs.readFileSync(path.join(root,'metadata/system-pages.json'),'utf8')).homepages;
  for (const row of rows) {
    assert.match(row.description, /[.!?…]["'”’)]*$/, row.id);
    assert.ok(row.url?.startsWith('https://'),row.id);
    if (new URL(row.url).hostname === 'podcast.everydaysystems.com') {
      assert.ok(row.events.some(e=>e.kind==='focus' && e.url===row.url),row.id);
    } else {
      assert.equal(row.url,dedicated[row.id]);
    }
  }
  for (const page of snapshot.pages.pages) {
    assert.ok(page.evidence);
    assert.ok(page.systems.every(id=>ids.has(id)));
    assert.equal(new Date(page.date).toISOString().slice(0,10),page.date);
  }
});

test('last mention follows published references, with unknown dates always last', () => {
  const extra = {date:'2026-04-01', title:'New page', url:'https://example.com/new', systems:['b']};
  const rows = derive(catalog, [...episodes, {number:3,title:'Upcoming',release_date:'2027-01-01',systems:{focus:['a']}}],
    {...pages, pages:[...pages.pages, extra]}, new Date(2026,3,1));
  assert.deepEqual(rows.map(r=>r.last), ['2026-01-01','2026-04-01',null]);
  assert.equal(rows[1].latest.url,extra.url);
  assert.ok(csv(rows).includes('"2026-04-01 | https://example.com/new"'));
  assert.deepEqual(selectRows(rows,readState('?sort=last',catalog.groups)).map(r=>r.id),['b','a','c']);
  assert.deepEqual(selectRows(rows,readState('?sort=last&dir=asc',catalog.groups)).map(r=>r.id),['a','b','c']);
});

test('a selected episode supplies its punctuated blurb, with saved and editorial fallbacks', () => {
  const copy = {...pages, blurb_episodes:{a:1}, descriptions:{a:'Saved',b:'Local'}};
  const updated = episodes.map(e=>({...e,blurb:'Episode '+e.number}));
  assert.deepEqual(derive(catalog,updated,copy).map(r=>r.description),['Episode 1.','Local.','']);
  assert.equal(derive(catalog,episodes,copy)[0].description,'Saved.');
});

test('practice review stays separate from references; new systems remain unreviewed', () => {
  const reviewed = {...pages, practice_review:{reviewed_month:'2026-12',systems:{a:true,b:false}}};
  const rows = derive(catalog,episodes,reviewed);
  assert.deepEqual(rows.map(r=>r.live),[true,false,null]);
  const newer = [...episodes,{number:3,title:'New mention',release_date:'2026-12-25',systems:{focus:['b']}}];
  assert.equal(derive(catalog,newer,reviewed)[1].live,false);
  assert.deepEqual(selectRows(rows,readState('?live=no&families=body&q=beta',catalog.groups)).map(r=>r.id),['b']);
  assert.deepEqual(selectRows(rows,readState('?live=yes',catalog.groups)).map(r=>r.id),['a']);
  assert.equal(readState('?live=unknown',catalog.groups).live,'');
  assert.equal(readState('?live=invalid',catalog.groups).live,'');
  assert.deepEqual(selectRows(rows,readState('?sort=live',catalog.groups)).map(r=>r.id),['a','b','c']);
  assert.deepEqual(selectRows(rows,readState('?sort=live&dir=asc',catalog.groups)).map(r=>r.id),['b','a','c']);
  assert.ok(csv(rows).includes('Live? (as of December 2026)'));
  assert.ok(csv(rows).includes('"Unreviewed"'));
  assert.ok(csv([],reviewed.practice_review.reviewed_month).includes('December 2026'));
});

test('December 2026 review marks the specified systems as not live', () => {
  const review = JSON.parse(fs.readFileSync(path.resolve(__dirname,'../metadata/system-practice.json'),'utf8'));
  assert.equal(review.reviewed_month,'2026-12');
  assert.deepEqual(Object.keys(review.systems).filter(id=>!review.systems[id]).sort(),
    ['chain-self-command','habitcal','monthly-resolution','no-solitary-snacking','personal-olympics','scribal-filter']);
});
