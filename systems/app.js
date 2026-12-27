/* Shared metadata in, one row per system out. No separate taxonomy. */
(function () {
  'use strict';
  const PODCAST = 'https://podcast.everydaysystems.com';
  const keys = ['name', 'family', 'topic', 'live', 'first', 'last', 'activity'];
  const defaults = {q: '', topic: '', families: [], live: '', sort: 'first', dir: 'asc', page: 1, size: 25};
  const liveLabels = {yes: 'Yes', no: 'No', unknown: 'Unreviewed'};
  const liveKey = value => value === true ? 'yes' : value === false ? 'no' : 'unknown';
  const reviewMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value || '') ? new Date(value + '-01T00:00:00Z').toLocaleDateString('en-US', {month:'long', year:'numeric', timeZone:'UTC'}) : '';
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  const safeURL = value => { try { return ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; } };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
  const color = value => /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#666666';
  const day = value => Date.parse(value + 'T00:00:00Z');

  function validate(catalog, episodes) {
    if (!Array.isArray(catalog.groups) || !Array.isArray(catalog.systems) || !catalog.systems.length || !Array.isArray(episodes) || !episodes.length) throw Error('Incomplete metadata');
    const groups = new Set(catalog.groups.map(g => g.id));
    const systems = new Set(catalog.systems.map(s => s.id));
    if (systems.size !== catalog.systems.length || catalog.systems.some(s => !s.id || typeof s.name !== 'string' || !groups.has(s.group))) throw Error('Invalid catalog');
    const numbers = new Set();
    for (const ep of episodes) {
      if (!Number.isInteger(ep.number) || numbers.has(ep.number) || (ep.release_date && !validDate(ep.release_date))) throw Error('Invalid episode');
      numbers.add(ep.number);
      const focus = ep.systems?.focus || [], mentions = ep.systems?.mentions || [];
      if (!Array.isArray(focus) || !Array.isArray(mentions) || [...focus, ...mentions].some(id => !systems.has(id)) || focus.some(id => mentions.includes(id))) throw Error('Inconsistent episode tags');
    }
  }

  function defaultDirection(key) {
    return key === 'last' || key === 'activity' || key === 'live' ? 'desc' : 'asc';
  }

  function localDay(now) {
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function derive(catalog, episodes, pages, now = new Date()) {
    validate(catalog, episodes);
    const today = localDay(now);
    const byNumber = new Map(episodes.map(ep => [ep.number, ep]));
    return catalog.systems.map(system => {
      const family = catalog.groups.find(g => g.id === system.group);
      const topics = (catalog.topics || []).filter(t => t.systems.includes(system.id));
      const events = [];
      for (const ep of episodes) {
        const relation = ep.systems?.focus?.includes(system.id) ? 'focus' : ep.systems?.mentions?.includes(system.id) ? 'mention' : null;
        if (relation && validDate(ep.release_date)) events.push({date: ep.release_date, title: `#${ep.number}: ${ep.title}`, url: `${PODCAST}/episode/${ep.number}/`, kind: relation});
      }
      for (const p of pages.pages) if (p.systems.includes(system.id) && validDate(p.date) && safeURL(p.url)) events.push({date: p.date, title: p.title, url: p.url, kind: 'web'});
      events.sort((a, b) => a.date.localeCompare(b.date) || a.url.localeCompare(b.url));
      const unique = events.filter((e, i) => !events.slice(0, i).some(p => p.url === e.url && p.date === e.date));
      const homepage = pages.homepages[system.id];
      // A new system can arrive in the live feed before the next site build.
      const url = safeURL(homepage) ? homepage :
        unique.find(e => e.kind === 'focus')?.url || unique.find(e => e.kind === 'mention')?.url;
      const episode = byNumber.get(pages.blurb_episodes?.[system.id]);
      const blurb = episode?.systems?.focus?.includes(system.id) && episode.blurb;
      const description = blurb || pages.descriptions?.[system.id] || system.description || '';
      const latest = unique.findLast(e => day(e.date) <= today);
      const reviewedMonth = pages.practice_review?.reviewed_month;
      const status = pages.practice_review?.systems?.[system.id];
      const live = reviewMonth(reviewedMonth) && typeof status === 'boolean' ? status : null;
      return {...system, topics, topic: topics.map(t => t.label).join(', '), description, live, reviewedMonth, family: family.label, color: color(family.color), events: unique, latest, last: latest?.date || null, first: unique[0]?.date || null, source: unique[0]?.title || null, activity: unique.length, url};
    });
  }

  function readState(search, groups, topics = []) {
    const p = new URLSearchParams(search), state = {...defaults};
    state.q = (p.get('q') || '').slice(0, 200);
    const topic = (p.get('topic') || '').toLowerCase();
    state.topic = topics.find(t => t.label.toLowerCase() === topic || t.aliases?.includes(topic))?.label.toLowerCase() || '';
    state.live = ['yes', 'no'].includes(p.get('live')) ? p.get('live') : '';
    state.families = [...new Set((p.get('families') || '').split(','))].filter(id => groups.some(g => g.id === id));
    // Old links that sorted the separate source-title column now sort its date.
    state.sort = keys.includes(p.get('sort')) ? p.get('sort') : defaults.sort;
    state.dir = ['asc', 'desc'].includes(p.get('dir')) ? p.get('dir') : defaultDirection(state.sort);
    state.size = [25, 50, 100].includes(Number(p.get('size'))) ? Number(p.get('size')) : defaults.size;
    state.page = Math.min(10000, Math.max(1, parseInt(p.get('page'), 10) || 1));
    return state;
  }

  const topicTerms = t => [t.label, ...(t.aliases || []), ...t.keywords];

  function selectRows(rows, state) {
    const q = state.q.trim().toLocaleLowerCase();
    // A topic in an episode title doesn't apply to every system mentioned there.
    const directQuery = q && rows.some(r => r.name.toLocaleLowerCase() === q ||
      r.topics.some(t => topicTerms(t).some(word => word.toLocaleLowerCase() === q)));
    return rows.filter(r => {
      if (state.topic && !r.topics.some(t => t.label.toLowerCase() === state.topic)) return false;
      if (state.live && liveKey(r.live) !== state.live) return false;
      if (state.families.length && !state.families.includes(r.group)) return false;
      if (!q) return true;
      const terms = [r.name, r.description, r.family, ...(r.keywords || []),
        ...r.topics.flatMap(topicTerms)];
      if (!directQuery) terms.push(...r.events.map(e => e.title));
      return terms.some(term => term.toLocaleLowerCase().includes(q));
    }).sort((a, b) => {
      const av = a[state.sort], bv = b[state.sort];
      if (av == null || bv == null) return av == null && bv == null ? a.id.localeCompare(b.id) : av == null ? 1 : -1;
      const cmp = typeof av === 'number' || typeof av === 'boolean' ? Number(av) - Number(bv) : av.localeCompare(bv);
      return cmp * (state.dir === 'asc' ? 1 : -1) || a.id.localeCompare(b.id);
    });
  }

  function bounds(rows, now = new Date()) {
    const today = new Date(localDay(now));
    const dates = rows.flatMap(r => r.events.map(e => e.date)).filter(d => day(d) <= +today).sort();
    const start = dates.length ? `${dates[0].slice(0, 4)}-01-01` : `${today.getUTCFullYear()}-01-01`;
    return {start: day(start), end: +today, year: Number(start.slice(0, 4))};
  }

  function csv(rows, reviewedMonth = rows[0]?.reviewedMonth) {
    const cell = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
    const dated = event => event ? `${event.date} | ${event.url}` : '';
    const liveHeader = 'Live?' + (reviewMonth(reviewedMonth) ? ` (as of ${reviewMonth(reviewedMonth)})` : '');
    return [['System', 'Description', 'System Family', 'Topics', liveHeader, 'First Mentioned', 'Last Mentioned', 'References', 'Podcast & Page Timeline'], ...rows.map(r => [r.name, r.description, r.family, r.topic, liveLabels[liveKey(r.live)], dated(r.events[0]), dated(r.latest), r.activity, r.events.map(e => `${e.date} | ${e.kind} | ${e.title} | ${e.url}`).join('\n')])].map(row => row.map(cell).join(',')).join('\r\n');
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = {derive, selectRows, readState, bounds, csv, validate}; return; }

  const $ = id => document.getElementById(id);
  let data = JSON.parse($('systems-data').textContent), rows = derive(data.catalog, data.episodes, data.pages);
  const currentState = () => readState(location.search, data.catalog.groups, data.catalog.topics);
  let state = currentState(), filtered = [], scale;
  function loadTopics() {
    const select = $('topic');
    select.options.length = 1;
    for (const t of data.catalog.topics) {
      if (t.systems.length) select.add(new Option(`${t.label} (${t.systems.length})`, t.label.toLowerCase()));
    }
    select.value = state.topic;
    state.topic = select.value;
  }
  loadTopics();
  const clusters = new Map();
  const kindLabels = {focus: 'Podcast focus', mention: 'Podcast mention', web: 'Web page / archive'};

  function timeline(row) {
    const buckets = new Map(), marks = [];
    // Leave room for a 15px cluster even when the Topics column narrows the timeline.
    const spacing = 100 * 17 / Math.max(1, scale.width);
    const visible = row.events.filter(e => day(e.date) <= scale.end);
    const position = date => 2 + 96 * (day(date) - scale.start) / Math.max(1, scale.end - scale.start);
    for (const kind of ['focus', 'mention', 'web']) {
      let group = [], index = 0;
      for (const e of visible.filter(item => item.kind === kind)) {
        const average = group.reduce((sum, item) => sum + position(item.date), 0) / group.length;
        if (group.length && position(e.date) - average >= spacing) { buckets.set(`${kind}-${index++}`, group); group = []; }
        group.push(e);
      }
      if (group.length) buckets.set(`${kind}-${index}`, group);
    }
    const lanes = [[]];
    for (const [key, events] of buckets) {
      const e = events[0], x = events.reduce((sum, item) => sum + position(item.date), 0) / events.length;
      // Keep different source types distinct when they share a date.
      let lane = lanes.findIndex(xs => xs.every(other => Math.abs(other - x) >= spacing));
      if (lane < 0) lane = lanes.push([]) - 1;
      lanes[lane].push(x);
      const style = `left:${x}%;top:${12 + 17 * lane}px`;
      if (events.length > 1) {
        const id = `${row.id}-${key}`;
        clusters.set(id, events);
        marks.push(`<button type="button" class="mark cluster ${e.kind}" style="${style}" data-cluster="${escape(id)}" aria-haspopup="dialog" aria-expanded="false" aria-label="${events.length} ${kindLabels[e.kind]} references, ${events[0].date} to ${events.at(-1).date}; open source links">${events.length}</button>`);
        continue;
      }
      const label = `${e.title} · ${e.date} · ${kindLabels[e.kind]}`;
      marks.push(`<a class="mark ${e.kind}" href="${escape(e.url)}" style="${style}" data-tooltip="${escape(label)}" aria-label="${escape(label)}"></a>`);
    }
    const span = visible.length ? `<span class="life-span" aria-hidden="true" style="left:${position(visible[0].date)}%;width:${position(visible.at(-1).date) - position(visible[0].date)}%"></span>` : '';
    const activityLabel = visible.length ? `; indexed activity ${visible[0].date} to ${visible.at(-1).date}` : '; no dated activity through today';
    return `<div class="timeline" style="height:${24 + 17 * (lanes.length - 1)}px" aria-label="${escape(row.name)} reference timeline${activityLabel}">${span}${marks.join('')}</div><section id="sources-${escape(row.id)}" class="references" aria-label="Sources for ${escape(row.name)}" tabindex="-1" hidden><div class="source-heading"><strong>${escape(row.name)} · ${row.activity} sources</strong><button type="button" data-close-sources="${escape(row.id)}">Close</button></div><a class="podcast-drill" href="${PODCAST}/?systems=${encodeURIComponent(row.id)}">Filter podcast to this system ↗</a><ol>${row.events.map(e => `<li><a href="${escape(e.url)}">${escape(e.title)}</a><small>${e.date} · ${kindLabels[e.kind]}</small></li>`).join('')}</ol></section>`;
  }

  function dateLink(event) {
    if (!event) return 'Unknown';
    return `<a href="${escape(event.url)}" title="${escape(event.title)} · ${kindLabels[event.kind]}">${event.date}</a>`;
  }

  function descriptionHtml(row) {
    const text = escape(row.description || '—');
    return data.pages.italic_descriptions?.includes(row.id) ? `<em>${text}</em>` : text;
  }

  function topicButtons(row) {
    return row.topics.map(({label}) => {
      const value = label.toLowerCase();
      return `<button type="button" data-topic="${escape(value)}" aria-pressed="${state.topic === value}">${escape(label)}</button>`;
    }).join(' ') || '—';
  }

  function syncURL() {
    const p = new URLSearchParams();
    for (const key of ['q', 'topic', 'live', 'sort', 'dir', 'size', 'page']) if (state[key] !== defaults[key] || (key === 'dir' && state.dir !== defaultDirection(state.sort))) p.set(key, state[key]);
    if (state.families.length) p.set('families', state.families.join(','));
    history.replaceState(null, '', location.pathname + (p.size ? '?' + p : '') + location.hash);
  }

  function render(sync = true) {
    hideTooltip();
    clusters.clear();
    scale = bounds(rows);
    scale.width = $('axis').clientWidth;
    filtered = selectRows(rows, state);
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.size));
    state.page = Math.min(state.page, totalPages);
    $('search').value = state.q; $('page-size').value = state.size;
    $('live').value = state.live;
    $('topic').value = state.topic;
    $('families').innerHTML = '<span class="filter-label">Families</span>' + data.catalog.groups.map(g => `<button class="family" data-family="${escape(g.id)}" style="--tag-color:${color(g.color)}" aria-pressed="${state.families.includes(g.id)}">${escape(g.label)} <span>${rows.filter(r => r.group === g.id).length}</span></button>`).join('');
    const chips = [['q', state.q && `Search: ${state.q}`], ['live', state.live && `Live: ${liveLabels[state.live]}`], ...state.families.map(id => [id, data.catalog.groups.find(g => g.id === id).label])].filter(([, label]) => label);
    if (state.topic) chips.push(['topic', 'Topic: ' + $('topic').selectedOptions[0].text]);
    $('chips').innerHTML = chips.map(([key, label]) => `<button data-remove="${escape(key)}" aria-label="Remove filter ${escape(label)}">${escape(label)} ×</button>`).join('');
    $('clear').disabled = chips.length === 0;
    $('results').textContent = `${filtered.length} of ${rows.length} systems` + (filtered.length ? ` · ${1 + (state.page - 1) * state.size}–${Math.min(state.page * state.size, filtered.length)}` : ' · No matches');
    const years = [scale.year];
    for (let y = Math.ceil((scale.year + 1) / 5) * 5; y < new Date(scale.end).getUTCFullYear() - 1; y += 5) years.push(y);
    $('axis').innerHTML = years.map(y => `<span style="left:${2 + 96 * (day(`${y}-01-01`) - scale.start) / (scale.end - scale.start || 1)}%">${y}</span>`).join('') + '<span style="left:98%">Today</span>';
    document.querySelectorAll('th[data-key]').forEach(th => {
      const active = th.dataset.key === state.sort;
      th.setAttribute('aria-sort', active ? state.dir === 'asc' ? 'ascending' : 'descending' : 'none');
      th.querySelector('.sort-indicator').textContent = active ? state.dir === 'asc' ? '▲' : '▼' : '↕';
    });
    $('rows').innerHTML = filtered.slice((state.page - 1) * state.size, state.page * state.size).map(r => `<tr id="${escape(r.id)}" style="--tag-color:${r.color}"><td class="system-name">${r.url ? `<a href="${escape(r.url)}">${escape(r.name)}</a>` : escape(r.name)}</td><td class="description">${descriptionHtml(r)}</td><td><button class="family row-family" data-family="${escape(r.group)}" aria-pressed="${state.families.includes(r.group)}">${escape(r.family)}</button></td>
      <td class="topics">${topicButtons(r)}</td>
      <td class="live-status"><span class="live-badge ${liveKey(r.live)}">${liveLabels[liveKey(r.live)]}</span></td><td class="first-date">${dateLink(r.events[0])}</td><td class="last-date">${dateLink(r.latest)}</td><td class="reference-count">${r.activity ? `<a href="#sources-${escape(r.id)}" data-sources="${escape(r.id)}" aria-controls="sources-${escape(r.id)}" aria-expanded="false" aria-label="View ${r.activity} sources for ${escape(r.name)}">${r.activity.toLocaleString()}</a>` : '0'}</td><td class="timeline-cell">${timeline(r)}</td></tr>`).join('') || '<tr><td colspan="9" class="empty">No systems match these filters. Try clearing a filter.</td></tr>';
    const linkedSources = document.getElementById(location.hash.slice(1));
    if (linkedSources?.classList.contains('references')) setSources(linkedSources, true, false);
    $('pagination').hidden = totalPages <= 1;
    $('page-label').textContent = `Page ${state.page} of ${totalPages}`;
    document.querySelectorAll('[data-page]').forEach(b => { b.disabled = ['first', 'prev'].includes(b.dataset.page) ? state.page === 1 : state.page === totalPages; });
    if (sync) syncURL();
  }
  function change() { state.page = 1; render(); }
  function setSources(panel, open, focus = true) {
    panel.hidden = !open;
    const link = document.querySelector(`[data-sources][aria-controls="${CSS.escape(panel.id)}"]`);
    link?.setAttribute('aria-expanded', String(open));
    if (!open && location.hash === '#' + panel.id) history.replaceState(null, '', location.pathname + location.search);
    if (focus) {
      const target = open ? panel : link;
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'nearest', inline:'nearest'});
    }
  }
  document.addEventListener('click', e => {
    const link = e.target.closest('[data-sources]'), close = e.target.closest('[data-close-sources]');
    if (link && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); const panel = $(link.getAttribute('aria-controls')); setSources(panel, panel.hidden); }
    if (close) setSources(close.closest('.references'), false);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { const panel = e.target.closest('.references'); if (panel) setSources(panel, false); } });
  $('controls').hidden = false; $('actions').hidden = false;
  $('live').addEventListener('change', e => { state.live = e.target.value; change(); });
  $('topic').addEventListener('change', e => { state.topic = e.target.value; change(); });
  $('coverage-note').textContent = data.pages.coverage_note;
  $('search').addEventListener('input', e => { state.q = e.target.value.slice(0, 200); change(); });
  $('page-size').addEventListener('change', e => { state.size = Number(e.target.value); change(); });
  $('clear').addEventListener('click', () => { state = {...state, q: '', topic: '', families: [], live: ''}; change(); });
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.topic) {
      state.topic = state.topic === b.dataset.topic ? '' : b.dataset.topic;
      change();
      $('topic').focus();
    }
    if (b.dataset.family) {
      const id = b.dataset.family;
      state.families = state.families.includes(id) ? state.families.filter(x => x !== id) : [...state.families, id]; change();
      document.querySelector(`#families [data-family="${CSS.escape(id)}"]`)?.focus();
    }
    if (b.dataset.remove) { const key = b.dataset.remove; if (['q', 'topic', 'live'].includes(key)) state[key] = ''; else state.families = state.families.filter(x => x !== key); change(); $('clear').focus(); }
    if (b.dataset.sort) { const key = b.dataset.sort; state.dir = state.sort === key ? state.dir === 'asc' ? 'desc' : 'asc' : defaultDirection(key); state.sort = key; change(); }
    if (b.dataset.page) { const last = Math.max(1, Math.ceil(filtered.length / state.size)); state.page = ({first: 1, prev: state.page - 1, next: state.page + 1, last})[b.dataset.page]; render(); }
  });
  $('download').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv(filtered, data.pages.practice_review?.reviewed_month)], {type: 'text/csv;charset=utf-8'}));
    const a = document.createElement('a'); a.href = url; a.download = 'everyday-systems.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  let activeMark = null, hideTimer = null;
  function hideTooltip() {
    $('tooltip').hidden = true;
    activeMark?.setAttribute('aria-expanded', 'false');
    activeMark?.removeAttribute('aria-describedby');
  }
  function showTooltip(e) {
    const mark = e.target.closest('[data-tooltip], [data-cluster], [data-legend]'); if (!mark) return;
    clearTimeout(hideTimer);
    if (activeMark !== mark) hideTooltip();
    activeMark = mark;
    const tip = $('tooltip'), events = clusters.get(mark.dataset.cluster);
    tip.setAttribute('role', events ? 'dialog' : 'tooltip');
    tip.setAttribute('aria-label', events ? 'Nearby references' : mark.hasAttribute('data-legend') ? 'Timeline legend' : mark.hasAttribute('data-help') ? 'Live status' : 'Source information');
    if (events) {
      tip.innerHTML = `<strong>${events.length} nearby references</strong><ul>${events.map(item => `<li><a href="${escape(item.url)}">${escape(item.title)}</a><small>${item.date} · ${kindLabels[item.kind]}</small></li>`).join('')}</ul>`;
      mark.setAttribute('aria-expanded', 'true');
    } else if (mark.hasAttribute('data-legend')) {
      tip.replaceChildren($('timeline-legend').content.cloneNode(true));
      tip.querySelector('[data-scale-label]').textContent = `${scale.year}–today`;
      mark.setAttribute('aria-describedby', 'tooltip');
      mark.setAttribute('aria-expanded', 'true');
    } else { tip.textContent = mark.dataset.tooltip; mark.setAttribute('aria-describedby', 'tooltip'); if (mark.hasAttribute('data-help')) mark.setAttribute('aria-expanded', 'true'); }
    tip.hidden = false;
    const rect = mark.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - tip.offsetWidth - 8))}px`;
    tip.style.top = `${Math.max(8, Math.min(rect.bottom + 5, innerHeight - tip.offsetHeight - 8))}px`;
  }
  document.addEventListener('pointerover', showTooltip); document.addEventListener('focusin', showTooltip);
  document.addEventListener('click', e => { if (e.target.closest('[data-cluster]')) { showTooltip(e); $('tooltip').querySelector('a')?.focus(); } else if (e.target.closest('[data-legend], [data-help]')) showTooltip(e); else if (!e.target.closest('#tooltip')) hideTooltip(); });
  for (const type of ['pointerout', 'focusout']) document.addEventListener(type, e => {
    if (e.target.closest('[data-tooltip], [data-cluster], [data-legend], #tooltip') && !e.relatedTarget?.closest?.('#tooltip')) hideTimer = setTimeout(hideTooltip, 180);
  });
  $('tooltip').addEventListener('pointerover', () => clearTimeout(hideTimer));
  $('tooltip').addEventListener('focusin', () => clearTimeout(hideTimer));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('tooltip').contains(document.activeElement)) activeMark?.focus(); hideTooltip(); } });
  document.addEventListener('scroll', e => { if (!e.target.closest?.('#tooltip')) hideTooltip(); }, true);
  window.addEventListener('popstate', () => { state = currentState(); render(false); });
  render();
  new ResizeObserver(() => {
    if ($('axis').clientWidth !== scale.width) render(false);
  }).observe($('axis'));
  $('data-status').textContent = 'Saved metadata snapshot. Checking for podcast updates…';
  // A failed or inconsistent update never replaces the complete saved pair.
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 8000);
  Promise.all(['systems', 'episodes'].map(name => fetch(`${PODCAST}/metadata/${name}.json`, {signal: controller.signal, cache: 'no-cache'}).then(r => { if (!r.ok) throw Error('Metadata unavailable'); return r.json(); })))
    .then(([catalog, episodes]) => {
      if (!catalog.topics?.length || !data.catalog.systems.every(s => catalog.systems.some(next => next.id === s.id))) {
        throw Error('Podcast catalog is missing saved systems or topics');
      }
      const updated = derive(catalog, episodes, data.pages);
      data = {...data, catalog, episodes}; rows = updated;
      loadTopics();
      state.families = state.families.filter(id => catalog.groups.some(g => g.id === id)); render();
      $('data-status').textContent = 'Podcast metadata refreshed from the podcast site. Web references are curated separately.';
    }).catch(() => { $('data-status').textContent = `Live podcast metadata unavailable; showing the saved snapshot from ${data.snapshot_date}.`; })
    .finally(() => clearTimeout(timer));
})();
