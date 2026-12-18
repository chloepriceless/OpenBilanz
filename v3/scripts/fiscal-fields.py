"""Generate KSt monetary facts for the supported core-taxonomy statements.
Run from v3 after tools/setup-taxonomie.sh for both editions.
"""
from pathlib import Path
from collections import defaultdict
from xml.etree import ElementTree as ET
import re
import zipfile

summations = defaultdict(list)
children = defaultdict(set)
parents = defaultdict(set)

def fields(edition):
    with zipfile.ZipFile('../taxonomie/taxonomy-' + edition + '.zip') as package:
        def read(suffix):
            name, = [f for f in package.namelist() if '/xbrl/de-gaap-ci-' in f and f.endswith(suffix)]
            return ET.fromstring(package.read(name))
        def references(suffix):
            for ref in read(suffix).iter():
                if ref.tag.endswith('}reference'):
                    yield ref.get('id', '').split('reference_de-gaap-ci_')[-1], {
                        x.tag.split('}')[-1]: x.text for x in ref
                    }
        for network in ('balanceSheet','incomeStatement','incomeStatementMicroBilG',
                        'incomeStatementMicroBilG-subsidiary-classification','transfersTaxAssets'):
            for arc in read('-calculation-' + network + '.xml').iter():
                if not arc.tag.endswith('}calculationArc'): continue
                def end_point(side):
                    return arc.get('{http://www.w3.org/1999/xlink}' + side).split('de-gaap-ci_')[-1]
                parent, child = end_point('from'), end_point('to')
                children[edition, parent].add(child)
        declarations = {x.get('name'): x for x in read('04-01.xsd') if x.get('name')}
        # B.14.10 uses presentation hierarchies, independently of calculation rules.
        # Keep distinct networks. The micro entry point reuses some ordinary is.* tags.
        for network in ('balanceSheet', 'incomeStatement', 'incomeStatementMicroBilG'):
            xlink = '{http://www.w3.org/1999/xlink}'
            edges = defaultdict(set)
            # Both micro linkbases contribute to the same role. Locator labels,
            # however, are scoped to a single extended link.
            files = [network]
            if network == 'incomeStatementMicroBilG':
                files.append(network + '-subsidiary-classification')
            for name in files:
                for link in read('-presentation-' + name + '.xml').iter():
                    if not link.tag.endswith('}presentationLink'): continue
                    assert link.get(xlink+'role').endswith('/' + network)
                    loc = {e.get(xlink+'label'): e.get(xlink+'href').split('de-gaap-ci_')[-1]
                           for e in link if e.tag.endswith('}loc')}
                    for arc in link:
                        if not arc.tag.endswith('}presentationArc') or arc.get('use') == 'prohibited':
                            continue
                        edges[loc[arc.get(xlink+'to')]].add(loc[arc.get(xlink+'from')])
            def monetary(tag):
                e = declarations.get(tag)
                return e is not None and e.get('abstract') != 'true' and e.get('type') == 'xbrli:monetaryItemType'
            for child in edges:
                if not monetary(child): continue
                todo, seen = list(edges[child]), set()
                while todo:
                    parent = todo.pop()
                    if parent in seen: continue
                    seen.add(parent)
                    if monetary(parent):
                        parents[network, parent, child].add(edition)
                    else:
                        todo.extend(edges.get(parent, ()))
        dates = defaultdict(dict)
        for tag, props in references('04-01-reference.xml'):
            dates[re.sub(r'_\d+$', '', tag)].update(props)
        for tag, props in references('04-01-reference-fiscal.xml'):
            if not tag.startswith(('is.', 'bs.', 'BVV.', 'ismi.')): continue
            if props.get('legalFormKSt') != 'true' or props.get('onlyPermittedForSoBil_ErgBil') == 'true': continue
            if props.get('fiscalRequirement') == 'Summenmussfeld':
                if not tag.startswith(('bs.eqLiab.equity', 'bs.ass.deficitNotCoveredByCapital')):
                    summations[tag].append(edition)
            if props.get('fiscalRequirement') != 'Mussfeld': continue
            assert declarations[tag].get('type') == 'xbrli:monetaryItemType'
            assert declarations[tag].get('abstract') != 'true'
            # B.14.4.1/2: a fact is mandatory only within both validity periods.
            start = max(dates[tag].get('ValidSince', ''), props.get('fiscalValidSince', ''))
            ends = (dates[tag].get('ValidThrough'), props.get('fiscalValidThrough'))
            end = min(filter(None, ends), default='')
            if end and end < '2025-01-01': continue
            basis = {'handelsrechtlich':'tax','steuerlich':'commercial',None:''}[props.get('notPermittedFor')]
            yield (tag, props['typeOperatingResult'], basis, start if start > '2025-01-01' else '', end)

data = defaultdict(list)
for edition in ('6.9','6.10'):
    for fact in fields(edition):
        data[fact].append(edition)
with Path('packages/accounting/required-fields.ts').open('w') as f:
    print('// Generated by scripts/fiscal-fields.py from the official 6.9 and 6.10 XBRL packages.',file=f)
    print('// Name, income statement method, basis, valid since, valid through, single edition.',file=f)
    print('export const requiredFields: string[][] = [', file=f)
    for fact, editions in sorted(data.items()):
        row = list(fact) + [editions[0] if len(editions)==1 else '']
        while not row[-1]:row.pop()
        assert all(re.fullmatch('[a-zA-Z0-9._-]*', v) for v in row)
        print('  '+repr(row)+',', file=f)
    print(']',file=f)

    print('export const requiredTotals: string[][] = [', file=f)
    for name, editions in sorted(summations.items()):
        # Store suffixes relative to the parent for compact, reviewable calculation arcs.
        grouped = defaultdict(list)
        for ed in editions:
            links = sorted('.'+x[len(name)+1:] if x.startswith(name+'.') else x
                           for x in children[ed,name])
            grouped[' '.join(links)].append(ed)
        for links, versions in grouped.items():
            print('  '+repr([name,links]+(versions if len(versions)==1 else []))+',', file=f)
    print(']',file=f)

    print('// Presentation role, parent, space-separated children (relative suffix or full tag), edition.', file=f)
    print('export const presentation: string[][] = [', file=f)
    grouped = defaultdict(list)
    for (role, parent, child), editions in sorted(parents.items()):
        assert re.fullmatch('[a-zA-Z0-9._-]+',parent+child)
        suffix = child[len(parent):] if child.startswith(parent+'.') else child
        grouped[role,parent,sorted(editions)[0] if len(editions)==1 else ''].append(suffix)
    for (role,parent,ed),names in grouped.items():
        print('  '+repr([role,parent,' '.join(names)]+([ed] if ed else []))+',', file=f)
    print(']',file=f)
