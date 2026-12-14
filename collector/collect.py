#!/usr/bin/env python3
"""Kingdom of Claude collector.

Scans ~/.claude/projects/*/ transcripts and writes data/activity.json.

METADATA ONLY. From each JSON line it reads just: type, timestamp,
isSidechain, message.id and message.usage token counts (and, on a user line,
whether its content parts are tool results: their "type" only). It never copies
message text, prompts, tool output, titles or any other content.

Reads incrementally: per-file byte offsets live in data/collector-state.json,
so a run after the first only reads lines appended since the last run.

Usage:
  python3 collect.py            # one pass
  python3 collect.py --loop 15  # a pass every 15 seconds
"""
import hashlib
import json
import os
import re
import sys
import tempfile
import threading
import time
import zlib
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(globals().get("__file__", "."))))  # no __file__ when piped over SSH
PROJECTS = os.path.expanduser("~/.claude/projects")
OUT = os.path.join(ROOT, "data", "activity.json")
STATE = os.path.join(ROOT, "data", "collector-state.json")
CONFIG = os.path.join(ROOT, "config", "projects.json")
PLACES = os.path.join(ROOT, "data", "places.json")   # sessions the owner has put in a town of their choosing (Settings > Sessions and towns)
WILDS = "__outskirts__"   # (that choice for a session: the wilds, no town)
LIVE_WINDOW = 5 * 60  # seconds
STATE_VERSION = 4   # 4: prompts no longer count tool results
GROWTH = os.path.join(ROOT, "data", "growth.json")
GROWTH_FIELDS = ("tokens", "sessions", "turns", "subagent_runs", "prompts", "output_tokens", "subagent_tokens")
GROWTH_GAP = 5 * 60  # samples at least 5 minutes apart; the newest is brought up to date in between
GROWTH_KEEP = 100    # samples kept per project
STATE_EVERY = 60     # the byte offsets are saved at most this often (a restart re-reads at most that much)
ACTIVITY_BEAT = 60   # with nothing new, activity.json is still written this often (the page shows how fresh it is)
REMOTE_EVERY = 60    # other Macs are asked this often, each on a thread of its own
REMOTE_TIMEOUT = 120  # and given this long to answer
REMOTE_MAX = 32 << 20  # an answer longer than this is not read


def _digest(text):
    return hashlib.md5(text.encode()).hexdigest()


def write_atomic(path, text):
    """Write a whole file through a temporary one beside it, then put it in place. The temporary file has a fresh
    name of its own and is made new (never an existing file or link opened), readable by this user only, so two
    writers never share one and nothing already lying there is written through."""
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path) or ".", prefix="." + os.path.basename(path) + ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


_written = {}   # path -> digest of what this process last wrote there (or found there)


def write_if_changed(path, text):
    """Write text to path (whole, through a temporary file) unless the file already holds it. True if written."""
    d = _digest(text)
    if path not in _written:
        try:
            with open(path, encoding="utf-8") as f:
                _written[path] = _digest(f.read())
        except (OSError, ValueError):
            _written[path] = None
    if _written[path] == d:
        return False
    write_atomic(path, text)
    _written[path] = d
    return True


def record_growth(villages, now):
    """How each project's totals have grown, in samples of [time, *GROWTH_FIELDS] (numbers only). The page builds a
    town at a steady pace from these, so the same town stands on every device however fast the tokens came."""
    g = load_json(GROWTH, {})
    if not isinstance(g, dict):
        g = {}
    g.setdefault("since", now)
    if not isinstance(g.get("v"), dict):
        g["v"] = {}
    log = g["v"]
    for p in villages:
        row = [round(now)] + [int(p.get(f, 0) or 0) for f in GROWTH_FIELDS]
        s = log.get(p["key"])
        if not isinstance(s, list) or not all(isinstance(r, list) and len(r) == len(row) for r in s):
            s = log[p["key"]] = []
        if s and s[-1][1:] == row[1:]:
            continue
        if len(s) >= 2 and 0 <= now - s[-1][0] < GROWTH_GAP:   # the newest sample is kept up to date for GROWTH_GAP from its own time
            s[-1] = [s[-1][0]] + row[1:]   # keeping the time of its first change: one building at a time, the schedule comes out the same
        else:   # (the first sample is where the record starts, and is never changed)
            s.append(row)
        del s[:-GROWTH_KEEP]
    write_if_changed(GROWTH, json.dumps(g, separators=(",", ":")))
    return g


HOME_PREFIX = re.sub(r"[^A-Za-z0-9]", "-", os.path.expanduser("~").rstrip("/\\"))  # -Users-name on a Mac, C--Users-name on Windows
STRIP_PREFIXES = ["Documents-Claude-Projects-", "Documents-", "Downloads-", "Desktop-", "Projects-"]


CASE_FOLD = os.name == "nt"   # on Windows a folder is the same folder however its name is cased
_spelling = {}                # a key in lower case -> the spelling of it first seen (kept, so the key never changes)


def canon_key(key):
    """A project's key, in the one spelling used for it (on Windows, the first seen of those that differ only in case)."""
    return _spelling.setdefault(key.lower(), key) if CASE_FOLD and key else key


def _known_key(key, known):
    """The known project this key names (on Windows, whatever its case), or None."""
    if key in known:
        return key
    if CASE_FOLD and _spelling.get(key.lower()) in known:
        return _spelling[key.lower()]
    return None


def _same(a, b):
    return a == b or (CASE_FOLD and a.lower() == b.lower())


def classify(folder):
    """Return (kind, key) for a ~/.claude/projects folder name.

    kind is 'project' or 'outskirts'. Worktree folders fold into their parent.
    """
    f = folder.lower() if CASE_FOLD else folder   # (on Windows the marks below are found however they are cased)
    has = (lambda m: m.lower() in f) if CASE_FOLD else (lambda m: m in f)
    if f.startswith("ssh-"):
        return "outskirts", "ssh"
    if has("-private-tmp") or f.startswith("-private-") or f.startswith("-tmp-") \
            or has("Application-Support-Claude") or has("-var-folders-") \
            or has("-AppData-Local-Temp") or has("-AppData-Roaming-Claude"):
        return "outskirts", "scratch"
    key = folder
    for marker in ("--claude-worktrees-", "-.claude-worktrees-"):
        if marker in f:
            key, f = key[:f.index(marker)], f[:f.index(marker)]
    return "project", key


def short_name(key):
    if _same(key, HOME_PREFIX):
        return "Home"
    s = key
    if _same(s[:len(HOME_PREFIX) + 1], HOME_PREFIX + "-"):
        s = s[len(HOME_PREFIX) + 1:]
    elif s.startswith("-"):
        s = s[1:]
    elif re.match(r"[A-Za-z]--", s):   # (Windows: a folder on another drive, D--work-site)
        s = s[3:]
    for p in STRIP_PREFIXES:
        if s.startswith(p) and len(s) > len(p):
            s = s[len(p):]
    s = re.sub(r"[-_]+", " ", s).strip()
    return s[:28] or key[-20:]


TS_MIN, TS_MAX = 946684800.0, 4102444800.0   # 2000 to 2100: anything else is no time of ours


def parse_ts(s):
    """A line's time in seconds: from an ISO string, or a number of seconds or milliseconds. None for anything else."""
    try:
        if isinstance(s, str) and s:
            ts = datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
        elif isinstance(s, (int, float)) and not isinstance(s, bool):
            ts = float(s)
            if ts > 1e11:   # milliseconds
                ts /= 1000.0
        else:
            return None
    except (ValueError, OverflowError, OSError):
        return None
    return ts if TS_MIN <= ts <= TS_MAX else None


def _int(x):
    """A count read from a log line: a whole number, 0 or more; 0 for anything that isn't one."""
    if isinstance(x, bool):
        return 0
    if isinstance(x, str) and re.fullmatch(r"[0-9]{1,15}", x):   # (str.isdigit says yes to "²", which int() refuses)
        return int(x)
    if isinstance(x, (int, float)) and 0 <= x < 1e15:   # (never true of a NaN)
        return int(x)
    return 0


def _dict(x):
    return x if isinstance(x, dict) else {}


def _add_day(st, ts, tok):
    if ts:
        day = datetime.fromtimestamp(ts).strftime("%Y-%m-%d")
        days = st.setdefault("days", {})
        days[day] = days.get(day, 0) + tok


def _tool_result(d):
    """Is this user line a tool's answer and not something the person sent? (Looks at the parts' types only.)"""
    if "toolUseResult" in d:
        return True
    c = _dict(d.get("message")).get("content")
    return isinstance(c, list) and any(isinstance(i, dict) and i.get("type") == "tool_result" for i in c)


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


LINE_MAX = 32 << 20   # a single line longer than this is passed over, never held in memory
TAIL = 64             # bytes looked at in each of a few places of what has been read, to tell a file that has been rewritten


def _read_sum(f, off):
    """A checksum of what has been read of a log (its first off bytes), from a few places in it: the start, the end
    and three between. Written again differently, a log nearly always differs in one of them (what comes after a
    change moves); one changed in place, same length, between those places, and then added to, is not noticed."""
    c = 0
    for at in sorted({0, off // 4, off // 2, off * 3 // 4, max(0, off - TAIL)}):
        f.seek(at)
        c = zlib.crc32(f.read(max(0, min(TAIL, off - at))), c)
    return c


def open_new(path, st):
    """A log that may have gained lines since st['off']: the file, open, or None when it is as it was last read.
    A file that is not the one read before (shorter, another file under the same name, or other bytes where the last
    ones read were) is started over: st is emptied."""
    s = os.stat(path)
    off = st.get("off", 0)
    replaced = s.st_size < off or ("ino" in st and st["ino"] != s.st_ino)
    if not replaced and s.st_size == off:
        if st.get("mt") == s.st_mtime_ns:
            return None
        replaced = "mt" in st   # changed, and no longer: not lines added (a log only grows), so written over
    f = open(path, "rb")
    try:
        if not replaced and off and "fp" in st:
            replaced = _read_sum(f, off) != st["fp"]
        if replaced:
            st.clear()
        st["mt"], st["ino"] = s.st_mtime_ns, s.st_ino
    except BaseException:
        f.close()
        raise
    return f


def new_lines(f, st):
    """The complete lines of an open log from st['off'] on, one at a time (the file is never held whole); st['off']
    moves past each as it is given. A last line still being written is left for the next pass."""
    with f:
        off = st.get("off", 0)
        f.seek(off)
        while True:
            line = f.readline(LINE_MAX)
            n = len(line)
            long = n == LINE_MAX and not line.endswith(b"\n")
            while long:   # too long a line: read past it, keeping none of it
                more = f.readline(LINE_MAX)
                n += len(more)
                line = more[-1:]
                if not more or more.endswith(b"\n"):
                    break
            if not line.endswith(b"\n"):
                break   # the end, or a line not finished yet
            off += n
            st["off"] = off
            if not long and line.strip():
                yield line
        st["fp"] = _read_sum(f, off)


def scan_file(path, st):
    """Advance one transcript from st['off']; update st in place (metadata only)."""
    f = open_new(path, st)
    if f is None:
        return
    last_mid = st.get("mid")
    recent = list(st.get("mids") or [])
    for raw in new_lines(f, st):
        try:   # a line that isn't what we expect is passed over: it must never stop the collector
            d = json.loads(raw)
            if not isinstance(d, dict):
                continue
            ts = parse_ts(d.get("timestamp"))
            if ts:
                st["first"] = min(st.get("first", ts), ts)
                st["last"] = max(st.get("last", 0), ts)
            cwd = d.get("cwd")
            if isinstance(cwd, str) and cwd:
                cw = st.setdefault("cw", {})
                cw[cwd] = cw.get(cwd, 0) + 1
            t = d.get("type")
            if t == "assistant":
                msg = _dict(d.get("message"))
                mid = msg.get("id") or d.get("requestId")
                if not isinstance(mid, str):
                    mid = None
                if mid and (mid == last_mid or mid in recent):
                    continue  # same API message split over several lines (now and then with another line between)
                u = _dict(msg.get("usage"))
                out = _int(u.get("output_tokens"))
                tok = _int(u.get("input_tokens")) + out + _int(u.get("cache_creation_input_tokens"))
                last_mid = mid
                if mid:
                    recent.append(mid)
                    if len(recent) > 64:
                        del recent[0]
                st["tok"] = st.get("tok", 0) + tok
                st["out"] = st.get("out", 0) + out
                st["turns"] = st.get("turns", 0) + 1
                _add_day(st, ts, tok)
            elif t == "user" and not d.get("isSidechain") and not _tool_result(d):
                st["prompts"] = st.get("prompts", 0) + 1  # a count only
        except Exception:
            continue
    st["mid"] = last_mid
    st["mids"] = recent[-64:]


def enc(path):
    """Claude Code's folder encoding of a path: every non-alphanumeric becomes '-'."""
    return re.sub(r"[^A-Za-z0-9]", "-", path)


_repo_seen = {}   # folder -> (when it was looked at, whether it is the top of a git repository)


def _is_repo(path):
    """Whether this folder is the top of a git repository (asked again at most every 10 minutes)."""
    now = time.time()
    hit = _repo_seen.get(path)
    if hit and now - hit[0] < 600:
        return hit[1]
    try:
        yes = os.path.isdir(os.path.join(path, ".git"))
    except OSError:
        yes = False
    _repo_seen[path] = (now, yes)
    return yes


def session_key(st, known, default):
    """Project a session belongs to: its main working folder, if that (or a parent of it)
    is a known project folder on this machine. Otherwise the folder it was filed under.
    Sessions launched from the home folder that then worked in a project (or in any git
    repository) move there."""
    cw = st.get("cw")
    if not cw:
        return default
    cwd = max(cw.items(), key=lambda kv: kv[1])[0].rstrip("/\\")
    cwd = re.split(r"[/\\]\.claude[/\\]worktrees[/\\]", cwd)[0]
    home = os.path.expanduser("~")
    p = cwd
    while p and not _same(p, home):
        k = _known_key(enc(p), known)
        if k:
            return k
        if _is_repo(p):   # a project no session was started in (all its work begun from the home folder): its own village all the same
            return canon_key(enc(p))
        up = os.path.dirname(p)
        if up == p:   # (the top: / on a Mac, C:\ on Windows)
            break
        p = up
    return default


def load_places():
    """{session id: town key} the owner chose, from data/places.json (an empty choice where it can't be read)."""
    d = load_json(PLACES, {})
    s = d.get("sessions") if isinstance(d, dict) else None
    return {k: v for k, v in s.items() if isinstance(k, str) and isinstance(v, str) and v} if isinstance(s, dict) else {}


def session_tag(sid):
    """A session's id as the page is given it: a short hash, so no folder name leaves by it."""
    return hashlib.sha256(("session:" + sid).encode()).hexdigest()[:16]


def new_project(key):
    return {"key": key, "folders": 0, "sessions": 0, "tokens": 0, "output_tokens": 0,
            "turns": 0, "prompts": 0, "subagent_runs": 0, "subagent_tokens": 0,
            "first_active": 0, "last_active": 0, "live": 0, "live_subagents": 0,
            "worktrees": 0, "days": {}}


def scan(state):
    """Scan this machine's transcripts. Returns (projects, outskirts), metadata only."""
    if state.get("v") != STATE_VERSION or not isinstance(state.get("files"), dict):   # another version's, or not a state at all
        state.clear()
        state.update({"v": STATE_VERSION, "files": {}})
    files = state["files"]
    if CASE_FOLD:   # the spelling each key was first seen in is kept with the state, so it is the same after a restart
        kept = state.get("spell") if isinstance(state.get("spell"), dict) else {}
        for low, key in kept.items():
            if isinstance(low, str) and isinstance(key, str) and key.lower() == low:
                _spelling.setdefault(low, key)
        state["spell"] = _spelling
    now = time.time()
    seen = set()

    projects = {}
    outskirts = {"sessions": 0, "tokens": 0, "live": 0, "subagents_live": 0, "last_active": 0, "folders": 0}
    loose = {}  # each session that belongs to no project (with its subagents): numbers only, under a short hash

    try:
        folders = sorted(os.listdir(PROJECTS))
    except OSError:
        folders = []
    known = {canon_key(classify(f)[1]) for f in folders if classify(f)[0] == "project"}
    places = load_places()
    each = {}   # session id -> what Settings shows of it (numbers and times only) and the town it is in
    for folder in folders:
        fdir = os.path.join(PROJECTS, folder)
        if not os.path.isdir(fdir):
            continue
        kind, key = classify(folder)
        if kind == "project":
            key = canon_key(key)
            p0 = projects.setdefault(key, new_project(key))
            p0["folders"] += 1
            if key != folder:
                p0["worktrees"] += 1
        else:
            outskirts["folders"] += 1
            p0 = None
        # top-level sessions and their subagents
        for dirpath, dirnames, filenames in os.walk(fdir):
            dirnames[:] = [d for d in dirnames if d != "memory"]
            for fn in filenames:
                if not fn.endswith(".jsonl"):
                    continue
                path = os.path.join(dirpath, fn)
                rel = os.path.relpath(path, PROJECTS)
                seen.add(rel)
                st = files.setdefault(rel, {})
                try:
                    scan_file(path, st)
                    mtime = os.path.getmtime(path)
                except Exception:   # unreadable, or not a transcript at all: leave this one file out
                    continue
                if now - mtime > 3600:   # (a transcript long since finished: no need to keep the ids that guard against a message's lines read twice)
                    st.pop("mids", None)
                sub = os.sep + "subagents" + os.sep in path
                last = max(st.get("last", 0), 0)
                live = (now - mtime) < LIVE_WINDOW and st.get("turns", 0) > 0
                parts = rel.split(os.sep)
                sid = parts[0] + "/" + (parts[1][:-6] if len(parts) == 2 else parts[1])   # (a subagent's: its session's)
                p, auto = p0, WILDS
                if p is not None:
                    k2 = session_key(st, known, key)
                    auto = k2
                    if k2 != key:
                        p = projects.setdefault(k2, new_project(k2))
                pick = places.get(sid)
                if pick == WILDS:
                    p = None
                elif pick:
                    pick = canon_key(pick)
                    p = projects.setdefault(pick, new_project(pick))
                e = each.setdefault(sid, {"first": 0, "last": 0, "tok": 0, "turns": 0, "live": 0, "auto": auto, "town": pick or auto, "top": False})
                e["tok"] += st.get("tok", 0)
                e["turns"] += st.get("turns", 0)
                e["last"] = max(e["last"], last)
                e["live"] = max(e["live"], int(live))
                if st.get("first"):
                    e["first"] = min(e["first"] or st["first"], st["first"])
                if not sub:
                    e["top"] = True
                    e["auto"], e["town"] = auto, pick or auto
                if p is None:
                    if not sub:
                        outskirts["sessions"] += 1
                        outskirts["live"] += int(live)
                    else:
                        outskirts["subagents_live"] += int(live)
                    outskirts["tokens"] += st.get("tok", 0)
                    outskirts["last_active"] = max(outskirts["last_active"], last)
                    e = loose.setdefault(sid, {"first": 0, "last": 0, "tok": 0, "live": 0, "turns": 0})
                    e["tok"] += st.get("tok", 0)
                    e["turns"] += st.get("turns", 0)
                    e["last"] = max(e["last"], last)
                    e["live"] = max(e["live"], int(live))
                    if st.get("first"):
                        e["first"] = min(e["first"] or st["first"], st["first"])
                    continue
                p["tokens"] += st.get("tok", 0)
                p["output_tokens"] += st.get("out", 0)
                p["turns"] += st.get("turns", 0)
                if sub:
                    p["subagent_runs"] += 1
                    p["subagent_tokens"] += st.get("tok", 0)
                    p["live_subagents"] += int(live)
                else:
                    if st.get("turns", 0) == 0 and st.get("prompts", 0) == 0:
                        continue  # empty or metadata-only session file
                    p["sessions"] += 1
                    p["prompts"] += st.get("prompts", 0)
                    p["live"] += int(live)
                if st.get("first"):
                    p["first_active"] = min(p["first_active"] or st["first"], st["first"])
                p["last_active"] = max(p["last_active"], last)
                for day, tok in st.get("days", {}).items():
                    p["days"][day] = p["days"].get(day, 0) + tok

    for rel in list(files):
        if rel not in seen:
            del files[rel]
    for key, p in projects.items():
        p["name"] = short_name(key)
    # [id, first, last, tokens, live]: the page sets each down in the wilds as a camp, a hut, a house or a farmstead
    rows = [[zlib.crc32(sid.encode()) % 1000000007, round(e["first"] or e["last"]), round(e["last"]), e["tok"], e["live"]]
            for sid, e in loose.items() if e["turns"] > 0]
    outskirts["loose"] = sorted(rows, key=lambda r: (r[1], r[0]))[-300:]
    _last["sessions"] = {session_tag(sid): {**e, "sid": sid} for sid, e in each.items() if e["top"] and e["turns"] > 0}
    return projects, outskirts


# ---- other AI services: Codex, Gemini and local models, read the same way (metadata only: timestamps, the working
# folder a session ran in, and token counts; never a prompt, a reply or a tool's output)
CODEX = os.path.expanduser("~/.codex/sessions")
GEMINI = os.path.expanduser("~/.gemini/tmp")
LOCAL = os.path.expanduser("~/.kingdom-of-claude/local")   # any local model: one JSONL per session, see README
SRC_FIELDS = ("tokens", "output_tokens", "sessions", "turns", "prompts", "subagent_runs", "subagent_tokens", "live")


def key_for_cwd(cwd, known):
    """The project a working folder belongs to: the nearest Claude project folder above it, or its own folder name."""
    cwd = (cwd or "").rstrip("/\\")
    home = os.path.expanduser("~")
    p = cwd
    while p:
        k = _known_key(enc(p), known)
        if k:
            return k
        up = os.path.dirname(p)
        if _same(p, home) or up == p:   # (stop at home, or at the top: / on a Mac, C:\ on Windows)
            break
        p = up
    return canon_key(enc(cwd)) if cwd else None


def _codex_file(path, st):
    """Advance one Codex rollout file (metadata only)."""
    f = open_new(path, st)
    if f is None:
        return
    for raw in new_lines(f, st):
        try:   # (a line that isn't what we expect is passed over)
            d = json.loads(raw)
            if not isinstance(d, dict):
                continue
            ts = parse_ts(d.get("timestamp"))
            if ts:
                st["first"] = min(st.get("first", ts), ts)
                st["last"] = max(st.get("last", 0), ts)
            t, pl = d.get("type"), _dict(d.get("payload"))
            if t in ("session_meta", "turn_context") and isinstance(pl.get("cwd"), str):
                cw = st.setdefault("cw", {})
                cw[pl["cwd"]] = cw.get(pl["cwd"], 0) + 1
            elif t == "event_msg" and pl.get("type") == "task_started":
                st["prompts"] = st.get("prompts", 0) + 1
            elif t == "event_msg" and pl.get("type") == "token_count":
                u = _dict(_dict(pl.get("info")).get("last_token_usage"))
                if not u:
                    continue
                inp, cached, out = _int(u.get("input_tokens")), _int(u.get("cached_input_tokens")), _int(u.get("output_tokens"))
                tok = max(0, inp - cached) + out + _int(u.get("cache_write_input_tokens"))
                st["tok"] = st.get("tok", 0) + tok
                st["out"] = st.get("out", 0) + out
                st["turns"] = st.get("turns", 0) + 1
                _add_day(st, ts, tok)
        except Exception:
            continue


def _gemini_file(path, st):
    """Re-read one Gemini CLI chat record when it changes (it is rewritten whole): token counts and times only."""
    mt = os.path.getmtime(path)
    if st.get("mt") == mt:
        return
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        return
    st.clear()
    st["mt"] = mt
    msgs = _dict(d).get("messages")
    for m in msgs if isinstance(msgs, list) else []:
        try:   # (a message that isn't what we expect is passed over)
            if not isinstance(m, dict):
                continue
            ts = parse_ts(m.get("timestamp"))
            if ts:
                st["first"] = min(st.get("first", ts), ts)
                st["last"] = max(st.get("last", 0), ts)
            if m.get("type") == "user":
                st["prompts"] = st.get("prompts", 0) + 1
            tk = m.get("tokens")
            if isinstance(tk, dict):
                out = _int(tk.get("output")) + _int(tk.get("thoughts"))
                tok = max(0, _int(tk.get("input")) - _int(tk.get("cached"))) + out
                st["tok"] = st.get("tok", 0) + tok
                st["out"] = st.get("out", 0) + out
                st["turns"] = st.get("turns", 0) + 1
                _add_day(st, ts, tok)
        except Exception:
            continue


def _local_file(path, st):
    """Advance one local-model session log: JSONL lines of {timestamp, cwd, input_tokens, output_tokens}
    (or Ollama's prompt_eval_count / eval_count)."""
    f = open_new(path, st)
    if f is None:
        return
    for raw in new_lines(f, st):
        try:   # (a line that isn't what we expect is passed over)
            d = json.loads(raw)
            if not isinstance(d, dict):
                continue
            ts = parse_ts(d.get("timestamp"))   # an ISO time, or a number of seconds or of milliseconds
            if ts:
                st["first"] = min(st.get("first", ts), ts)
                st["last"] = max(st.get("last", 0), ts)
            if isinstance(d.get("cwd"), str):
                cw = st.setdefault("cw", {})
                cw[d["cwd"]] = cw.get(d["cwd"], 0) + 1
            inp = _int(d.get("input_tokens")) or _int(d.get("prompt_eval_count"))
            out = _int(d.get("output_tokens")) or _int(d.get("eval_count"))
            if inp or out:
                st["tok"] = st.get("tok", 0) + inp + out
                st["out"] = st.get("out", 0) + out
                st["turns"] = st.get("turns", 0) + 1
                st["prompts"] = st.get("prompts", 0) + 1
                _add_day(st, ts, inp + out)
        except Exception:
            continue


def _path_file(path):
    """The folder a small text file names (UTF-8, or UTF-16 with its mark, as some Windows programs save it); "" if
    there is no such file or it can't be read as text."""
    try:
        with open(path, "rb") as f:
            raw = f.read(8192)
        code = "utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig"
        return raw.decode(code).replace("\x00", "").strip()
    except (OSError, ValueError):
        return ""


def scan_other(state, known):
    """Each other service's sessions, gathered by project: {src: {key: counts}}, and which services are on this machine."""
    out, found = {}, {}
    now = time.time()
    plans = (("codex", CODEX, ".jsonl", _codex_file), ("gemini", GEMINI, ".json", _gemini_file), ("local", LOCAL, ".jsonl", _local_file))
    for src, root, ext, reader in plans:
        found[src] = os.path.isdir(root)
        files = state.setdefault("other", {}).setdefault(src, {})
        seen, projs = set(), {}
        if not found[src]:
            files.clear()
            continue
        for dirpath, dirnames, filenames in os.walk(root):
            if src == "gemini" and os.sep + "chats" not in dirpath + os.sep:
                continue
            for fn in filenames:
                if not fn.endswith(ext):
                    continue
                path = os.path.join(dirpath, fn)
                rel = os.path.relpath(path, root)
                seen.add(rel)
                st = files.setdefault(rel, {})
                try:
                    reader(path, st)
                    mtime = os.path.getmtime(path)
                except Exception:   # unreadable, or not a session log at all: leave this one file out
                    continue
                if not st.get("turns"):
                    continue
                try:
                    if src == "gemini":   # the project a Gemini chat belongs to: the folder recorded beside its chats, if any
                        cwd = _path_file(os.path.join(os.path.dirname(dirpath), ".project_root"))
                        key = key_for_cwd(cwd, known) if cwd else "gemini-" + os.path.basename(os.path.dirname(dirpath))[:12]
                    else:
                        cw = st.get("cw")
                        key = key_for_cwd(max(cw.items(), key=lambda kv: kv[1])[0], known) if isinstance(cw, dict) and cw else None
                except Exception:   # (a folder name we can make nothing of: this one session is left out)
                    continue
                if not key or classify(key)[0] != "project":   # scratch and temporary folders are no village
                    continue
                p = projs.setdefault(key, {f: 0 for f in SRC_FIELDS} | {"first_active": 0, "last_active": 0, "days": {}})
                p["tokens"] += st.get("tok", 0)
                p["output_tokens"] += st.get("out", 0)
                p["turns"] += st.get("turns", 0)
                p["prompts"] += st.get("prompts", 0)
                p["sessions"] += 1
                p["live"] += int((now - mtime) < LIVE_WINDOW)
                if st.get("first"):
                    p["first_active"] = min(p["first_active"] or st["first"], st["first"])
                p["last_active"] = max(p["last_active"], st.get("last", 0))
                for day, tok in st.get("days", {}).items():
                    p["days"][day] = p["days"].get(day, 0) + tok
        for rel in list(files):
            if rel not in seen:
                del files[rel]
        out[src] = projs
    return out, found


SUM_FIELDS = ("folders", "sessions", "tokens", "output_tokens", "turns", "prompts", "subagent_runs",
              "subagent_tokens", "live", "live_subagents", "worktrees")


def merge_into(dst, src):
    for f in SUM_FIELDS:
        dst[f] = dst.get(f, 0) + src.get(f, 0)
    if src.get("first_active"):
        dst["first_active"] = min(dst.get("first_active") or src["first_active"], src["first_active"])
    dst["last_active"] = max(dst.get("last_active", 0), src.get("last_active", 0))
    for day, tok in src.get("days", {}).items():
        dst["days"][day] = dst["days"].get(day, 0) + tok


def _remote_cache(name):
    return os.path.join(ROOT, "data", "remote-%s.json" % re.sub(r"[^A-Za-z0-9]", "_", name))


def remotes_of(cfg):
    """The other Macs named in the config: [{name, host}], leaving out any entry that isn't one."""
    out = []
    for r in cfg.get("remotes") or [] if isinstance(cfg, dict) else []:
        if isinstance(r, dict) and isinstance(r.get("name"), str) and r["name"] and isinstance(r.get("host"), str) \
                and r["host"] and not r["host"].startswith("-"):
            out.append(r)
    return out


def _ssh_keep():
    """SSH options that keep one connection to each Mac open between passes, so a pass does not log in again."""
    if os.name == "nt":   # (Windows' own ssh cannot share a connection)
        return []
    d = os.path.expanduser("~/.cache/kingdom-of-claude/ssh")
    if len(d) + 42 > 100:   # (a socket's path can only be so long; %C is 40 characters)
        return []
    try:
        os.makedirs(d, mode=0o700, exist_ok=True)
        st = os.lstat(d)
        if st.st_uid != os.getuid() or (st.st_mode & 0o077) or not os.path.isdir(d) or os.path.islink(d):
            return []
    except OSError:
        return []
    return ["-o", "ControlMaster=auto", "-o", "ControlPath=" + d + "/%C", "-o", "ControlPersist=600"]


# a Mac that has gone to sleep with its connection still open says nothing at all: after 20 seconds of that, ssh gives up
SSH_ALIVE = ["-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=2"]


def _remote_ok(out):
    return isinstance(out, dict) and isinstance(out.get("outskirts"), dict) and isinstance(out.get("projects"), dict) \
        and all(isinstance(p, dict) for p in out["projects"].values())


def _remote_clean(out):
    """Another Mac's answer, rebuilt from the parts this collector knows and nothing else: counts, times, days, and
    each project's folder key and short name (letters, digits and a few marks). Whatever else an answer holds is
    dropped here, before it is kept or shown. None if it is no answer at all."""
    if not _remote_ok(out):
        return None
    projects = {}
    for key, p in out["projects"].items():
        if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,300}", key) or len(projects) >= 5000:
            continue
        q = {f: _int(p.get(f)) for f in SUM_FIELDS}
        q["first_active"], q["last_active"] = parse_ts(p.get("first_active")) or 0, parse_ts(p.get("last_active")) or 0
        days = p.get("days")
        days = {d: _int(t) for d, t in days.items() if isinstance(d, str) and re.fullmatch(r"\d{4}-\d\d-\d\d", d)} if isinstance(days, dict) else {}
        q["days"] = dict(sorted(days.items())[-400:])
        name = re.sub(r"[^A-Za-z0-9 .]", "", p["name"]).strip()[:28] if isinstance(p.get("name"), str) else ""
        if name:
            q["name"] = name
        projects[key] = q
    o = out["outskirts"]
    outskirts = {f: _int(o.get(f)) for f in ("sessions", "tokens", "live", "subagents_live", "folders")}
    outskirts["last_active"] = parse_ts(o.get("last_active")) or 0
    loose = o.get("loose") if isinstance(o.get("loose"), list) else []
    whole = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool) and 0 <= x < 1e15
    outskirts["loose"] = [[int(x) for x in r] for r in loose if isinstance(r, list) and len(r) == 5 and all(whole(x) for x in r)][-300:]
    clean = {"projects": projects, "outskirts": outskirts}
    if isinstance(out.get("fetched_at"), (int, float)) and not isinstance(out["fetched_at"], bool):
        clean["fetched_at"] = out["fetched_at"]
    return clean


_remote_tried = {}   # name -> [when it was last asked, whether it answered]
_remote_thread = None


def fetch_remote(remote):
    """Run this collector on another Mac over SSH (metadata only) and return its projects.
    The remote keeps its own byte offsets in ~/.cache/kingdom-of-claude/. The last good answer is
    cached in data/, so a sleeping or unreachable Mac keeps its villages (with no live villagers)."""
    import subprocess
    import tempfile
    name = remote["name"]
    cache = _remote_cache(name)
    out = None
    try:
        with open(os.path.abspath(__file__), "rb") as f:
            src = f.read()
        # (the answer goes to a file, not a pipe: the connection ssh keeps open afterwards must hold nothing of ours)
        with tempfile.TemporaryFile() as got:
            r = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=6", *SSH_ALIVE, *_ssh_keep(), remote["host"],
                                "python3 - --emit"], input=src, stdout=got, stderr=subprocess.DEVNULL, timeout=REMOTE_TIMEOUT)
            if r.returncode == 0:
                got.seek(0)
                raw = got.read(REMOTE_MAX + 1)
                out = json.loads(raw.decode("utf-8")) if len(raw) <= REMOTE_MAX else None   # (an answer far too long is no answer)
    except (OSError, ValueError, subprocess.SubprocessError):
        out = None
    out = _remote_clean(out)
    _remote_tried[name] = [time.time(), out is not None]
    if out is not None:
        out["fetched_at"] = time.time()
        write_atomic(cache, json.dumps(out, separators=(",", ":")))
    return read_remote(remote)


def read_remote(remote):
    """A Mac's last good answer, from the cache. One not heard from within LIVE_WINDOW has nobody live: not in its
    villages, and not in its camps out in the wilds either."""
    name = remote["name"]
    out = _remote_clean(load_json(_remote_cache(name), None))   # (a cache kept by an older version is cleaned too)
    if out is None:
        return None
    age = time.time() - (out.get("fetched_at") or 0 if isinstance(out.get("fetched_at"), (int, float)) else 0)
    tried = _remote_tried.get(name)
    out["online"] = tried[1] if tried else age < LIVE_WINDOW
    if age > LIVE_WINDOW:
        for p in out["projects"].values():
            p["live"] = p["live_subagents"] = 0
        o = out["outskirts"]
        o["live"] = o["subagents_live"] = 0
        for row in o.get("loose") or [] if isinstance(o.get("loose"), list) else []:
            if isinstance(row, list) and len(row) >= 5:
                row[4] = 0
    return out


def remote_latest(remote):
    """What a pass shows of another Mac: its cached answer while the remotes thread is asking (see start_remotes);
    without that thread (a single pass from the command line), asked here, REMOTE_EVERY apart at most."""
    tried = _remote_tried.get(remote["name"])
    if (_remote_thread is not None and _remote_thread.is_alive()) or (tried and time.time() - tried[0] < REMOTE_EVERY):
        return read_remote(remote)
    return fetch_remote(remote)


_remote_asking = {}   # name -> the thread asking that Mac now


def _ask_remote(remote):
    try:
        fetch_remote(remote)
    except Exception as e:   # (the others are asked all the same)
        print("remote error:", e, file=sys.stderr)


def remote_loop(every=REMOTE_EVERY):
    """Each Mac is asked on a thread of its own, with its own time to answer in (REMOTE_TIMEOUT), so one that is slow
    or asleep holds up none of the others; one still being asked is not asked again until that is over."""
    while True:
        t = time.time()
        try:
            cfg = load_config()
        except ConfigError:
            cfg = {}
        for remote in remotes_of(cfg):
            th = _remote_asking.get(remote["name"])
            if th is not None and th.is_alive():
                continue
            th = _remote_asking[remote["name"]] = threading.Thread(target=_ask_remote, args=(remote,), daemon=True)
            th.start()
        time.sleep(max(1.0, every - (time.time() - t)))


def start_remotes():
    """Ask the other Macs on a thread of their own, every REMOTE_EVERY seconds, so a slow or sleeping Mac never
    holds up this machine's own pass."""
    global _remote_thread
    if _remote_thread is None or not _remote_thread.is_alive():
        _remote_thread = threading.Thread(target=remote_loop, daemon=True)
        _remote_thread.start()


_state = None        # the byte offsets and per-file totals, kept between passes
_state_saved = 0.0   # when they were last saved
_activity = [None, 0.0]   # what activity.json last said (but for its time), and when it was written


def save_state(state, now, force=False):
    global _state_saved
    if force or now - _state_saved >= STATE_EVERY:
        _state_saved = now
        write_if_changed(STATE, json.dumps(state, separators=(",", ":")))


class ConfigError(Exception):
    pass


POLICY = os.path.join(ROOT, "data", "config-last-good.json")   # the last config that read well (never served)
_config = {"good": None, "said": None}


def _config_ok(cfg):
    """A config as it must be, or ValueError saying what is wrong. A part that is there must be of its kind (null is
    not: "hide": null hides nothing by mistake)."""
    if not isinstance(cfg, dict):
        raise ValueError("it is not an object")
    for part, kind in (("rename", dict), ("fold", dict), ("hide", list), ("remotes", list)):
        if part in cfg and not isinstance(cfg[part], kind):
            raise ValueError('"%s" is not %s' % (part, "an object" if kind is dict else "a list"))
    for part in ("rename", "fold"):
        if not all(isinstance(v, str) for v in cfg.get(part, {}).values()):
            raise ValueError('"%s" holds something that is not text' % part)
    if not all(isinstance(h, str) for h in cfg.get("hide", [])):
        raise ValueError('"hide" holds something that is not text')
    return cfg


def load_config():
    """config/projects.json (what to rename, hide and fold, and the other Macs). A hidden project must never come
    back by accident, so: a file that is missing, can't be read or isn't what it should be (half-edited, say) changes
    nothing, and the last config that read well (kept in data/, so across restarts too) goes on being used. To stop
    hiding, save a config that says so ({} hides nothing). Only where there has never been a config is a missing file
    "nothing renamed or hidden"; and with a file that can't be used and no earlier one, nothing is published at all."""
    try:
        with open(CONFIG, encoding="utf-8") as f:
            cfg = _config_ok(json.load(f))
    except (OSError, ValueError) as e:
        if _config["good"] is None:
            try:
                with open(POLICY, encoding="utf-8") as f:
                    _config["good"] = _config_ok(json.load(f))
            except (OSError, ValueError):
                pass
        if _config["good"] is None and isinstance(e, FileNotFoundError):
            return {}   # (never a config here)
        why = "it is gone" if isinstance(e, FileNotFoundError) else str(e)
        if _config["said"] != why:
            _config["said"] = why
            print("config/projects.json can't be used (%s): %s" % (why, "keeping to the last one that could (to hide nothing, save {} there)"
                  if _config["good"] is not None else "nothing is published until it is put right"), file=sys.stderr, flush=True)
        if _config["good"] is None:
            raise ConfigError("config/projects.json can't be used: %s" % why)
        return _config["good"]
    if cfg != _config["good"]:
        try:
            os.makedirs(os.path.dirname(POLICY), exist_ok=True)
            write_atomic(POLICY, json.dumps(cfg, separators=(",", ":")))
        except OSError:
            pass
    _config["good"], _config["said"] = cfg, None
    return cfg


KINGDOMS = os.path.join(ROOT, "data", "kingdoms.json")
ALL_SRC = ("claude", "codex", "gemini", "local")
_services = [None]   # the services last known to be counted


def _is_int(x):
    return isinstance(x, int) and not isinstance(x, bool)


def kingdoms_ok(ks):
    """The kingdoms file as this program and the web server expect it, or None: a list of kingdoms, each with a
    whole-number id (entries that aren't are dropped; a part of the wrong kind is taken out; of a kingdom's services
    only those of a known name and a known way of counting stay). One check for both programs, so the collector never
    publishes a service on the word of an entry the web server would not show."""
    if not isinstance(ks, dict) or not isinstance(ks.get("kingdoms"), list):
        return None
    good = [k for k in ks["kingdoms"] if isinstance(k, dict) and _is_int(k.get("id"))]
    if not good:
        return None
    if len(good) != len(ks["kingdoms"]):
        ks["kingdoms"] = good
    for k in good:
        if not isinstance(k.get("name"), str):
            k["name"] = f"Kingdom {k['id']}"
        for part in ("services", "baseline_src", "replay_src"):
            if part in k and not isinstance(k[part], dict):
                del k[part]
        if "services" in k:
            k["services"] = {s: c for s, c in k["services"].items() if s in ALL_SRC and isinstance(c, dict) and c.get("mode") in ("prior", "new")}
        if k.get("baseline") is not None and not isinstance(k["baseline"], dict):
            k["baseline"] = None
    if "pennants" in ks and not isinstance(ks["pennants"], dict):
        del ks["pennants"]
    return ks


def published_services():
    """The AI services whose work is published: those that some kingdom counts (web/serve.py keeps the kingdoms; one
    from before services counts Claude). A service the owner has not chosen is still read, so it can be offered, but
    nothing of it leaves this program. With no kingdoms file (an install from before kingdoms): Claude, as ever. A
    file that can't be read or isn't a kingdoms file: what it last said, or nothing."""
    try:
        with open(KINGDOMS, encoding="utf-8") as f:
            ks = kingdoms_ok(json.load(f))
        if ks is None:
            raise ValueError
        got = set()
        if ks.get("setup") is not False:   # (False: a fresh install whose first kingdom has not been founded yet)
            for k in ks["kingdoms"]:
                got |= set(k["services"]) if "services" in k else {"claude"}
    except FileNotFoundError:
        got = {"claude"}
    except (OSError, ValueError):
        return _services[0] if _services[0] is not None else set()
    _services[0] = got
    return got


def _published(p, allowed):
    """A project as it is published: only what the chosen services gave it (None if they gave it nothing)."""
    srcs = [s for s in p["by_src"] if s in allowed]
    if not srcs:
        return None
    v = {k: x for k, x in p.items() if k not in ("days", "days_src", "by_src")}
    if len(srcs) != len(p["by_src"]):   # the totals again, without the services left out
        kept = [p["by_src"][s] for s in srcs]
        for f in SRC_FIELDS:
            v[f] = sum(c.get(f, 0) for c in kept)
        v["first_active"] = min([c["first_active"] for c in kept if c.get("first_active")], default=0)
        v["last_active"] = max(c.get("last_active", 0) for c in kept)
        if "claude" not in srcs:   # (counted for Claude alone)
            v["folders"] = v["worktrees"] = v["live_subagents"] = 0
    v["by_src"] = {s: p["by_src"][s] for s in srcs}
    days = {}
    for s in srcs:
        for day, tok in p["days_src"].get(s, {}).items():
            days[day] = days.get(day, 0) + tok
    v["recent_tokens"] = [[d, t] for d, t in sorted(days.items())[-30:]]
    return v


_run_lock = threading.RLock()   # one pass at a time (the web server asks for one of its own when a kingdom changes)
_last = {"full": None, "keys": None, "sources": None, "gone_at": 0, "sessions": {}, "names": {}}   # of the last pass, for the web server; never written anywhere


def fresh_snapshot():
    """Every project's totals by service, and the outskirts' (numbers only), hidden and unchosen ones included: what a
    kingdom's starting point is taken from. From a pass made now and finished. Kept in memory only; the web server
    never passes it on."""
    with _run_lock:
        _last["full"] = None
        run_once()
        return _last["full"]


def visible_keys():
    """The keys of the villages last published (None before the first pass)."""
    return _last["keys"]


def gone_at():
    """When a village was last taken off the map (hidden, say): pictures of the map older than that may still show it."""
    return _last["gone_at"]


def placed_sessions():
    """This machine's Claude sessions as Settings lists them: times and sizes only, and the town each is in now, of
    those in a town on the map (or in the wilds) alone, so a hidden project's sessions never leave by this door.
    With the towns that may be chosen. Newest first."""
    names, keys = _last["names"], _last["keys"] or frozenset()
    rows = []
    for tag, e in _last["sessions"].items():
        if not all(k == WILDS and k in keys or k in names for k in (e["auto"], e["town"])):
            continue
        rows.append({"id": tag, "first": round(e["first"] or e["last"]), "last": round(e["last"]), "turns": e["turns"],
                     "tokens": e["tok"], "live": e["live"], "town": e["town"], "auto": e["auto"], "chosen": e["town"] != e["auto"]})
    rows.sort(key=lambda r: -r["last"])
    towns = sorted(([{"key": k, "name": n} for k, n in names.items()]), key=lambda t: t["name"].lower())
    if WILDS in keys:
        towns.append({"key": WILDS, "name": "The wilds (no town)"})
    return {"towns": towns, "sessions": rows}


def place_session(tag, town):
    """Put one session in a town (a key from placed_sessions' towns), or back where it falls by itself (town None).
    False if there is no such session or town. Written to data/places.json; the next pass follows it."""
    with _run_lock:
        e = _last["sessions"].get(tag)
        towns = {t["key"] for t in placed_sessions()["towns"]}
        if e is None or (town is not None and town not in towns):
            return False
        d = load_json(PLACES, {})
        d = d if isinstance(d, dict) else {}
        s = d.get("sessions") if isinstance(d.get("sessions"), dict) else {}
        if town is None or town == e["auto"]:
            s.pop(e["sid"], None)
        else:
            s[e["sid"]] = town
        d["sessions"] = s
        os.makedirs(os.path.dirname(PLACES), exist_ok=True)
        write_atomic(PLACES, json.dumps(d, indent=1))
        return True


def sources():
    """Which services are on this machine and which have work in them (None before the first pass)."""
    return _last["sources"]


def run_once():
    with _run_lock:
        return _run_once()


def _run_once():
    global _state
    cfg = load_config()   # (first: with a config that can't be used, nothing is read or published)
    if _state is None:
        _state = load_json(STATE, {})
        if not isinstance(_state, dict):
            _state = {}
    state = _state
    rename, fold = cfg.get("rename", {}), cfg.get("fold", {})
    hide = set(cfg.get("hide", []))
    if CASE_FOLD:
        hide |= {h.lower() for h in hide}
        rename = {**{k.lower(): v for k, v in rename.items()}, **rename}
    hidden = lambda x: x in hide or (CASE_FOLD and x.lower() in hide)
    renamed = lambda k: rename.get(k) or (rename.get(k.lower()) if CASE_FOLD else None)
    now = time.time()
    projects, outskirts = scan(state)

    # other Macs: same-named projects merge into one village; the rest become their own
    remotes_seen = []
    for remote in remotes_of(cfg):
        got = remote_latest(remote)
        if got is None:
            remotes_seen.append({"name": remote["name"], "online": False})
            continue
        remotes_seen.append({"name": remote["name"], "online": got["online"]})
        by_name = {short_name(k).lower(): k for k in projects if not _same(k, HOME_PREFIX)}
        for rkey, rp in got["projects"].items():
            key = remote["name"] + ":" + rkey
            folded = False
            for prefix, target in fold.items():
                if _same(key[:len(prefix)], prefix) and not _same(key, target):
                    key, folded = target, True
            rname = rp.get("name") or rkey
            if not folded and rname != "Home" and rname.lower() in by_name:
                key = by_name[rname.lower()]
            if key not in projects:
                projects[key] = new_project(key)
                if folded:  # never show a folded sub-folder's own name
                    projects[key]["name"] = renamed(key) or remote["name"] + " work"
                else:
                    projects[key]["name"] = (remote["name"] + " " + rname) if rname == "Home" else rname
            merge_into(projects[key], rp)
        for f in ("sessions", "tokens", "live", "subagents_live", "folders"):
            outskirts[f] += _int(got["outskirts"].get(f))
        rloose = got["outskirts"]["loose"]   # (rows of five numbers each: see _remote_clean)
        outskirts["loose"] = sorted(outskirts.get("loose", []) + rloose, key=lambda r: (r[1], r[0]))[-300:]
        outskirts["last_active"] = max(outskirts["last_active"], parse_ts(got["outskirts"].get("last_active")) or 0)

    # every project keeps what each service gave it, so a kingdom can count one service, some, or all of them
    for key, p in projects.items():
        p["by_src"] = {"claude": {f: p.get(f, 0) for f in SRC_FIELDS} | {"first_active": p.get("first_active", 0), "last_active": p.get("last_active", 0)}}
        p["days_src"] = {"claude": dict(p["days"])}   # (each service's days apart, so one left out is left out of them too)
    known = {k for k in projects}
    others, found = scan_other(state, known)
    found["claude"] = os.path.isdir(PROJECTS)
    for src, projs in others.items():
        for key, q in projs.items():
            if key not in projects:
                projects[key] = new_project(key)
                projects[key]["name"] = short_name(key)
                projects[key]["by_src"], projects[key]["days_src"] = {}, {}
            p = projects[key]
            for f in SRC_FIELDS:
                p[f] = p.get(f, 0) + q[f]
            if q["first_active"]:
                p["first_active"] = min(p["first_active"] or q["first_active"], q["first_active"])
            p["last_active"] = max(p["last_active"], q["last_active"])
            for day, tok in q["days"].items():
                p["days"][day] = p["days"].get(day, 0) + tok
            p["by_src"][src] = {f: q[f] for f in SRC_FIELDS} | {"first_active": q["first_active"], "last_active": q["last_active"]}
            p["days_src"][src] = dict(q["days"])
    used = {s: any(s in p.get("by_src", {}) and p["by_src"][s].get("tokens") for p in projects.values()) for s in ("claude", "codex", "gemini", "local")}

    # what is published: no hidden project, and of each project only what the services some kingdom counts gave it.
    # The choosing is done here, not in the page: whatever is left out never reaches a file the web server serves
    allowed = published_services()
    shown, villages = [], []
    for key, p in projects.items():
        p["name"] = renamed(key) or p.get("name") or short_name(key)
        if hidden(key) or hidden(p["name"]) or p["sessions"] == 0:
            continue
        shown.append(p)
        v = _published(p, allowed)
        if v is not None and v["sessions"] > 0:
            villages.append(v)
    villages.sort(key=lambda v: -v["tokens"])
    # the growth record (which paces the building) follows Claude's own totals, as it always has: a kingdom that counts
    # other services builds from their totals directly. The whole record stays in data/growth.json, which is never
    # served; what is published of it is the part for the villages published now (so not a project since hidden)
    os.makedirs(os.path.dirname(GROWTH), exist_ok=True)   # (a fresh copy may have no data/ folder yet)
    growth = record_growth([{"key": p["key"], **p["by_src"]["claude"]} for p in shown if p["by_src"].get("claude", {}).get("tokens")], now)
    log = growth.get("v") if isinstance(growth.get("v"), dict) else {}
    seen = {s: {"found": bool(found.get(s)), "used": bool(used.get(s))} for s in ALL_SRC}
    claude = "claude" in allowed

    out = {
        "live_window_s": LIVE_WINDOW,
        "villages": villages,
        "outskirts": outskirts if claude and not hidden("outskirts") else None,   # (the wilds are Claude's sessions)
        "remotes": remotes_seen if claude else [],
        "growth": {"since": growth.get("since"), "v": {v["key"]: log[v["key"]] for v in villages if claude and v["key"] in log}},
        "sources": {s: x for s, x in seen.items() if s in allowed},
    }
    _last["full"] = {"at": now, "villages": [{"key": k, "by_src": p["by_src"]} for k, p in projects.items()],
                     "outskirts": {"tokens": outskirts.get("tokens", 0), "sessions": outskirts.get("sessions", 0)}}
    keys = frozenset([v["key"] for v in villages] + (["__outskirts__"] if out["outskirts"] else []))
    # (when a village last left the map, kept with the state: the web server holds back pictures taken before it)
    was = state.get("shown") if isinstance(state.get("shown"), list) else None
    left = was is not None and not set(k for k in was if isinstance(k, str)) <= keys
    if left:
        state["gone_at"] = now
    if was is None or set(was) != keys:
        state["shown"] = sorted(keys)
    _last["gone_at"] = state["gone_at"] if isinstance(state.get("gone_at"), (int, float)) else 0
    _last["keys"], _last["sources"] = keys, seen
    _last["names"] = {v["key"]: v["name"] for v in villages}
    # written only when something in it has changed (or ACTIVITY_BEAT has passed, so the page can tell it is fresh),
    # and on one line: the page fetches this file every few seconds
    body = json.dumps(out, separators=(",", ":"))
    out = {"generated_at": now, "generated_iso": datetime.now(timezone.utc).isoformat(), **out}
    if body != _activity[0] or now - _activity[1] >= ACTIVITY_BEAT or not os.path.exists(OUT):
        write_atomic(OUT, json.dumps(out, separators=(",", ":")))
        _activity[0], _activity[1] = body, now
    save_state(state, now, force=left)
    return out


def emit():
    """Remote mode: scan this machine and print the summary as JSON on stdout."""
    path = os.path.expanduser("~/.cache/kingdom-of-claude/state.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    state = load_json(path, {})
    if not isinstance(state, dict):
        state = {}
    projects, outskirts = scan(state)
    write_if_changed(path, json.dumps(state, separators=(",", ":")))
    json.dump({"projects": projects, "outskirts": outskirts}, sys.stdout, separators=(",", ":"))


def main():
    if "--emit" in sys.argv:
        emit()
        return
    if len(sys.argv) > 2 and sys.argv[1] == "--loop":
        period = float(sys.argv[2])
        start_remotes()
        while True:
            t = time.time()
            try:
                run_once()
            except Exception as e:   # one bad pass must not end the loop
                print("collector error:", e, file=sys.stderr)
            time.sleep(max(1.0, period - (time.time() - t)))
    else:
        t = time.time()
        out = run_once()
        print(f"{len(out['villages'])} villages, {time.time() - t:.1f}s -> {OUT}")


if __name__ == "__main__":
    main()
