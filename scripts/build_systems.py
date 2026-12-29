#!/usr/bin/env python3
"""Build the crawlable systems view and offline podcast snapshot.

Run with the sibling podcast checkout, or --podcast-root PATH. At runtime the
view refreshes both podcast metadata files together from the canonical site.
"""
import argparse
import json
from datetime import date
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build(podcast_root):
    catalog = json.loads((podcast_root / 'metadata/systems.json').read_text())
    episodes = json.loads((podcast_root / 'metadata/episodes.json').read_text())
    pages = json.loads((ROOT / 'metadata/system-pages.json').read_text())
    pages['practice_review'] = json.loads((ROOT / 'metadata/system-practice.json').read_text())
    review = pages['practice_review']
    reviewed = date.fromisoformat(review['reviewed_month'] + '-01')
    review_label = reviewed.strftime('%B %Y')
    copy = json.loads((ROOT / 'metadata/system-descriptions.json').read_text())
    by_number = {e['number']: e for e in episodes}
    pages['descriptions'] = {}
    pages['italic_descriptions'] = [key for key, entry in copy.items() if entry.get('italic')]
    pages['blurb_episodes'] = {}
    for key, entry in copy.items():
        if 'episode' in entry:
            episode = by_number[entry['episode']]
            if key not in episode['systems']['focus'] or not episode.get('blurb'):
                raise ValueError(f'Check episode blurb for {key}')
            pages['blurb_episodes'][key] = episode['number']
            pages['homepages'].setdefault(key, f"https://podcast.everydaysystems.com/episode/{episode['number']}/")
            pages['descriptions'][key] = episode['blurb']
        else:
            pages['descriptions'][key] = entry['description']
    today = date.today().isoformat()
    ids = {s['id'] for s in catalog['systems']}
    groups = {g['id']: g for g in catalog['groups']}
    assert len(ids) == len(catalog['systems']), 'Duplicate system IDs'
    assert set(review['systems']) <= ids, 'Unknown practice-review system ID'
    assert all(type(value) is bool for value in review['systems'].values()), 'Practice status must be true or false'
    for p in pages['pages']:
        date.fromisoformat(p['date'])
        assert set(p['systems']) <= ids, 'Unknown page system ID'
        assert p['url'].startswith('https://')
    rows = []
    for s in catalog['systems']:
        events = [(p['date'], p['title'], p['url']) for p in pages['pages'] if s['id'] in p['systems']]
        for e in episodes:
            rel = e.get('systems', {})
            if s['id'] in rel.get('focus', []) + rel.get('mentions', []) and e.get('release_date'):
                events.append((e['release_date'], f"#{e['number']}: {e['title']}", f"https://podcast.everydaysystems.com/episode/{e['number']}/"))
        events = sorted({(event[2], event[0]): event for event in events}.values(), key=lambda event: (event[0], event[2]))
        first = events[0] if events else None
        last = next((event for event in reversed(events) if event[0] <= today), None)
        url = pages['homepages'].get(s['id'])
        if not url or not url.startswith('https://'):
            raise ValueError(f"Choose a landing page or episode for {s['id']} in metadata/system-pages.json")
        text = (pages['descriptions'].get(s['id']) or s.get('description') or '').strip()
        if text and not text.rstrip("'\"”’)").endswith(('.', '!', '?', '…')):
            text += '.'
        pages['descriptions'][s['id']] = text
        description = escape(text or '—')
        if s['id'] in pages['italic_descriptions']:
            description = f'<em>{description}</em>'
        row = f'<tr><td class="system-name"><a href="{escape(url)}">{escape(s["name"])}</a></td>'
        row += f'<td class="description">{description}</td><td>{escape(groups[s["group"]]["label"])}</td>'
        topics = [t['label'] for t in catalog.get('topics', []) if s['id'] in t['systems']]
        row += f'<td class="topics">{escape(", ".join(topics) or "—")}</td>'
        live = review['systems'].get(s['id'])
        live_label = 'Yes' if live is True else 'No' if live is False else 'Unreviewed'
        live_class = 'yes' if live is True else 'no' if live is False else 'unknown'
        row += f'<td class="live-status"><span class="live-badge {live_class}">{live_label}</span></td>'
        for label, event in [('first', first), ('last', last)]:
            row += f'<td class="{label}-date">'
            row += f'<a href="{escape(event[2])}" title="{escape(event[1])}">{event[0]}</a>' if event else 'Unknown'
            row += '</td>'
        row += f'<td class="reference-count">{len(events)}</td><td>Enable JavaScript for the timeline.</td></tr>'
        rows.append((first[0] if first else '9999', s['id'], row))
    payload = json.dumps({'catalog': catalog, 'episodes': episodes, 'pages': pages, 'snapshot_date': today}, ensure_ascii=False).replace('</', '<\\/')
    template = (ROOT / 'scripts/systems_template.html').read_text()
    output = template.replace('<!--SYSTEM_ROWS-->', '\n'.join(r[2] for r in sorted(rows))).replace('<!--SYSTEM_DATA-->', payload)
    output = output.replace('<!--REVIEW_MONTH-->', escape(review_label))
    output = output.replace('<p id="coverage-note"></p>', '<p id="coverage-note">' + escape(pages['coverage_note']) + '</p>')
    (ROOT / 'systems/index.html').write_text(output)
    print(f'Built systems/index.html: {len(rows)} systems, {len(episodes)} episodes, {len(pages["pages"])} web sources')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--podcast-root', type=Path, default=ROOT.parent / 'podcast.everydaysystems.com')
    build(parser.parse_args().podcast_root)
