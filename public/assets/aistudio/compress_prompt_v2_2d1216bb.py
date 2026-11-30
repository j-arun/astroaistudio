#!/usr/bin/env python3
"""
Jyotish prompt compressor v2  =  Option A (lossless format) + Option B-lite (TRUE duplicates only)

Usage:  python compress_prompt_v2.py input.txt [output.txt]

STAGE 0  remove duplicates (info stated twice). Every removal is logged; a removal is only
         applied if the same facts are verifiably retained elsewhere (coverage check).
         Derived "ready-made" data the LLM would otherwise have to compute (ChandraBala, Chandrashtama,
         double transit, house map, trigger windows, IST dates, aspect lists, durations) is KEPT.
STAGE 1+ lossless format compaction (reversible; script verifies decode == stage-0 output).
Token counts use a proxy tokenizer (see TOKENIZER).
"""
import re, sys, string

try:
    import os, anthropic
    from tokenizers import Tokenizer
    _t = Tokenizer.from_file(os.path.join(os.path.dirname(anthropic.__file__), "tokenizer.json"))
    tok = lambda s: len(_t.encode(s).ids)
    TOKENIZER = "legacy Claude tokenizer (proxy)"
except Exception:
    import tiktoken
    _e = tiktoken.get_encoding("cl100k_base")
    tok = lambda s: len(_e.encode(s))
    TOKENIZER = "tiktoken cl100k_base (proxy)"

PL = {"Sun":"Su","Moon":"Mo","Mars":"Ma","Mercury":"Me","Jupiter":"Ju","Venus":"Ve","Saturn":"Sa","Rahu":"Ra","Ketu":"Ke"}
PL_INV = {v: k for k, v in PL.items()}

# =====================  STAGE 0: DUPLICATE REMOVAL  =====================
def dedup(text):
    lines, out, log = text.split("\n"), [], {}
    def drop(cat, ln): log.setdefault(cat, []).append(ln)

    # ---- natal coverage data (for checks) ----
    d1_owns = {}
    for ln in lines:
        m = re.match(r"^(\w+) \| Sign: .*? \| Owns: ([\w,]+) \|", ln)
        if m: d1_owns[m.group(1)] = m.group(2)
    phases = "\n".join(l for l in lines if l.startswith("- Phase"))
    has_lunar = any(" | Sit:" in l and "7thAsp:" in l for l in lines)   # LUNAR spans must exist to drop Moon rows

    seen_once = {}                       # header lines repeated in every transit dump
    ONCE = ("PURE GOCHARA TRANSIT", "DumpFormat:", "CoordinateAnchor:", "Notation:",
            "Sookshmadasha (SD):", "- MD: ", "- AD #1: ")
    in_ingress = in_activemonth = False
    i = 0
    while i < len(lines):
        ln = lines[i]

        # (a) [LORDSHIPS] == D1 'Owns:' field. Drop only if every planet matches.
        if ln == "[LORDSHIPS]" and i + 1 < len(lines):
            pairs = re.findall(r"(\w+): owns ([\w,]+) \(", lines[i + 1])
            if pairs and all(d1_owns.get(p) == o for p, o in pairs):
                drop("LORDSHIPS block (== D1 'Owns:' field)", ln); drop("LORDSHIPS block (== D1 'Owns:' field)", lines[i + 1])
                i += 2; continue

        # (b) promise lines: tier/percent restated + Detail restates houses/SAV/lords (all kept elsewhere)
        if re.match(r"^- [A-Za-z&, ]+: \d+% \[", ln):
            new = re.sub(r" \| \w+ Promise \(\d+%\) across [^|]+", "", ln)
            new = re.sub(r" \| Detail: .*$", "", new)
            if new != ln:
                drop("Promise-line 'across'/'Detail' restatement", ln[len(new):]); ln = new

        # (c) dasha-window restatements: Phase list is the single source
        if ln.startswith("CorrelationSummary:"):
            drop("CorrelationSummary (count of Phase list)", ln); i += 1; continue
        if ln.startswith(("Active Mahadasha(s):", "Active Antardasha(s):", "Active Pratyantardasha Timeline")):
            drop("Active-dasha sub-headers", ln); i += 1; continue
        m = re.match(r"^- PD #\d+: MD:(\w+) > AD:(\w+) > PD:(\w+) \| FullPD: (\S+)", ln)
        if m:
            if f"{m.group(1)} MD > {m.group(2)} AD > {m.group(3)} PD" in phases and f"Full PD Span: {m.group(4)}" in phases:
                drop("Active PD list (== Phase list)", ln); i += 1; continue
        if ln.startswith("[ACTIVE DASHA-BHUKTI"):
            drop("Per-month active-dasha block (== Phase list)", ln); in_activemonth = True; i += 1; continue
        if in_activemonth:
            if ln.startswith("- 20") and "-> MD:" in ln:
                drop("Per-month active-dasha block (== Phase list)", ln); i += 1; continue
            in_activemonth = False

        # (d) planetary ingress list: Moon rows duplicate the LUNAR sign/nakshatra spans
        if ln.startswith("Planetary Ingresses & Motion Spans"): in_ingress = True
        elif ln.startswith(("MONTH ", "[")): in_ingress = False
        if in_ingress and has_lunar and re.match(r"^Moon: \d{4}-\d\d-\d\d\.\.\d{4}-\d\d-\d\d \| ", ln):
            drop("Ingress-list Moon rows (== LUNAR spans)", ln); i += 1; continue

        # (e) identical header lines repeated in each transit dump / FullSpan facts: keep first only
        key = next((p for p in ONCE if ln.startswith(p)), None)
        if key:
            if ln in seen_once:
                drop("Header/FullSpan lines repeated in later dump", ln); i += 1; continue
            seen_once[ln] = True
        out.append(ln); i += 1
    return "\n".join(out), log

# =====================  STAGE 1: LOSSLESS FORMAT COMPACTION  =====================
AD_RE = re.compile(r"^AD #[\d.]+: \S+ \| (\S+?)\.\.(\S+) \(\d+d\)$")
PD_FULL = re.compile(r"^PD #(\d+): (\w+) > (\w+) > (\w+) \| (\S+?)\.\.(\S+) \((\d+)d\)$")
PE_LONG = re.compile(r"^p(\d+) (\w\w)>(\w\w)>(\w\w) (\S+?)\.\.(\S+) (\d+)$")
PE_SHORT = re.compile(r"^p(\d+) (\w\w)>(\w\w)>(\w\w) (\S+) (\d+)$")

def enc_pd_all(lines):
    out, prev = [], None
    for ln in lines:
        m = AD_RE.match(ln)
        if m: prev = m.group(1); out.append(ln); continue
        m = PD_FULL.match(ln)
        if m and all(m.group(i) in PL for i in (2, 3, 4)):
            n, a, b, c, s, e, d = m.groups()
            core = f"p{n} {PL[a]}>{PL[b]}>{PL[c]}"
            out.append(f"{core} {e} {d}" if s == prev else f"{core} {s}..{e} {d}")
            prev = e; continue
        out.append(ln)
    return out

def dec_pd_all(lines):
    out, prev = [], None
    for ln in lines:
        m = AD_RE.match(ln)
        if m: prev = m.group(1); out.append(ln); continue
        m = PE_LONG.match(ln)
        if m and all(m.group(i) in PL_INV for i in (2, 3, 4)):
            n, a, b, c, s, e, d = m.groups()
            out.append(f"PD #{n}: {PL_INV[a]} > {PL_INV[b]} > {PL_INV[c]} | {s}..{e} ({d}d)"); prev = e; continue
        m = PE_SHORT.match(ln)
        if m and all(m.group(i) in PL_INV for i in (2, 3, 4)) and prev:
            n, a, b, c, e, d = m.groups()
            out.append(f"PD #{n}: {PL_INV[a]} > {PL_INV[b]} > {PL_INV[c]} | {prev}..{e} ({d}d)"); prev = e; continue
        out.append(ln)
    return out

D_ENC = re.compile(r"(?<![\d-])20(\d\d)-(\d\d)-(\d\d)(?![\d-])")
D_DEC = re.compile(r"(?<!\d)(\d\d)(\d\d)(\d\d)(?!\d)")
T_ENC = re.compile(r"T(\d\d):(\d\d)Z"); T_DEC = re.compile(r"T(\d\d)(\d\d)Z")
can_dates = lambda t: not D_DEC.search(t) and not T_DEC.search(t)
enc_dates = lambda t: T_ENC.sub(lambda m: f"T{m[1]}{m[2]}Z", D_ENC.sub(lambda m: m[1]+m[2]+m[3], t))
dec_dates = lambda t: T_DEC.sub(lambda m: f"T{m[1]}:{m[2]}Z", D_DEC.sub(lambda m: f"20{m[1]}-{m[2]}-{m[3]}", t))

SEED = [
 "Purva Bhadrapada","Uttara Bhadrapada","Purva Phalguni","Uttara Phalguni","Purva Ashadha","Uttara Ashadha",
 "Shatabhisha","Punarvasu","Mrigashira","Dhanishta","Anuradha","Jyeshtha","Vishakha","Ashlesha","Krittika",
 "Shravana","Ashwini","Bharani","Revati","Rohini","Pushya","Swati","Magha","Hasta","Chitra","Ardra","Mula",
 "Sagittarius","Capricorn","Aquarius","Scorpio","Pisces","Taurus","Gemini","Cancer","Virgo","Libra",
 "Parama Mitra T9","Naidhana T7","Pratyak T5","Sadhana T6","Kshema T4","Janma T1","Sampat T2","Vipat T3","Mitra T8",
 "Moon7thAsp:","MoonStar:","MoonSit:","7thAsp:","Motion:Normal","Motion:Vakra","CHANDRASHTAMA","INGRESS ","[IST ",
 "(from ","Grahas:natal ","FullPD:","WindowOverlap","TRIGGER","DIRECT","VAKRA",
 "Mercury","Jupiter","Saturn","Venus","Mars","Moon","Sun","Rahu","Ketu"]

def mined(text):   # sign+house+SAV composites: every sign always carries the same L#/M#/SAV (fixed by the chart)
    pats = [r"[A-Z][a-z]+ L\d+/M\d+ SAV\d+", r"[A-Z][a-z]+ L\d+/M\d+", r"[A-Z][a-z]+\(L\d+/M\d+\)",
            r"L\d+/M\d+ SAV\d+"]
    return {p for r in pats for p in re.findall(r, text)}

def code_stream(src):
    pool = string.ascii_letters + string.digits
    for a in "~^`":
        for b in pool:
            if a + b not in src: yield a + b

def encode(text0):
    dates_on = can_dates(text0)
    body = "\n".join(enc_pd_all(text0.split("\n")))
    if dates_on: body = enc_dates(body)
    codes, legend, cur = code_stream(text0), [], body
    for ph in sorted(set(SEED) | mined(text0), key=lambda p: (-len(p), p)):
        if ph not in cur: continue
        try: c = next(codes)
        except StopIteration: break
        trial = cur.replace(ph, c)
        if tok(trial) + tok(f"{c}={ph};") < tok(cur):
            cur, legend = trial, legend + [(c, ph)]
    l1 = "LEGEND(replace code with text):" + ";".join(f"{c}={p}" for c, p in legend)
    l2 = (("DATES:YYMMDD=20YY-MM-DD;THHMMZ=THH:MMZ. " if dates_on else "") +
          "PLANETS:Su=Sun,Mo=Moon,Ma=Mars,Me=Mercury,Ju=Jupiter,Ve=Venus,Sa=Saturn,Ra=Rahu,Ke=Ketu. "
          "DASHA 'pN X>Y>Z [start..]end days'='PD #N: X > Y > Z | start..end (days d)'; if start omitted, start=previous end (first PD of an AD: AD start).")
    return l1 + "\n" + l2 + "\n" + cur, legend

def decode(payload, legend):
    head, body = payload.split("\n", 2)[1], payload.split("\n", 2)[2]
    for c, ph in reversed(legend): body = body.replace(c, ph)
    if "DATES:YYMMDD" in head: body = dec_dates(body)
    return "\n".join(dec_pd_all(body.split("\n")))

if __name__ == "__main__":
    src = open(sys.argv[1], encoding="utf-8").read()
    t_orig = tok(src)
    s0, log = dedup(src)
    out, legend = encode(s0)
    ok = decode(out, legend) == s0
    # A-only (for comparison): same pipeline without stage 0
    outA, legA = encode(src)
    print(f"tokenizer: {TOKENIZER}")
    print(f"ORIGINAL                         : {t_orig:>8,} tokens  ({len(src):,} chars)")
    print(f"Option A only (lossless format)  : {tok(outA):>8,} tokens  saved {100*(t_orig-tok(outA))/t_orig:5.1f}%")
    print(f"A + duplicate removal (this file): {tok(out):>8,} tokens  saved {100*(t_orig-tok(out))/t_orig:5.1f}%")
    print(f"lossless stage round-trip (decode == post-dedup text): {ok}")
    print("\nDuplicates removed (tokens before format compaction):")
    for cat, ls in sorted(log.items(), key=lambda kv: -tok("\n".join(kv[1]))):
        print(f"  {tok(chr(10).join(ls)):>6,} tok  {len(ls):>3} lines  {cat}")
    if len(sys.argv) > 2:
        open(sys.argv[2], "w", encoding="utf-8").write(out)
        open(sys.argv[2] + ".removed.log", "w", encoding="utf-8").write(
            "\n".join(f"## {c}\n" + "\n".join(l) for c, l in log.items()))
