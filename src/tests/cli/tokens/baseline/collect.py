#!/usr/bin/env python3
"""Token baseline collector. Read-only. Emits aggregates only (no message content) as JSON on stdout.
Usage: collect.py --end 2026-12-02T17:50:00Z --days 7 [--today 2026-12-02]"""
import json, glob, os, re, sys, argparse, statistics, collections
from datetime import datetime, timedelta, timezone

ap = argparse.ArgumentParser()
ap.add_argument('--end', required=True); ap.add_argument('--days', type=int, default=7)
ap.add_argument('--today', default=None); ap.add_argument('--machine', default=os.uname().nodename)
a = ap.parse_args()
def P(s): return datetime.fromisoformat(s.replace('Z', '+00:00'))
END = P(a.end); START = END - timedelta(days=a.days)
TODAY0 = P((a.today or a.end[:10]) + 'T00:00:00Z')
W = dict(i=1.0, cc=1.25, cr=0.1, o=5.0)
def wt(u): return u['i']*W['i'] + u['cc']*W['cc'] + u['cr']*W['cr'] + u['o']*W['o']
def Z(): return dict(i=0, cc=0, cr=0, o=0, calls=0)
def add(t, u):
    for k in ('i','cc','cr','o'): t[k] += u[k]
    t['calls'] += 1
def ts(d):
    s = d.get('timestamp')
    try: return P(s) if s else None
    except Exception: return None

HOME = os.path.expanduser('~')
root = HOME + '/.claude/projects'
files = []
for f in glob.glob(root + '/*/*.jsonl'): files.append((f, 'main'))
for f in glob.glob(root + '/*/*/subagents/*.jsonl'): files.append((f, 'sub'))
for f in glob.glob(root + '/*/*/subagents/**/*.jsonl', recursive=True):
    if (f, 'sub') not in files: files.append((f, 'sub'))
files = [x for x in files if datetime.fromtimestamp(os.path.getmtime(x[0]), timezone.utc) >= START]
files.sort(key=lambda x: os.path.getmtime(x[0]))

def bot_of(proj):
    m = re.search(r'-orca-bots-(.+)$', proj)
    if m: return m.group(1)
    if '-orca-workspaces-' in proj: return 'other:orca-workspaces'
    if re.search(r'-kis-', proj) or proj.endswith('-kis'): return 'other:kis-project-chats'
    return 'other:misc'

seen = set()
by_bot_model = collections.defaultdict(lambda: collections.defaultdict(Z))   # bot -> model -> tokens (main+sub)
by_bot_kind = collections.defaultdict(lambda: collections.defaultdict(Z))     # bot -> main/sub
sessions = []
wakes_by = collections.defaultdict(lambda: collections.defaultdict(lambda: dict(n=0, w=0.0, tok=Z(), noreply=0, noreply_w=0.0)))
kind_ctx = collections.defaultdict(list)
first_ctx = collections.defaultdict(list); all_ctx = collections.defaultdict(list)
today_mail = []
firstcalls = collections.defaultdict(lambda: dict(n=0, cold=0, cc=0, ctx=[], w=0.0))
daily = collections.defaultdict(lambda: collections.defaultdict(float))  # bot -> date -> weighted

def user_texts(d):
    co = d['message'].get('content')
    if isinstance(co, str): return [co], False
    out = []; only_tool = True
    for b in co:
        if b.get('type') == 'tool_result': continue
        only_tool = False
        out.append(b.get('text', '') if b.get('type') == 'text' else '<' + str(b.get('type')) + '>')
    return out, only_tool

def classify_entry(d, texts):
    org = d.get('origin') or {}
    k = org.get('kind') if isinstance(org, dict) else None
    t0 = [t for t in texts if t.strip()]
    h = t0[0] if t0 else ''
    if k == 'task-notification' or h.startswith('<task-notif'): return 'notification', None
    if h.startswith('──── From:') or k == 'peer' or h.startswith('Another Claude session sent'):
        m = re.match(r'──── From: (\S+).*?\((\w[\w-]*)\) ────', h)
        sender = m.group(1) if m else (org.get('from') if isinstance(org, dict) else None) or '?'
        kind = m.group(2) if m else 'peer'
        if sender == 'ORCA:ITEMS': return 'automation', None
        return 'mail', dict(sender=sender[:40], kind=kind)
    if h.startswith('[Orca') or h.startswith('[Your SOUL') or h.startswith('[Your MEMORY') or h.startswith('<system-reminder>'): return 'inject', None
    if h.startswith('Stop hook feedback'): return 'other_hook', None
    if h.startswith('Name this chat'): return 'other_title', None
    if h.startswith('[Image:') or h.startswith('<image>') : return 'inject', None
    if d.get('isMeta'): return 'other', None
    return 'owner', None

PRI = ['owner', 'mail', 'notification', 'automation', 'inject', 'other_hook', 'other_title', 'other']
def group_class(cl):
    for p in PRI:
        if p in cl:
            return 'automation' if p == 'inject' else p
    return 'other'

for f, kind in files:
    proj = f[len(root)+1:].split('/')[0]
    bot = bot_of(proj)
    sid = os.path.basename(f)[:-6] if kind == 'main' else f.split('/')[-3]
    ents = []
    try:
        for l in open(f):
            try: ents.append(json.loads(l))
            except Exception: pass
    except Exception: continue
    # pass 1: dedupe assistant by message id (max usage per id), keep first-appearance order
    amap = {}; order = []
    for idx, d in enumerate(ents):
        if d.get('type') != 'assistant': continue
        m = d.get('message') or {}; u = m.get('usage') or {}
        mid = m.get('id') or d.get('uuid')
        cur = dict(i=u.get('input_tokens', 0) or 0, cc=u.get('cache_creation_input_tokens', 0) or 0,
                   cr=u.get('cache_read_input_tokens', 0) or 0, o=u.get('output_tokens', 0) or 0)
        if mid in amap:
            for k in cur: amap[mid]['u'][k] = max(amap[mid]['u'][k], cur[k])
            tx = [b.get('text', '') for b in (m.get('content') or []) if isinstance(b, dict) and b.get('type') == 'text']
            if tx: amap[mid]['text'] = ''.join(tx).strip()
        else:
            tx = [b.get('text', '') for b in (m.get('content') or []) if isinstance(b, dict) and b.get('type') == 'text']
            amap[mid] = dict(u=cur, model=m.get('model') or '?', ts=ts(d), idx=idx, text=''.join(tx).strip(), syn=(m.get('model') == '<synthetic>'))
            order.append(mid)
    sess = dict(session=sid[:8], bot=bot, kind=kind, t=Z(), compactions=0, first=None, last=None, models=collections.Counter(),
                project_class=('home' if bot[:6] != 'other:' else bot))
    first_done = False
    cur_wake = None; last_kind = None
    ent_assist = {amap[m]['idx']: m for m in order}
    # compactions
    for d in ents:
        t = ts(d)
        if t and START <= t <= END and ((d.get('type') == 'system' and d.get('subtype') == 'compact_boundary') or d.get('isCompactSummary')):
            if d.get('type') == 'system': sess['compactions'] += 1
    def close_wake():
        global cur_wake
        if cur_wake is None: return
        w = cur_wake
        w['cls'] = w['cl'] if isinstance(w['cl'], str) else group_class(w['cl'])
        if START <= w['ts'] <= END and kind == 'main':
            rec = wakes_by[bot][w['cls']]
            rec['n'] += 1; rec['w'] += w['w']
            for k in ('i','cc','cr','o'): rec['tok'][k] += w['tok'][k]
            rec['tok']['calls'] += w['tok']['calls']
            if w['last_text'] == 'NO_REPLY': rec['noreply'] += 1; rec['noreply_w'] += w['w']
            if w.get('f'):
                fc = firstcalls[bot]; fc['n'] += 1; fc['cc'] += w['f'][1]; fc['ctx'].append(w['f'][0]); fc['w'] += w['f'][2]
                if w['f'][0] and w['f'][1] / w['f'][0] > 0.5: fc['cold'] += 1
            if w['cls'] == 'mail' and w['ts'] >= TODAY0:
                today_mail.append(dict(bot=bot, t=w['ts'].strftime('%H:%M'), kind=w['mk']['kind'] if w['mk'] else None,
                                       sender=(w['mk']['sender'][-6:] if w['mk'] else None), w=round(w['w']), noreply=w['last_text'] == 'NO_REPLY'))
        cur_wake = None
    for idx, d in enumerate(ents):
        ty = d.get('type')
        if ty == 'user' and not d.get('isCompactSummary') and kind == 'main':
            texts, only_tool = user_texts(d)
            if only_tool or not d.get('message'): continue
            t = ts(d)
            cl, mk = classify_entry(d, texts)
            # compaction artefact
            if cl == 'inject' and texts and texts[0].startswith('<system-reminder>\n<tools-used'): continue
            if last_kind == 'assistant' or cur_wake is None:
                close_wake()
                cur_wake = dict(ts=t or START, cl=[cl], mk=mk, w=0.0, tok=Z(), last_text=None)
            else:
                cur_wake['cl'].append(cl)
                if mk and not cur_wake['mk']: cur_wake['mk'] = mk
            last_kind = 'usertext'
        elif idx in ent_assist:
            mid = ent_assist[idx]; r = amap[mid]
            if r['syn'] or r['ts'] is None or not (START <= r['ts'] <= END):
                last_kind = 'assistant'; continue
            u = r['u']
            if u['i']+u['cc']+u['cr']+u['o'] == 0:
                continue
            if mid in seen: last_kind = 'assistant'; continue
            seen.add(mid)
            add(sess['t'], u); add(by_bot_model[bot][r['model']], u); add(by_bot_kind[bot][kind], u)
            sess['models'][r['model']] += 1
            sess['first'] = sess['first'] or r['ts']; sess['last'] = r['ts']
            ctx = u['i'] + u['cc'] + u['cr']
            all_ctx[bot].append(ctx); kind_ctx[(bot, kind)].append(ctx)
            daily[bot][r['ts'].strftime('%Y-%m-%d')] += wt(u)
            if kind == 'main':
                if not first_done:
                    first_done = True
                    # only a true first turn if no earlier in-file assistant before window
                    if order and amap[order[0]]['ts'] and amap[order[0]]['ts'] >= START and not d.get('isSidechain'):
                        first_ctx[bot].append(ctx)
                if cur_wake is not None:
                    cur_wake['w'] += wt(u)
                    if not cur_wake.get('f'): cur_wake['f'] = (ctx, u['cc'], wt(u))
                    for k in ('i','cc','cr','o'): cur_wake['tok'][k] += u[k]
                    cur_wake['tok']['calls'] += 1
                    cur_wake['last_text'] = r['text']
                else:
                    # assistant output before any user text (resumed session) -> unclassified
                    cur_wake = dict(ts=r['ts'], cl='other', mk=None, w=wt(u), tok=dict(i=u['i'],cc=u['cc'],cr=u['cr'],o=u['o'],calls=1), last_text=r['text'])
            last_kind = 'assistant'
    close_wake()
    if sess['t']['calls']:
        sess['w'] = wt(sess['t']); sess['first'] = sess['first'].isoformat(); sess['last'] = sess['last'].isoformat()
        sess['models'] = dict(sess['models'])
        sessions.append(sess)


# ---- codex ----
codex = dict(files=0, by_model=collections.defaultdict(Z), sessions=[])
for f in glob.glob(HOME + '/.codex/sessions/**/*.jsonl', recursive=True):
    if datetime.fromtimestamp(os.path.getmtime(f), timezone.utc) < START: continue
    model = '?'; t = Z(); n = 0
    prev = None
    for l in open(f):
        try: d = json.loads(l)
        except Exception: continue
        p = d.get('payload') or {}
        if d.get('type') == 'turn_context' and p.get('model'): model = p['model']
        if d.get('type') == 'event_msg' and p.get('type') == 'token_count':
            tt = ts(d)
            info = p.get('info') or {}
            lu = info.get('last_token_usage')
            tot = info.get('total_token_usage')
            if not lu or not tt or not (START <= tt <= END): continue
            if tot and prev == tot: continue
            prev = tot
            cached = lu.get('cached_input_tokens', 0) or 0
            u = dict(i=max((lu.get('input_tokens', 0) or 0) - cached, 0), cc=0, cr=cached, o=(lu.get('output_tokens', 0) or 0))
            add(t, u); add(codex['by_model'][model], u)
    if t['calls']:
        codex['files'] += 1; codex['sessions'].append(dict(session=os.path.basename(f)[-14:-6], model=model, t=t, w=wt(t)))
codex['by_model'] = {k: dict(v, w=wt(v)) for k, v in codex['by_model'].items()}

def med(x): return statistics.median(x) if x else None
bots = {}
for b in set(list(by_bot_model) + list(wakes_by)):
    models = {m: dict(t, w=wt(t)) for m, t in by_bot_model[b].items()}
    tot = Z()
    for t in by_bot_model[b].values():
        for k in ('i','cc','cr','o','calls'): tot[k] += t[k]
    kinds = {k: dict(t, w=wt(t)) for k, t in by_bot_kind[b].items()}
    wk = {c: dict(n=r['n'], w=round(r['w']), tok=r['tok'], noreply=r['noreply'], noreply_w=round(r['noreply_w'])) for c, r in wakes_by[b].items()}
    bots[b] = dict(total=dict(tot, w=wt(tot)), models=models, kinds=kinds, wakes=wk,
                   first_turn_ctx_median=med(first_ctx[b]), first_turn_ctx_n=len(first_ctx[b]),
                   ctx_median=med(all_ctx[b]), ctx_median_main=med(kind_ctx[(b,'main')]), ctx_median_sub=med(kind_ctx[(b,'sub')]), ctx_p90=(sorted(all_ctx[b])[int(len(all_ctx[b])*0.9)] if all_ctx[b] else None),
                   first_call=dict(n=firstcalls[b]['n'], cold=firstcalls[b]['cold'], cache_write_tokens=firstcalls[b]['cc'], ctx_median=med(firstcalls[b]['ctx']), weighted=round(firstcalls[b]['w'])),
                   daily={k: round(v) for k, v in sorted(daily[b].items())})
out = dict(machine=a.machine, window=dict(start=START.isoformat(), end=END.isoformat()), weights=W,
           files_scanned=len(files), unique_api_calls=len(seen), bots=bots,
           sessions=sorted(sessions, key=lambda s: -s['w'])[:60], sessions_total=len(sessions),
           today_mail=today_mail, codex=codex)
json.dump(out, sys.stdout)
