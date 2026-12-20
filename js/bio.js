/* Helix Workbench — sequence algorithms (no dependencies) */
'use strict';
const Bio = (() => {
  // ---------- basics ----------
  const COMP = {};
  'ACGTURYSWKMBDHVN'.split('').forEach((c, i) => { COMP[c] = 'TGCAAYRSWMKVHDBN'[i]; });
  Object.keys(COMP).forEach(k => { COMP[k.toLowerCase()] = COMP[k].toLowerCase(); });
  COMP['-'] = '-'; COMP[' '] = ' '; COMP['.'] = '.';

  function complement(s) { const o = new Array(s.length); for (let i = 0; i < s.length; i++) o[i] = COMP[s[i]] ?? s[i]; return o.join(''); }
  function revcomp(s) { const n = s.length, o = new Array(n); for (let i = 0; i < n; i++) o[n - 1 - i] = COMP[s[i]] ?? s[i]; return o.join(''); }
  function clean(s, protein) {
    s = String(s).toUpperCase().replace(/[\s\d]/g, '');
    return protein ? s.replace(/[^A-Z*\-]/g, '') : s.replace(/[^ACGTURYSWKMBDHVN\-]/g, '');
  }
  function guessMolType(s) {
    const t = s.replace(/[-\s]/g, '').toUpperCase(); if (!t.length) return 'DNA';
    let nuc = 0; for (const c of t) if ('ACGTUN'.includes(c)) nuc++;
    if (nuc / t.length > 0.9) return t.includes('U') && !t.includes('T') ? 'RNA' : 'DNA';
    return 'Protein';
  }
  function gc(s) {
    let g = 0, n = 0;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i) & 0xDF; if (c === 71 || c === 67 || c === 83) { g++; n++; } else if (c === 65 || c === 84 || c === 85 || c === 87) n++; }
    return n ? g / n : 0;
  }
  function ungap(s) { return s.replace(/[- ]/g, ''); }

  // ---------- genetic code ----------
  const B = 'TCAG', AA = 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG';
  const CODE = {};
  for (let i = 0; i < 64; i++) CODE[B[i >> 4] + B[(i >> 2) & 3] + B[i & 3]] = AA[i];
  const BACK = {};
  Object.entries(CODE).forEach(([c, a]) => { (BACK[a] = BACK[a] || []).push(c); });
  const PREFERRED = { A: 'GCC', R: 'CGC', N: 'AAC', D: 'GAC', C: 'TGC', Q: 'CAG', E: 'GAG', G: 'GGC', H: 'CAC', I: 'ATC', L: 'CTG', K: 'AAG', M: 'ATG', F: 'TTC', P: 'CCG', S: 'AGC', T: 'ACC', W: 'TGG', Y: 'TAC', V: 'GTG', '*': 'TAA' };
  function codonAA(c, codeId) { c = c.toUpperCase().replace(/U/g, 'T'); return (codeId ? codeMap(codeId) : CODE)[c] || (c.includes('-') ? '-' : 'X'); }
  function translate(seq, frame = 0, toStop = false, codeId) {
    seq = ungap(seq).toUpperCase().replace(/U/g, 'T');
    const map = codeId ? codeMap(codeId) : CODE;
    let o = '';
    for (let i = frame; i + 3 <= seq.length; i += 3) { const a = map[seq.substr(i, 3)] || 'X'; if (toStop && a === '*') break; o += a; }
    return o;
  }
  function backTranslate(p) { let o = ''; for (const a of p.toUpperCase()) o += PREFERRED[a] || 'NNN'; return o; }

  // ---------- physical properties ----------
  const NN = { AA: [-7.9, -22.2], TT: [-7.9, -22.2], AT: [-7.2, -20.4], TA: [-7.2, -21.3], CA: [-8.5, -22.7], TG: [-8.5, -22.7], GT: [-8.4, -22.4], AC: [-8.4, -22.4], CT: [-7.8, -21.0], AG: [-7.8, -21.0], GA: [-8.2, -22.2], TC: [-8.2, -22.2], CG: [-10.6, -27.2], GC: [-9.8, -24.4], GG: [-8.0, -19.9], CC: [-8.0, -19.9] };
  function tm(seq, na = 0.05, conc = 500e-9) {
    seq = ungap(seq).toUpperCase().replace(/U/g, 'T');
    const n = seq.length; if (!n) return 0;
    if (n < 14) { let at = 0, g = 0; for (const c of seq) { if (c === 'A' || c === 'T') at++; else if (c === 'G' || c === 'C') g++; } return 2 * at + 4 * g; }
    let dH = 0, dS = 0;
    for (const end of [seq[0], seq[n - 1]]) { if (end === 'G' || end === 'C') { dH += 0.1; dS += -2.8; } else { dH += 2.3; dS += 4.1; } }
    for (let i = 0; i < n - 1; i++) { const p = NN[seq.substr(i, 2)]; if (p) { dH += p[0]; dS += p[1]; } }
    dS += 0.368 * (n - 1) * Math.log(na);
    return (dH * 1000) / (dS + 1.987 * Math.log(conc / 4)) - 273.15;
  }
  const NMW = { A: 331.2, C: 307.2, G: 347.2, T: 322.2, U: 308.2 };
  const AMW = { A: 71.08, R: 156.19, N: 114.1, D: 115.09, C: 103.14, E: 129.12, Q: 128.13, G: 57.05, H: 137.14, I: 113.16, L: 113.16, K: 128.17, M: 131.19, F: 147.18, P: 97.12, S: 87.08, T: 101.1, W: 186.21, Y: 163.18, V: 99.13 };
  function molWeight(seq, mol) {
    seq = ungap(seq).toUpperCase(); let w = 0;
    if (mol === 'Protein') { for (const c of seq) w += AMW[c] || 110; return w + 18.02; }
    for (const c of seq) w += NMW[c] || 330; return w - 61.96;
  }

  // ---------- parsing ----------
  function parseFasta(text) {
    const out = []; let cur = null;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith('>')) { const h = line.slice(1).trim(); const sp = h.search(/\s/); cur = { name: sp < 0 ? h : h.slice(0, sp), description: sp < 0 ? '' : h.slice(sp + 1).trim(), seq: '' }; out.push(cur); }
      else if (cur && line && !line.startsWith(';')) cur.seq += line.replace(/[\s\d*]/g, '');
    }
    out.forEach(r => { r.seq = r.seq.toUpperCase(); r.molType = guessMolType(r.seq); });
    return out;
  }
  function parseFastq(text) {
    const L = text.split(/\r?\n/), out = [];
    for (let i = 0; i + 1 < L.length; i += 4) { if (!L[i].startsWith('@')) { i -= 3; continue; } const h = L[i].slice(1).trim().split(/\s+/); out.push({ name: h[0], description: h.slice(1).join(' '), seq: L[i + 1].trim().toUpperCase(), molType: 'DNA', quality: (L[i + 3] || '').trim() }); }
    return out;
  }
  function parseLocation(loc) {
    const strand = /complement\(/.test(loc) ? -1 : 1;
    const nums = (loc.match(/\d+/g) || []).map(Number);
    if (!nums.length) return null;
    const segs = [];
    const re = /<?(\d+)(?:\.\.>?(\d+))?/g; let m;
    while ((m = re.exec(loc))) segs.push([+m[1] - 1, +(m[2] || m[1])]);
    const start = Math.min(...nums) - 1, end = Math.max(...nums);
    return { start, end, strand, segments: segs.length > 1 ? segs : null };
  }
  function parseGenBank(text) {
    const recs = [];
    for (const block of text.split(/^\/\/\s*$/m)) {
      if (!/LOCUS/.test(block)) continue;
      const rec = { name: 'Unnamed', description: '', seq: '', topology: 'linear', annotations: [], organism: '' };
      const lines = block.split(/\r?\n/);
      let section = '', feat = null, lastQual = null;
      for (const line of lines) {
        if (/^LOCUS/.test(line)) { const t = line.split(/\s+/); rec.name = t[1] || rec.name; if (/circular/i.test(line)) rec.topology = 'circular'; if (/\baa\b/.test(line)) rec.molType = 'Protein'; section = 'LOCUS'; continue; }
        if (/^DEFINITION/.test(line)) { rec.description = line.slice(12).trim(); section = 'DEF'; continue; }
        if (/^\s+ORGANISM/.test(line)) { rec.organism = line.replace(/^\s+ORGANISM\s+/, '').trim(); continue; }
        if (/^FEATURES/.test(line)) { section = 'FEAT'; continue; }
        if (/^ORIGIN/.test(line)) { section = 'SEQ'; continue; }
        if (/^[A-Z]/.test(line)) { section = /^DEFINITION/.test(line) ? 'DEF' : 'OTHER'; continue; }
        if (section === 'DEF' && /^\s{12}/.test(line)) { rec.description += ' ' + line.trim(); continue; }
        if (section === 'FEAT') {
          const key = line.substr(5, 16).trim();
          if (key && line[5] !== ' ') {
            const loc = parseLocation(line.slice(21).trim());
            feat = loc ? { type: key, ...loc, qualifiers: {}, _loc: line.slice(21).trim() } : null;
            if (feat) rec.annotations.push(feat); lastQual = null;
          } else if (feat) {
            const t = line.trim();
            const qm = t.match(/^\/([\w-]+)(?:=(.*))?$/);
            if (qm) { lastQual = qm[1]; feat.qualifiers[lastQual] = (qm[2] || '').replace(/^"|"$/g, ''); }
            else if (lastQual) feat.qualifiers[lastQual] += ' ' + t.replace(/"$/g, '');
            else if (!t.startsWith('/')) { feat._loc += t; Object.assign(feat, parseLocation(feat._loc)); }
          }
        }
        if (section === 'SEQ') rec.seq += line.replace(/[\s\d\/]/g, '');
      }
      rec.seq = rec.seq.toUpperCase();
      rec.molType = rec.molType || guessMolType(rec.seq);
      rec.annotations = rec.annotations.filter(a => a.type !== 'source' || rec.annotations.length === 1).map(a => {
        const q = a.qualifiers; const name = q.label || q.gene || q.product || q.locus_tag || q.note || a.type;
        return { name: String(name).slice(0, 80), type: a.type, start: a.start, end: a.end, strand: a.strand, qualifiers: q };
      }).filter(a => a.type !== 'source');
      recs.push(rec);
    }
    return recs;
  }
  function detectAndParse(text, filename = '') {
    const t = text.trimStart();
    if (t.startsWith('LOCUS')) return { kind: 'genbank', records: parseGenBank(text) };
    if (t.startsWith('>')) return { kind: 'fasta', records: parseFasta(text) };
    if (t.startsWith('@')) return { kind: 'fastq', records: parseFastq(text) };
    if (t.startsWith('(') && t.trimEnd().endsWith(';')) return { kind: 'newick', tree: parseNewick(t) };
    const seq = clean(t, guessMolType(t.replace(/\s/g, '')) === 'Protein');
    const base = filename.replace(/\.[^.]+$/, '') || 'Pasted sequence';
    return { kind: 'raw', records: seq ? [{ name: base, description: '', seq, molType: guessMolType(seq) }] : [] };
  }

  // ---------- writers ----------
  function wrap(s, w = 70) { const o = []; for (let i = 0; i < s.length; i += w) o.push(s.slice(i, i + w)); return o.join('\n'); }
  function toFasta(name, seq, desc = '') { return '>' + name.replace(/\s+/g, '_') + (desc ? ' ' + desc : '') + '\n' + wrap(ungap(seq)) + '\n'; }
  function toGenBank(d) {
    const seq = ungap(d.seq).toLowerCase();
    const date = new Date(d.modified || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-').toUpperCase();
    let o = `LOCUS       ${(d.name.replace(/\s+/g, '_') + '                ').slice(0, 16)} ${String(seq.length).padStart(11)} ${d.molType === 'Protein' ? 'aa' : 'bp'}    ${d.molType === 'Protein' ? '      ' : 'DNA   '}  ${(d.topology || 'linear').padEnd(8)} SYN ${date}\n`;
    o += `DEFINITION  ${d.description || d.name}.\n`;
    if (d.organism) o += `SOURCE      ${d.organism}\n  ORGANISM  ${d.organism}\n`;
    o += 'FEATURES             Location/Qualifiers\n';
    o += `     source          1..${seq.length}\n`;
    for (const a of d.annotations || []) {
      let loc = `${a.start + 1}..${a.end}`; if (a.strand < 0) loc = `complement(${loc})`;
      o += `     ${a.type.padEnd(16)}${loc}\n`;
      o += `                     /label="${a.name}"\n`;
      for (const [k, v] of Object.entries(a.qualifiers || {})) if (k !== 'label') o += `                     /${k}="${String(v).replace(/"/g, "'")}"\n`;
    }
    o += 'ORIGIN\n';
    for (let i = 0; i < seq.length; i += 60) {
      let line = String(i + 1).padStart(9);
      for (let j = 0; j < 60 && i + j < seq.length; j += 10) line += ' ' + seq.slice(i + j, i + j + 10);
      o += line + '\n';
    }
    return o + '//\n';
  }

  // ---------- pairwise alignment (Gotoh; global / semiglobal / overlap / local) ----------
  function align(a, b, o = {}) {
    const mode = o.mode || 'global';
    const MA = o.match ?? 5, MI = o.mismatch ?? -4, GO = o.gapOpen ?? -12, GE = o.gapExtend ?? -2;
    const n = a.length, m = b.length, W = m + 1, NEG = -1e12;
    if (!o.band && (n + 1) * W > (o.maxCells || 9e7)) throw new Error(`Sequences too long for full alignment (${n.toLocaleString()} × ${m.toLocaleString()}). Try Map to Reference instead.`);
    const A = a.toUpperCase(), Bs = b.toUpperCase();
    const ac = new Uint8Array(n), bc = new Uint8Array(m);
    for (let i = 0; i < n; i++) ac[i] = A.charCodeAt(i); for (let j = 0; j < m; j++) bc[j] = Bs.charCodeAt(j);
    const protein = o.protein, band = o.band ? Math.max(8, Math.round(o.band)) : 0, dOff = Math.round(o.diag || 0);
    if (band && mode !== 'local' && mode !== 'overlap' && mode !== 'semiglobal') throw new Error('band requires local/overlap/semiglobal');
    const freeB = mode !== 'global', freeA = mode === 'overlap' || mode === 'local', local = mode === 'local';
    const TW = band ? 2 * band + 1 : W, RB = i => (band ? i * TW - i - dOff + band : i * W);
    const tb = new Uint8Array((n + 1) * TW);
    let pM = new Float64Array(W), pX = new Float64Array(W), pY = new Float64Array(W);
    let cM = new Float64Array(W), cX = new Float64Array(W), cY = new Float64Array(W);
    pM[0] = 0; pX[0] = NEG; pY[0] = NEG;
    for (let j = 1; j <= m; j++) { pX[j] = NEG; if (freeB) { pM[j] = 0; pY[j] = NEG; } else { pM[j] = NEG; pY[j] = GO + GE * j; tb[j] = (j === 1 ? 0 : 2) << 4; } }
    let best = NEG, bi = n, bj = m, bs = 0;
    const consider = (v, i, j, s) => { if (v > best) { best = v; bi = i; bj = j; bs = s; } };
    if (mode === 'overlap') for (let j = 0; j <= m; j++) { /* row 0 contributes nothing */ }
    const N = 78, X = 88, GAP = 45;
    for (let i = 1; i <= n; i++) {
      if (freeA) { cM[0] = 0; cX[0] = NEG; cY[0] = NEG; }
      else { cM[0] = NEG; cY[0] = NEG; cX[0] = GO + GE * i; if (!band) tb[i * W] = (i === 1 ? 0 : 1) << 2; }
      const ai = ac[i - 1], row = RB(i);
      let jlo = 1, jhi = m;
      if (band) { jlo = Math.max(1, i + dOff - band); jhi = Math.min(m, i + dOff + band); if (jlo > 1) { cM[jlo - 1] = freeA && jlo - 1 === 0 ? 0 : NEG; cX[jlo - 1] = NEG; cY[jlo - 1] = NEG; } if (jhi < m) { cM[jhi + 1] = NEG; cX[jhi + 1] = NEG; cY[jhi + 1] = NEG; } if (jlo > jhi) { let t = pM; pM = cM; cM = t; t = pX; pX = cX; cX = t; t = pY; pY = cY; cY = t; continue; } }
      for (let j = jlo; j <= jhi; j++) {
        const bj_ = bc[j - 1];
        let s;
        if (ai === bj_ && ai !== N && ai !== X) s = MA;
        else if (!protein && (ai === N || bj_ === N || ai === GAP || bj_ === GAP)) s = -1;
        else s = MI;
        // M
        let dm = pM[j - 1], mk = 0;
        if (pX[j - 1] > dm) { dm = pX[j - 1]; mk = 1; }
        if (pY[j - 1] > dm) { dm = pY[j - 1]; mk = 2; }
        if (local && dm < 0) { dm = 0; mk = 3; }
        const vM = dm + s;
        // X: consume a (gap in b) from row above
        let vX = pM[j] + GO + GE, xk = 0;
        const xe = pX[j] + GE; if (xe > vX) { vX = xe; xk = 1; }
        const xy = pY[j] + GO + GE; if (xy > vX) { vX = xy; xk = 2; }
        // Y: consume b (gap in a) from left
        let vY = cM[j - 1] + GO + GE, yk = 0;
        const ye = cY[j - 1] + GE; if (ye > vY) { vY = ye; yk = 2; }
        const yx = cX[j - 1] + GO + GE; if (yx > vY) { vY = yx; yk = 1; }
        cM[j] = vM; cX[j] = vX; cY[j] = vY;
        tb[row + j] = mk | (xk << 2) | (yk << 4);
        if (local) consider(vM, i, j, 0);
      }
      if (mode === 'semiglobal' && i === n) for (let j = band ? jlo : 0; j <= jhi; j++) { consider(cM[j], i, j, 0); consider(cX[j], i, j, 1); }
      if (mode === 'overlap') {
        if (i === n) for (let j = jlo; j <= jhi; j++) { consider(cM[j], i, j, 0); consider(cX[j], i, j, 1); consider(cY[j], i, j, 2); }
        if (jhi === m) { consider(cM[m], i, m, 0); consider(cX[m], i, m, 1); consider(cY[m], i, m, 2); }
      }
      let t = pM; pM = cM; cM = t; t = pX; pX = cX; cX = t; t = pY; pY = cY; cY = t;
    }
    if (mode === 'global') { bi = n; bj = m; best = pM[m]; bs = 0; if (pX[m] > best) { best = pX[m]; bs = 1; } if (pY[m] > best) { best = pY[m]; bs = 2; } }
    // traceback
    let i = bi, j = bj, st = bs; const ra = [], rb = [];
    const aEnd = i, bEnd = j;
    while (i > 0 || j > 0) {
      if (i === 0) { if (freeB) break; ra.push('-'); rb.push(b[j - 1]); j--; continue; }
      if (j === 0) { if (freeA) break; ra.push(a[i - 1]); rb.push('-'); i--; continue; }
      const t = tb[RB(i) + j];
      if (st === 0) { const pm = t & 3; ra.push(a[i - 1]); rb.push(b[j - 1]); i--; j--; if (pm === 3) break; st = pm; }
      else if (st === 1) { const px = (t >> 2) & 3; ra.push(a[i - 1]); rb.push('-'); i--; st = px; }
      else { const py = (t >> 4) & 3; ra.push('-'); rb.push(b[j - 1]); j--; st = py; }
    }
    const alA = ra.reverse().join(''), alB = rb.reverse().join('');
    let match = 0; for (let k = 0; k < alA.length; k++) if (alA[k] === alB[k] && alA[k] !== '-') match++;
    return { alA, alB, score: best, aStart: i, aEnd, bStart: j, bEnd, identity: alA.length ? match / alA.length : 0, matches: match };
  }

  // ---------- k-mer seeding ----------
  function kmerIndex(s, k) {
    const idx = new Map(); s = s.toUpperCase();
    for (let i = 0; i + k <= s.length; i++) { const km = s.substr(i, k); if (km.includes('N') || km.includes('-')) continue; const l = idx.get(km); if (l) { if (l.length < 64) l.push(i); } else idx.set(km, [i]); }
    return idx;
  }
  function bestDiagonal(idx, q, k, step = 3) {
    const votes = new Map(); q = q.toUpperCase();
    for (let i = 0; i + k <= q.length; i += step) { const l = idx.get(q.substr(i, k)); if (!l) continue; for (const p of l) { const d = Math.round((p - i) / 8); votes.set(d, (votes.get(d) || 0) + 1); } }
    let bd = 0, bv = 0;
    for (const [d, v] of votes) { const tot = v + (votes.get(d - 1) || 0) + (votes.get(d + 1) || 0); if (tot > bv) { bv = tot; bd = d; } }
    return { diag: bd * 8, votes: bv };
  }

  // ---------- read mapping & alignment assembly ----------
  // mapped: {name, strand, seq (oriented read), refStart, alRead, alRef}
  function mapRead(ref, idx, read, opt) {
    const k = opt.k || 12;
    const f = bestDiagonal(idx, read, k), rc = revcomp(read), r = bestDiagonal(idx, rc, k);
    const use = r.votes > f.votes ? { s: rc, d: r, strand: -1 } : { s: read, d: f, strand: 1 };
    if (use.d.votes < (opt.minVotes || 3)) return null;
    const pad = Math.max(40, Math.round(use.s.length * 0.1));
    const ws = Math.max(0, use.d.diag - pad), we = Math.min(ref.length, use.d.diag + use.s.length + pad);
    const al = align(use.s, ref.slice(ws, we), { mode: 'semiglobal', ...opt.scoring, band: pad + 40, diag: use.d.diag - ws });
    // trim unaligned soft-clips at read ends (leading/trailing insertions longer than 15)
    if (al.identity < (opt.minIdentity ?? 0.8)) return null;
    return { strand: use.strand, seq: use.s, refStart: ws + al.bStart, alRead: al.alA, alRef: al.alB, identity: al.identity };
  }
  function buildAlignment(refSeq, mapped) {
    const L = refSeq.length;
    const maxIns = new Int32Array(L + 1); // index p+1 → insertion after ref pos p
    const parsed = mapped.map(mr => {
      const base = new Map(), ins = new Map(); let p = mr.refStart - 1;
      for (let k = 0; k < mr.alRef.length; k++) {
        if (mr.alRef[k] !== '-') { p++; base.set(p, mr.alRead[k]); }
        else ins.set(p, (ins.get(p) || '') + mr.alRead[k]);
      }
      for (const [q, s] of ins) if (s.length > maxIns[q + 1]) maxIns[q + 1] = s.length;
      return { ...mr, base, ins, first: mr.refStart, last: p };
    });
    const colOf = new Int32Array(L); let c = maxIns[0];
    for (let p = 0; p < L; p++) { colOf[p] = c; c += 1 + maxIns[p + 1]; }
    const ncols = c;
    const insStart = p => (p < 0 ? 0 : colOf[p] + 1);
    let refRow = '-'.repeat(maxIns[0]);
    for (let p = 0; p < L; p++) refRow += refSeq[p] + '-'.repeat(maxIns[p + 1]);
    const rows = parsed.map(r => {
      let out = '', start;
      const hasLead = r.ins.has(r.first - 1);
      if (hasLead) { start = insStart(r.first - 1); out += r.ins.get(r.first - 1).padEnd(maxIns[r.first], '-'); }
      else start = colOf[r.first] ?? 0;
      for (let p = r.first; p <= r.last; p++) {
        out += r.base.get(p) ?? '-';
        const w = maxIns[p + 1];
        if (w && (p < r.last || r.ins.has(p))) out += (r.ins.get(p) || '').padEnd(w, '-');
      }
      return { name: r.name, start, seq: out, strand: r.strand };
    });
    return { refRow, rows, ncols, colOf };
  }
  function mapToReference(refName, refSeq, reads, opt = {}) {
    const idx = kmerIndex(refSeq, opt.k || 12);
    const mapped = [], unmapped = [];
    for (const rd of reads) {
      const m = mapRead(refSeq, idx, rd.seq, opt);
      if (m) mapped.push({ ...m, name: rd.name }); else unmapped.push(rd.name);
    }
    const res = buildAlignment(refSeq, mapped);
    return { ...res, unmapped, mapped };
  }
  // Centre-star: align everything to one pivot sequence, then merge those pairwise
  // alignments. The pivot is picked by k-mer similarity; `thorough` instead tries every
  // sequence as the pivot and keeps whichever alignment scores best by sum of pairs.
  function alignAround(seqs, ci, opt) {
    const center = seqs[ci], mapped = [];
    seqs.forEach((s, i) => {
      if (i === ci) return;
      const al = align(s.seq, center.seq, { mode: 'global', protein: opt.protein, ...(opt.scoring || {}) });
      mapped.push({ name: s.name, strand: 1, seq: s.seq, refStart: 0, alRead: al.alA, alRef: al.alB, _i: i });
    });
    const res = buildAlignment(center.seq, mapped);
    const rows = new Array(seqs.length);
    rows[ci] = { name: center.name, start: 0, seq: res.refRow, strand: 1 };
    res.rows.forEach((r, k) => { rows[mapped[k]._i] = { name: r.name, start: 0, seq: ('-'.repeat(r.start) + r.seq).padEnd(res.ncols, '-'), strand: 1 }; });
    return { rows, ncols: res.ncols, centerIndex: ci };
  }
  function multipleAlign(seqs, opt = {}) {
    if (seqs.length < 2) throw new Error('Select at least two sequences to align.');
    const K = 8, profiles = seqs.map(s => { const set = new Set(); const u = s.seq.toUpperCase(); for (let i = 0; i + K <= u.length; i++) set.add(u.substr(i, K)); return set; });
    let ci = 0, bestSum = -1;
    profiles.forEach((p, i) => {
      let sum = 0;
      profiles.forEach((q, j) => { if (i === j) return; let shared = 0; for (const x of p) if (q.has(x)) shared++; sum += shared / Math.max(1, Math.min(p.size, q.size)); });
      if (sum > bestSum) { bestSum = sum; ci = i; }
    });
    if (!opt.thorough || seqs.length > (opt.maxThorough || 16)) return alignAround(seqs, ci, opt);
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < seqs.length; i++) {
      const cand = alignAround(seqs, i, opt);
      const score = sumOfPairs(cand.rows, cand.ncols);
      if (score > bestScore) { bestScore = score; best = cand; }
    }
    return { ...best, thorough: true, score: bestScore };
  }
  function deNovoAssemble(reads, opt = {}) {
    const pool = reads.map(r => ({ ...r })).sort((x, y) => y.seq.length - x.seq.length);
    const contigs = [];
    while (pool.length) {
      let contig = pool.shift().seq; let grew = true;
      while (grew && pool.length) {
        grew = false;
        const idx = kmerIndex(contig, 12);
        for (let r = 0; r < pool.length; r++) {
          for (const [s] of [[pool[r].seq], [revcomp(pool[r].seq)]]) {
            const d = bestDiagonal(idx, s, 12);
            if (d.votes < 4) continue;
            const ws = Math.max(0, d.diag - 60), we = Math.min(contig.length, d.diag + s.length + 60);
            const al = align(s, contig.slice(ws, we), { mode: 'overlap', band: 120, diag: d.diag - ws });
            const ovl = al.aEnd - al.aStart;
            if (ovl < (opt.minOverlap || 40) || al.identity < (opt.minIdentity || 0.85)) continue;
            let changed = false;
            if (al.aStart > 0 && ws + al.bStart === 0) { contig = s.slice(0, al.aStart) + contig; changed = true; }
            if (al.aEnd < s.length && ws + al.bEnd === contig.length - (changed ? al.aStart : 0)) { contig += s.slice(al.aEnd); changed = true; }
            pool.splice(r, 1); r--; grew = true; break;
          }
          if (grew) break;
        }
      }
      contigs.push(contig);
    }
    return contigs;
  }

  // ---------- alignment statistics ----------
  function columnCounts(rows, ncols) {
    const cnt = Array.from({ length: ncols }, () => ({}));
    const cover = new Int32Array(ncols);
    for (const r of rows) {
      const s = r.seq.toUpperCase();
      for (let k = 0; k < s.length; k++) { const c = r.start + k; if (c >= ncols) break; const ch = s[k]; if (ch === ' ') continue; cover[c]++; cnt[c][ch] = (cnt[c][ch] || 0) + 1; }
    }
    return { cnt, cover };
  }
  function consensus(rows, ncols, opt = {}) {
    const { cnt, cover } = columnCounts(rows, ncols);
    const thr = opt.threshold ?? 0;
    let seq = '';
    const coverage = new Int32Array(ncols), identity = new Float32Array(ncols);
    let identical = 0, pairSame = 0, pairTot = 0, covered = 0;
    for (let c = 0; c < ncols; c++) {
      const o = cnt[c]; let best = '-', bv = -1, tot = 0;
      for (const k in o) { tot += o[k]; if (k !== '-' && k !== 'N') coverage[c] += o[k]; if (o[k] > bv || (o[k] === bv && k !== '-')) { bv = o[k]; best = k; } }
      if (!tot) { seq += opt.noCoverage ?? 'N'; identity[c] = 0; continue; }
      covered++;
      if (thr && bv / tot < thr) best = 'N';
      seq += best;
      identity[c] = bv / tot;
      const keys = Object.keys(o);
      if (keys.length === 1 && keys[0] !== '-') identical++;
      if (tot > 1) {
        const gaps = o['-'] || 0; let same = 0;
        for (const k in o) if (k !== '-') same += o[k] * (o[k] - 1) / 2;
        const t = tot * (tot - 1) / 2 - gaps * (gaps - 1) / 2; pairSame += same; pairTot += t;
      }
    }
    return { seq, coverage, identity, pctIdenticalSites: covered ? identical / covered : 0, pctPairwise: pairTot ? pairSame / pairTot : 1 };
  }

  // ---------- distances & trees ----------
  function distanceMatrix(rows, model = 'JC69') {
    const n = rows.length, D = Array.from({ length: n }, () => new Float64Array(n));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = rows[i].seq.toUpperCase(), b = rows[j].seq.toUpperCase(); let diff = 0, sites = 0;
      const L = Math.min(a.length, b.length);
      for (let k = 0; k < L; k++) { const x = a[k], y = b[k]; if (x === '-' || y === '-' || x === ' ' || y === ' ' || x === 'N' || y === 'N') continue; sites++; if (x !== y) diff++; }
      let p = sites ? diff / sites : 1, d = p;
      if (model === 'JC69') d = p >= 0.749 ? 5 : -0.75 * Math.log(1 - (4 / 3) * p);
      D[i][j] = D[j][i] = d;
    }
    return D;
  }
  function neighborJoining(names, D0) {
    let nodes = names.map(n => ({ name: n, children: [], length: 0 }));
    let D = D0.map(r => Array.from(r));
    while (nodes.length > 2) {
      const n = nodes.length, R = D.map(r => r.reduce((s, v) => s + v, 0));
      let bi = 0, bj = 1, bq = Infinity;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const q = (n - 2) * D[i][j] - R[i] - R[j]; if (q < bq) { bq = q; bi = i; bj = j; } }
      const dij = D[bi][bj];
      const li = Math.max(0, dij / 2 + (R[bi] - R[bj]) / (2 * (n - 2))), lj = Math.max(0, dij - li);
      nodes[bi].length = li; nodes[bj].length = lj;
      const u = { name: '', children: [nodes[bi], nodes[bj]], length: 0 };
      const newRow = [];
      for (let k = 0; k < n; k++) if (k !== bi && k !== bj) newRow.push((D[bi][k] + D[bj][k] - dij) / 2);
      const keep = [...Array(n).keys()].filter(k => k !== bi && k !== bj);
      D = keep.map((a, x) => [...keep.map(b => D[a][b]), newRow[x]]);
      D.push([...newRow, 0]);
      nodes = [...keep.map(k => nodes[k]), u];
    }
    if (nodes.length === 2) { const d = D[0][1]; nodes[0].length = d / 2; nodes[1].length = d / 2; return { name: '', children: nodes, length: 0 }; }
    return nodes[0];
  }
  function upgma(names, D0) {
    let cl = names.map(n => ({ node: { name: n, children: [], length: 0 }, size: 1, h: 0 }));
    let D = D0.map(r => Array.from(r));
    while (cl.length > 1) {
      let bi = 0, bj = 1, bd = Infinity;
      for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) if (D[i][j] < bd) { bd = D[i][j]; bi = i; bj = j; }
      const h = bd / 2, a = cl[bi], b = cl[bj];
      a.node.length = Math.max(0, h - a.h); b.node.length = Math.max(0, h - b.h);
      const nc = { node: { name: '', children: [a.node, b.node], length: 0 }, size: a.size + b.size, h };
      const keep = [...cl.keys()].filter(k => k !== bi && k !== bj);
      const nr = keep.map(k => (D[bi][k] * a.size + D[bj][k] * b.size) / (a.size + b.size));
      D = keep.map((x, i) => [...keep.map(y => D[x][y]), nr[i]]); D.push([...nr, 0]);
      cl = [...keep.map(k => cl[k]), nc];
    }
    return cl[0].node;
  }
  function toNewick(t) {
    const f = n => (n.children.length
      ? '(' + n.children.map(f).join(',') + ')' + (n.support != null ? String(Math.round(n.support)) : '')
      : n.name.replace(/[\s(),:;]/g, '_')) + (n.length != null ? ':' + n.length.toFixed(5) : '');
    return f(t) + ';';
  }
  function parseNewick(s) {
    let i = 0; s = s.trim();
    function node() {
      const n = { name: '', children: [], length: 0 };
      if (s[i] === '(') { i++; n.children.push(node()); while (s[i] === ',') { i++; n.children.push(node()); } i++; }
      let nm = ''; while (i < s.length && !',():;'.includes(s[i])) nm += s[i++];
      nm = nm.trim();
      if (n.children.length && /^\d+(\.\d+)?$/.test(nm)) { n.support = parseFloat(nm); n.name = ''; }
      else n.name = nm.replace(/_/g, ' ');
      if (s[i] === ':') { i++; let l = ''; while (i < s.length && !',();'.includes(s[i])) l += s[i++]; n.length = parseFloat(l) || 0; }
      return n;
    }
    return node();
  }
  function leaves(t) { return t.children.length ? t.children.flatMap(leaves) : [t]; }

  // ---------- restriction enzymes ----------
  // name, recognition site, top-strand cut, bottom-strand cut — both offsets measured from
  // the start of the site, so cut3 > cut is a 5' overhang, cut3 < cut a 3' one, equal blunt.
  // Type IIS enzymes cut past their site, which is why their offsets exceed the site length.
  const ENZYMES = [
    ['AatII', 'GACGTC', 5, 1], ['AflII', 'CTTAAG', 1, 5], ['AgeI', 'ACCGGT', 1, 5], ['ApaI', 'GGGCCC', 5, 1],
    ['AscI', 'GGCGCGCC', 2, 6], ['AvrII', 'CCTAGG', 1, 5], ['BamHI', 'GGATCC', 1, 5], ['BclI', 'TGATCA', 1, 5],
    ['BglII', 'AGATCT', 1, 5], ['BspEI', 'TCCGGA', 1, 5], ['BsrGI', 'TGTACA', 1, 5], ['BstBI', 'TTCGAA', 2, 4],
    ['ClaI', 'ATCGAT', 2, 4], ['DpnII', 'GATC', 0, 4], ['EagI', 'CGGCCG', 1, 5], ['EcoRI', 'GAATTC', 1, 5],
    ['EcoRV', 'GATATC', 3, 3], ['FseI', 'GGCCGGCC', 6, 2], ['HaeIII', 'GGCC', 2, 2], ['HindIII', 'AAGCTT', 1, 5],
    ['HpaI', 'GTTAAC', 3, 3], ['KpnI', 'GGTACC', 5, 1], ['MfeI', 'CAATTG', 1, 5], ['MluI', 'ACGCGT', 1, 5],
    ['MspI', 'CCGG', 1, 3], ['NaeI', 'GCCGGC', 3, 3], ['NcoI', 'CCATGG', 1, 5], ['NdeI', 'CATATG', 2, 4],
    ['NheI', 'GCTAGC', 1, 5], ['NotI', 'GCGGCCGC', 2, 6], ['NruI', 'TCGCGA', 3, 3], ['NsiI', 'ATGCAT', 5, 1],
    ['PacI', 'TTAATTAA', 5, 3], ['PstI', 'CTGCAG', 5, 1], ['PvuI', 'CGATCG', 4, 2], ['PvuII', 'CAGCTG', 3, 3],
    ['SacI', 'GAGCTC', 5, 1], ['SacII', 'CCGCGG', 4, 2], ['SalI', 'GTCGAC', 1, 5], ['SbfI', 'CCTGCAGG', 6, 2],
    ['ScaI', 'AGTACT', 3, 3], ['SmaI', 'CCCGGG', 3, 3], ['SnaBI', 'TACGTA', 3, 3], ['SpeI', 'ACTAGT', 1, 5],
    ['SphI', 'GCATGC', 5, 1], ['StuI', 'AGGCCT', 3, 3], ['SwaI', 'ATTTAAAT', 4, 4], ['TaqI', 'TCGA', 1, 3],
    ['XbaI', 'TCTAGA', 1, 5], ['XhoI', 'CTCGAG', 1, 5], ['XmaI', 'CCCGGG', 1, 5],
    ['BbsI', 'GAAGAC', 8, 12], ['BsaI', 'GGTCTC', 7, 11], ['BsmBI', 'CGTCTC', 7, 11], ['SapI', 'GCTCTTC', 8, 11],
  ].map(([name, site, cut, cut3]) => ({ name, site, cut, cut3, iis: cut >= site.length, palindromic: site === site.split('').reverse().map(c => COMP[c]).join('') }));
  function findSites(seq, circular, enzymes = ENZYMES) {
    const s = ungap(seq).toUpperCase(), L = s.length, res = [];
    if (!L) return res;
    for (const e of enzymes) {
      const reach = Math.max(e.site.length, e.cut3, e.cut) + 1;
      for (const strand of (e.palindromic ? [1] : [1, -1])) {
        const pat = strand > 0 ? e.site : revcomp(e.site), m = pat.length;
        const ext = circular ? s + s.slice(0, Math.min(L, reach)) : s;
        let i = ext.indexOf(pat);
        while (i >= 0) {
          if (i < L) {
            const rawTop = strand > 0 ? i + e.cut : i + m - e.cut3;
            const rawBottom = strand > 0 ? i + e.cut3 : i + m - e.cut;
            const wrap = v => ((v % L) + L) % L;
            if (circular || (rawTop >= 0 && rawTop <= L && rawBottom >= 0 && rawBottom <= L)) {
              res.push({ enzyme: e.name, pos: i, strand, site: pat, top: wrap(rawTop), bottom: wrap(rawBottom), cut: wrap(rawTop), overhang: e.cut3 - e.cut, iis: !!e.iis });
            }
          }
          i = ext.indexOf(pat, i + 1);
        }
      }
    }
    return res.sort((a, b) => a.pos - b.pos);
  }
  function digest(seq, circular, enzymeNames) {
    const L = ungap(seq).length;
    const en = ENZYMES.filter(e => enzymeNames.includes(e.name));
    const cuts = [...new Set(findSites(seq, circular, en).map(s => s.cut))].sort((a, b) => a - b);
    if (!cuts.length) return { cuts, fragments: [{ start: 0, end: L, length: L }] };
    const fr = [];
    if (circular) { for (let i = 0; i < cuts.length; i++) { const a = cuts[i], b = cuts[(i + 1) % cuts.length]; const len = cuts.length === 1 ? L : (b - a + L) % L; fr.push({ start: a, end: b, length: len }); } }
    else { let prev = 0; for (const c of cuts) { if (c > prev) fr.push({ start: prev, end: c, length: c - prev }); prev = c; } if (L > prev) fr.push({ start: prev, end: L, length: L - prev }); }
    return { cuts, fragments: fr };
  }

  // ---------- ORFs, motifs, primers ----------
  function findORFs(seq, circular, minAA = 100, requireATG = true, codeId) {
    const s = ungap(seq).toUpperCase().replace(/U/g, 'T'), L = s.length, out = [], MAP = codeId ? codeMap(codeId) : CODE;
    for (const strand of [1, -1]) {
      const t = strand === 1 ? s : revcomp(s);
      for (let f = 0; f < 3; f++) {
        let start = -1;
        for (let i = f; i + 3 <= L; i += 3) {
          const cod = t.substr(i, 3), aa = MAP[cod];
          if (start < 0 && (!requireATG || cod === 'ATG') && aa !== '*') start = i;
          if (aa === '*' && start >= 0) {
            const len = (i - start) / 3;
            if (len >= minAA) { const a = start, b = i + 3; out.push(strand === 1 ? { start: a, end: b, strand } : { start: L - b, end: L - a, strand }); }
            start = -1;
          }
        }
      }
    }
    return out.sort((x, y) => x.start - y.start);
  }
  const IUPAC = { A: 'A', C: 'C', G: 'G', T: '[TU]', U: '[TU]', R: '[AG]', Y: '[CTU]', S: '[CG]', W: '[ATU]', K: '[GTU]', M: '[AC]', B: '[CGTU]', D: '[AGTU]', H: '[ACTU]', V: '[ACG]', N: '.' };
  function findMotif(seq, motif, opt = {}) {
    const s = seq.toUpperCase(), q = motif.toUpperCase().replace(/\s/g, ''); if (!q) return [];
    const out = [];
    const build = m => new RegExp(m.split('').map(c => (opt.protein ? c.replace(/[^A-Z*]/g, '\\$&') : IUPAC[c] || c.replace(/[^A-Z]/g, '\\$&'))).join(''), 'g');
    const scan = (re, strand) => { let m; re.lastIndex = 0; while ((m = re.exec(s))) { out.push({ start: m.index, end: m.index + m[0].length, strand }); re.lastIndex = m.index + 1; } };
    if (opt.mismatches) {
      const k = opt.mismatches, test = (pat, strand) => { for (let i = 0; i + pat.length <= s.length; i++) { let mm = 0; for (let j = 0; j < pat.length && mm <= k; j++) if (s[i + j] !== pat[j] && pat[j] !== 'N') mm++; if (mm <= k) out.push({ start: i, end: i + pat.length, strand, mismatches: mm }); } };
      test(q, 1); if (opt.bothStrands && !opt.protein) test(revcomp(q), -1);
    } else { scan(build(q), 1); if (opt.bothStrands && !opt.protein) { const rc = revcomp(q); if (rc !== q) scan(build(rc), -1); } }
    return out.sort((a, b) => a.start - b.start);
  }
  function selfComp3(p) { // max consecutive complementarity of 3' end against the primer itself
    const rc = revcomp(p), tail = p.slice(-6); let best = 0;
    for (let k = 6; k >= 3; k--) if (rc.includes(tail.slice(-k))) { best = k; break; }
    return best;
  }
  function primerScore(p, opt) {
    const t = tm(p), g = gc(p) * 100; let pen = Math.abs(t - opt.tmOpt);
    if (g < opt.gcMin) pen += (opt.gcMin - g) / 2; if (g > opt.gcMax) pen += (g - opt.gcMax) / 2;
    const end = p.slice(-5).replace(/[AT]/g, '').length; if (end < 1 || end > 3) pen += 2; if (!/[GC]$/.test(p)) pen += 1;
    if (/(A{5,}|C{5,}|G{5,}|T{5,})/.test(p)) pen += 3;
    pen += selfComp3(p);
    return { tm: t, gc: g, pen };
  }
  function designPrimers(seq, opt) {
    const s = ungap(seq).toUpperCase(); const L = s.length;
    opt = { lenMin: 18, lenMax: 25, tmMin: 52, tmMax: 65, tmOpt: 60, gcMin: 40, gcMax: 60, prodMin: 200, prodMax: 1000, targetStart: 0, targetEnd: L, ...opt };
    const fw = [], rv = [];
    const fLo = Math.max(0, opt.targetEnd - opt.prodMax), fHi = Math.min(opt.targetStart, L - opt.lenMin);
    for (let i = fLo; i <= fHi; i++) for (let len = opt.lenMin; len <= opt.lenMax && i + len <= L; len++) {
      const p = s.substr(i, len); if (/[^ACGT]/.test(p)) continue; const sc = primerScore(p, opt); if (sc.tm < opt.tmMin || sc.tm > opt.tmMax) continue; fw.push({ start: i, end: i + len, seq: p, ...sc });
    }
    const rLo = Math.max(opt.targetEnd, opt.lenMin), rHi = Math.min(L, opt.targetStart + opt.prodMax);
    for (let e = rLo; e <= rHi; e++) for (let len = opt.lenMin; len <= opt.lenMax && e - len >= 0; len++) {
      const p = revcomp(s.slice(e - len, e)); if (/[^ACGT]/.test(p)) continue; const sc = primerScore(p, opt); if (sc.tm < opt.tmMin || sc.tm > opt.tmMax) continue; rv.push({ start: e - len, end: e, seq: p, ...sc });
    }
    fw.sort((a, b) => a.pen - b.pen); rv.sort((a, b) => a.pen - b.pen);
    const pairs = [];
    for (const f of fw.slice(0, 80)) for (const r of rv.slice(0, 80)) {
      const prod = r.end - f.start; if (prod < opt.prodMin || prod > opt.prodMax) continue;
      const dTm = Math.abs(f.tm - r.tm); pairs.push({ f, r, product: prod, pen: f.pen + r.pen + dTm * 0.8 });
    }
    pairs.sort((a, b) => a.pen - b.pen);
    const uniq = []; for (const p of pairs) { if (uniq.some(u => Math.abs(u.f.start - p.f.start) < 4 && Math.abs(u.r.end - p.r.end) < 4)) continue; uniq.push(p); if (uniq.length >= 5) break; }
    return uniq;
  }

  // ---------- local similarity search ----------
  function similaritySearch(query, targets, opt = {}) {
    const k = opt.k || 11, hits = [];
    const qU = ungap(query).toUpperCase();
    for (const t of targets) {
      const tS = ungap(t.seq).toUpperCase(); if (tS.length < k || qU.length < k) continue;
      const idx = kmerIndex(tS, k);
      const qr = revcomp(qU), df = bestDiagonal(idx, qU, k, 2), dr = bestDiagonal(idx, qr, k, 2);
      for (const [qs, strand, d] of [[qU, 1, df], [qr, -1, dr]]) {
        if (d.votes < 2 || d.votes < 0.5 * Math.max(df.votes, dr.votes)) continue;
        const pad = 50, ws = Math.max(0, d.diag - pad), we = Math.min(tS.length, d.diag + qs.length + pad);
        const al = align(qs, tS.slice(ws, we), { mode: 'local', band: 40 + qs.length * 0.015, diag: d.diag - ws });
        const len = al.alA.length; if (len < 20) continue;
        hits.push({ docId: t.docId, rowIndex: t.rowIndex, name: t.name, strand, score: al.score, identity: al.identity, alignLength: len, qStart: strand === 1 ? al.aStart : qU.length - al.aEnd, qEnd: strand === 1 ? al.aEnd : qU.length - al.aStart, tStart: ws + al.bStart, tEnd: ws + al.bEnd, coverage: (al.aEnd - al.aStart) / qU.length, alA: al.alA, alB: al.alB });
      }
    }
    // keep best strand per target
    const byT = new Map(); for (const h of hits) { const key = h.docId + ':' + h.rowIndex; if (!byT.has(key) || byT.get(key).score < h.score) byT.set(key, h); }
    return [...byT.values()].sort((a, b) => b.score - a.score);
  }

  // ---------- seeded random ----------
  function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ---------- NCBI translation tables ----------
  // Each string lists the 64 amino acids in TCAG × TCAG × TCAG order, the same order the
  // codon map above is built in, so a table swap is a straight character lookup.
  const CODE_TABLES = {
    1: ['Standard', 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG'],
    2: ['Vertebrate mitochondrial', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIMMTTTTNNKKSS**VVVVAAAADDEEGGGG'],
    3: ['Yeast mitochondrial', 'FFLLSSSSYY**CCWWTTTTPPPPHHQQRRRRIIMMTTTTNNKKSSRRVVVVAAAADDEEGGGG'],
    4: ['Mould / protozoan mitochondrial', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG'],
    5: ['Invertebrate mitochondrial', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIMMTTTTNNKKSSSSVVVVAAAADDEEGGGG'],
    6: ['Ciliate nuclear', 'FFLLSSSSYYQQCC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG'],
    9: ['Echinoderm / flatworm mitochondrial', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNNKSSSSVVVVAAAADDEEGGGG'],
    10: ['Euplotid nuclear', 'FFLLSSSSYY**CCCWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG'],
    11: ['Bacterial / archaeal / plastid', 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG'],
    12: ['Alternative yeast nuclear', 'FFLLSSSSYY**CC*WLLLSPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG'],
    13: ['Ascidian mitochondrial', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIMMTTTTNNKKSSGGVVVVAAAADDEEGGGG'],
    14: ['Alternative flatworm mitochondrial', 'FFLLSSSSYYY*CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNNKSSSSVVVVAAAADDEEGGGG'],
  };
  const codeCache = { 1: CODE };
  function codeMap(id) {
    id = +id || 1;
    if (codeCache[id]) return codeCache[id];
    const t = CODE_TABLES[id]; if (!t) return CODE;
    const m = {}; for (let i = 0; i < 64; i++) m[B[i >> 4] + B[(i >> 2) & 3] + B[i & 3]] = t[1][i];
    return (codeCache[id] = m);
  }
  const codeName = id => (CODE_TABLES[+id || 1] || CODE_TABLES[1])[0];
  const codeList = () => Object.keys(CODE_TABLES).map(k => [+k, `${k}. ${CODE_TABLES[k][0]}`]);

  // ---------- ABIF (.ab1) chromatograms ----------
  // Applied Biosystems' container format: a 28-byte directory entry at offset 6 points at an
  // array of further entries, each naming a tag. Payloads of four bytes or fewer sit inside
  // the entry itself rather than at the offset it carries.
  function parseAB1(buffer) {
    const dv = new DataView(buffer);
    const tag = o => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
    if (buffer.byteLength < 34 || tag(0) !== 'ABIF') throw new Error('This is not an ABIF (.ab1) chromatogram.');
    const entry = o => ({ pos: o, name: tag(o), num: dv.getInt32(o + 4), type: dv.getInt16(o + 8), size: dv.getInt16(o + 10), count: dv.getInt32(o + 12), bytes: dv.getInt32(o + 16), offset: dv.getInt32(o + 20) });
    const root = entry(6), dir = new Map();
    for (let i = 0; i < root.count; i++) { const o = root.offset + i * 28; if (o + 28 > buffer.byteLength) break; const e = entry(o); dir.set(e.name + e.num, e); }
    const at = e => (e.bytes <= 4 ? e.pos + 20 : e.offset);
    const nums = e => {
      const o = at(e), out = new Array(e.count);
      for (let i = 0; i < e.count; i++) {
        if (e.type === 1) out[i] = dv.getUint8(o + i);
        else if (e.type === 2) out[i] = dv.getInt8(o + i);
        else if (e.type === 3) out[i] = dv.getUint16(o + i * 2);
        else if (e.type === 4) out[i] = dv.getInt16(o + i * 2);
        else if (e.type === 5) out[i] = dv.getInt32(o + i * 4);
        else if (e.type === 7) out[i] = dv.getFloat32(o + i * 4);
        else if (e.type === 8) out[i] = dv.getFloat64(o + i * 8);
        else out[i] = dv.getUint8(o + i);
      }
      return out;
    };
    const str = e => {
      if (!e) return '';
      const o = at(e); let s = '', n = e.bytes, from = 0;
      if (e.type === 18) { n = dv.getUint8(o) + 1; from = 1; }        // Pascal string
      else if (e.type === 19) n = Math.max(0, e.bytes - 1);           // C string
      for (let i = from; i < n; i++) s += String.fromCharCode(dv.getUint8(o + i));
      return s;
    };
    const pick = (...keys) => { for (const k of keys) if (dir.has(k)) return dir.get(k); return null; };
    const order = (str(pick('FWO_1')) || 'GATC').toUpperCase().replace(/[^ACGT]/g, '') || 'GATC';
    const seq = str(pick('PBAS2', 'PBAS1')).replace(/[^A-Za-z]/g, '').toUpperCase();
    if (!seq) throw new Error('The chromatogram carries no base calls.');
    const peaks = (pick('PLOC2', 'PLOC1') ? nums(pick('PLOC2', 'PLOC1')) : []).map(Math.round);
    const quality = pick('PCON2', 'PCON1') ? nums(pick('PCON2', 'PCON1')).map(v => (v < 0 ? v + 256 : v)) : [];
    const traces = {};
    let any = false;
    for (const first of [9, 1]) {
      for (let i = 0; i < 4; i++) { const e = dir.get('DATA' + (first + i)); if (e && e.count > 1) { traces[order[i]] = nums(e); any = true; } }
      if (any) break;
    }
    if (!any) throw new Error('The chromatogram carries no trace data.');
    const name = (str(pick('SMPL1')) || '').trim();
    return { name, seq, quality, peaks, traces, order, molType: 'DNA', instrument: (str(pick('MODL1')) || '').trim(), runDate: (str(pick('RUND1')) || '').trim() };
  }
  const phredToSanger = q => q.map(v => String.fromCharCode(Math.min(93, Math.max(0, v)) + 33)).join('');

  // ---------- read trimming ----------
  // Mott-style sliding window: walk in from each end until the mean quality of `win` bases
  // clears the threshold, which trims the noisy run-in and the decaying tail of a Sanger read.
  function trimByQuality(quality, threshold = 20, win = 10) {
    const n = quality.length; if (!n) return { start: 0, end: 0 };
    const mean = i => { let s = 0, c = 0; for (let k = i; k < Math.min(n, i + win); k++) { s += quality[k]; c++; } return c ? s / c : 0; };
    let start = 0; while (start < n && mean(start) < threshold) start++;
    let end = n; while (end > start && mean(Math.max(start, end - win)) < threshold) end--;
    return { start, end: Math.max(start, end) };
  }

  // ---------- dot plot ----------
  // Rasterised straight into the pixel grid the view will draw, so a megabase comparison
  // costs one pass over the query rather than a full n × m matrix.
  function dotPlotGrid(a, b, word, cols, rows, bothStrands) {
    a = ungap(a).toUpperCase(); b = ungap(b).toUpperCase();
    const grid = new Uint8Array(cols * rows);
    if (a.length < word || b.length < word) return grid;
    const idx = kmerIndex(b, word);
    const sx = (cols - 1) / Math.max(1, a.length - 1), sy = (rows - 1) / Math.max(1, b.length - 1);
    const mark = (i, j, bit) => { const x = Math.round(i * sx), y = Math.round(j * sy); if (x >= 0 && x < cols && y >= 0 && y < rows) grid[y * cols + x] |= bit; };
    for (let i = 0; i + word <= a.length; i++) { const l = idx.get(a.substr(i, word)); if (l) for (const j of l) mark(i, j, 1); }
    if (bothStrands) {
      const ar = revcomp(a), n = a.length;
      for (let i = 0; i + word <= ar.length; i++) { const l = idx.get(ar.substr(i, word)); if (l) for (const j of l) mark(n - word - i, j, 2); }
    }
    return grid;
  }

  // ---------- protein properties ----------
  const KD = { A: 1.8, R: -4.5, N: -3.5, D: -3.5, C: 2.5, Q: -3.5, E: -3.5, G: -0.4, H: -3.2, I: 4.5, L: 3.8, K: -3.9, M: 1.9, F: 2.8, P: -1.6, S: -0.8, T: -0.7, W: -0.9, Y: -1.3, V: 4.2 };
  const PKA = { cTerm: 3.55, nTerm: 7.5, C: 9.0, D: 4.05, E: 4.45, H: 5.98, K: 10.0, R: 12.0, Y: 10.0 };
  function netCharge(counts, pH) {
    const pos = (pk, n) => n / (1 + Math.pow(10, pH - pk));
    const neg = (pk, n) => -n / (1 + Math.pow(10, pk - pH));
    return pos(PKA.nTerm, 1) + pos(PKA.K, counts.K || 0) + pos(PKA.R, counts.R || 0) + pos(PKA.H, counts.H || 0)
      + neg(PKA.cTerm, 1) + neg(PKA.D, counts.D || 0) + neg(PKA.E, counts.E || 0) + neg(PKA.C, counts.C || 0) + neg(PKA.Y, counts.Y || 0);
  }
  function proteinProps(seq) {
    const s = ungap(seq).toUpperCase().replace(/\*/g, '');
    const counts = {}; for (const c of s) counts[c] = (counts[c] || 0) + 1;
    const n = s.length || 1;
    let lo = 0, hi = 14, pI = 7;
    for (let i = 0; i < 60; i++) { pI = (lo + hi) / 2; if (netCharge(counts, pI) > 0) lo = pI; else hi = pI; }
    const W = counts.W || 0, Y = counts.Y || 0, C = counts.C || 0;
    let gravy = 0, known = 0;
    for (const c of s) if (KD[c] != null) { gravy += KD[c]; known++; }
    const molePct = r => ((counts[r] || 0) / n) * 100;
    return {
      length: s.length,
      weight: molWeight(s, 'Protein'),
      pI,
      counts,
      gravy: known ? gravy / known : 0,
      aromaticity: ((counts.F || 0) + W + Y) / n,
      aliphatic: molePct('A') + 2.9 * molePct('V') + 3.9 * (molePct('I') + molePct('L')),
      extinctionReduced: W * 5500 + Y * 1490,
      extinctionCystine: W * 5500 + Y * 1490 + Math.floor(C / 2) * 125,
      chargeAt7: netCharge(counts, 7),
      charged: ((counts.D || 0) + (counts.E || 0) + (counts.K || 0) + (counts.R || 0) + (counts.H || 0)) / n,
    };
  }
  function hydropathy(seq, win = 9) {
    const s = ungap(seq).toUpperCase(), half = Math.floor(win / 2), out = new Float32Array(s.length);
    for (let i = 0; i < s.length; i++) {
      let sum = 0, c = 0;
      for (let k = Math.max(0, i - half); k <= Math.min(s.length - 1, i + half); k++) { const v = KD[s[k]]; if (v != null) { sum += v; c++; } }
      out[i] = c ? sum / c : 0;
    }
    return out;
  }
  function chargeCurve(seq, steps = 140) {
    const counts = {}; for (const c of ungap(seq).toUpperCase()) counts[c] = (counts[c] || 0) + 1;
    const out = [];
    for (let i = 0; i <= steps; i++) { const pH = (i / steps) * 14; out.push([pH, netCharge(counts, pH)]); }
    return out;
  }

  // ---------- codon usage ----------
  function codonUsage(seq, frame = 0, codeId = 1) {
    const s = ungap(seq).toUpperCase().replace(/U/g, 'T'), map = codeMap(codeId), counts = {}, byAA = {};
    let total = 0;
    for (let i = frame; i + 3 <= s.length; i += 3) {
      const c = s.substr(i, 3); if (!map[c]) continue;
      counts[c] = (counts[c] || 0) + 1; total++;
      (byAA[map[c]] = byAA[map[c]] || []).push(c);
    }
    const syn = {}; for (const c in map) (syn[map[c]] = syn[map[c]] || []).push(c);
    const rows = [];
    for (const c in map) {
      const aa = map[c], group = syn[aa];
      let groupTotal = 0; for (const g of group) groupTotal += counts[g] || 0;
      const count = counts[c] || 0;
      rows.push({ codon: c, aa, count, fraction: groupTotal ? count / groupTotal : 0, per1000: total ? (count / total) * 1000 : 0, rscu: groupTotal ? (count * group.length) / groupTotal : 0 });
    }
    rows.sort((x, y) => (x.aa === y.aa ? x.codon.localeCompare(y.codon) : x.aa.localeCompare(y.aa)));
    return { rows, total };
  }

  // ---------- PCR and assembly ----------
  function bindSites(template, primer, circular, maxMismatch, anchor = 5) {
    const t = circular ? template + template.slice(0, primer.length) : template;
    const L = template.length, out = [];
    for (const [p, strand] of [[primer, 1], [revcomp(primer), -1]]) {
      for (let i = 0; i + p.length <= t.length; i++) {
        let mm = 0, bad = false;
        for (let k = p.length - 1; k >= 0; k--) {
          if (t[i + k] !== p[k]) { mm++; if (mm > maxMismatch || (strand > 0 ? k >= p.length - anchor : k < anchor)) { bad = true; break; } }
        }
        if (!bad && i < L) out.push({ start: i, end: i + p.length, strand, mismatches: mm });
      }
    }
    return out;
  }
  function simulatePCR(template, fwd, rev, opt = {}) {
    const t = ungap(template).toUpperCase(), f = ungap(fwd).toUpperCase(), r = ungap(rev).toUpperCase();
    const circular = !!opt.circular, maxLen = opt.maxLength || 20000, mm = opt.mismatches ?? 0;
    const fs = bindSites(t, f, circular, mm).filter(s => s.strand > 0);
    const rs = bindSites(t, r, circular, mm).filter(s => s.strand < 0);
    const products = [];
    for (const a of fs) for (const b of rs) {
      let len = b.end - a.start;
      if (len <= 0 && circular) len += t.length;
      if (len <= 0 || len > maxLen) continue;
      const seq = len <= t.length - a.start ? t.slice(a.start, a.start + len) : t.slice(a.start) + t.slice(0, len - (t.length - a.start));
      products.push({ start: a.start, end: (a.start + len) % t.length || t.length, length: len, seq: f + seq.slice(f.length, len - r.length) + revcomp(r), fwdSite: a, revSite: b, tm: Math.min(tm(f), tm(r)) });
    }
    products.sort((x, y) => x.length - y.length);
    return { products, forwardSites: fs.length, reverseSites: rs.length };
  }
  function assembleFragments(frags, opt = {}) {
    const min = opt.minOverlap || 20, circular = !!opt.circular;
    const pool = frags.map(f => ({ name: f.name, seq: ungap(f.seq).toUpperCase() }));
    if (!pool.length) throw new Error('Select at least two fragments.');
    const overlap = (a, b) => { const max = Math.min(a.length, b.length, opt.maxOverlap || 120); for (let n = max; n >= min; n--) if (a.slice(-n) === b.slice(0, n)) return n; return 0; };
    const used = new Set([0]);
    let seq = pool[0].seq;
    const order = [{ name: pool[0].name, start: 0, end: seq.length }];
    let grew = true;
    while (grew && used.size < pool.length) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        if (used.has(i)) continue;
        for (const cand of [pool[i].seq, revcomp(pool[i].seq)]) {
          const n = overlap(seq, cand);
          if (n) { const from = seq.length - n; seq += cand.slice(n); order.push({ name: pool[i].name, start: from, end: seq.length }); used.add(i); grew = true; break; }
        }
        if (grew) break;
      }
    }
    const missing = pool.filter((_, i) => !used.has(i)).map(p => p.name);
    let closed = 0;
    if (circular) { closed = overlap(seq, seq); if (closed) seq = seq.slice(0, seq.length - closed); }
    return { seq, order, missing, circular: circular && closed > 0, closingOverlap: closed };
  }

  // ---------- sequence logo ----------
  // Schneider information content, with the small-sample correction that keeps shallow
  // alignments from reading as more conserved than they are.
  function columnLogo(rows, ncols, protein) {
    const alphabet = protein ? 20 : 4, maxBits = Math.log2(alphabet);
    const { cnt } = columnCounts(rows, ncols);
    const out = [];
    for (let c = 0; c < ncols; c++) {
      const o = cnt[c]; let n = 0;
      for (const k in o) if (k !== '-' && k !== ' ' && k !== 'N') n += o[k];
      if (!n) { out.push({ bits: 0, stack: [] }); continue; }
      let H = 0;
      for (const k in o) { if (k === '-' || k === ' ' || k === 'N') continue; const p = o[k] / n; if (p > 0) H -= p * Math.log2(p); }
      const correction = (alphabet - 1) / (2 * Math.LN2 * n);
      const bits = Math.max(0, maxBits - (H + correction));
      const stack = [];
      for (const k in o) { if (k === '-' || k === ' ' || k === 'N') continue; stack.push({ res: k, h: (o[k] / n) * bits, freq: o[k] / n }); }
      stack.sort((a, b) => a.h - b.h);
      out.push({ bits, stack, depth: n });
    }
    return { columns: out, maxBits };
  }

  // ---------- composition ----------
  function composition(seq, protein) {
    const s = ungap(seq).toUpperCase(), counts = {};
    for (const c of s) counts[c] = (counts[c] || 0) + 1;
    const rows = Object.entries(counts).map(([res, n]) => ({ res, n, pct: n / (s.length || 1) }));
    rows.sort((a, b) => b.n - a.n);
    return { rows, length: s.length, protein: !!protein };
  }

  // ---------- variant calling over a contig ----------
  // Every column where the reads disagree with the reference, with the depth behind each
  // allele. Low-depth columns are dropped rather than reported as weak evidence.
  function callVariants(rows, ncols, refRow, opt = {}) {
    const minDepth = opt.minDepth ?? 2, minFreq = opt.minFreq ?? 0.2;
    const sub = rows.filter(r => r !== refRow);
    const { cnt } = columnCounts(sub, ncols);
    const out = [];
    for (let c = 0; c < ncols; c++) {
      const o = cnt[c]; let depth = 0;
      for (const k in o) if (k !== ' ') depth += o[k];
      if (depth < minDepth) continue;
      const k0 = c - (refRow ? refRow.start : 0);
      const ref = refRow && k0 >= 0 && k0 < refRow.seq.length ? refRow.seq[k0].toUpperCase() : '-';
      for (const alt in o) {
        if (alt === ' ' || alt === 'N' || alt === ref) continue;
        const freq = o[alt] / depth;
        if (freq < minFreq) continue;
        out.push({ col: c, ref, alt, count: o[alt], depth, freq, type: ref === '-' ? 'insertion' : alt === '-' ? 'deletion' : 'substitution' });
      }
    }
    return out;
  }
  // Does a substitution change the protein? Reads the codon out of the enclosing CDS,
  // flipping to the coding strand first when the feature runs the other way.
  function codingEffect(refSeq, ann, pos, alt, codeId) {
    if (!ann || (ann.type !== 'CDS' && ann.type !== 'gene') || pos < ann.start || pos >= ann.end) return null;
    let cds = refSeq.slice(ann.start, ann.end), p = pos - ann.start, a = alt.toUpperCase();
    if (ann.strand < 0) { cds = revcomp(cds); p = cds.length - 1 - p; a = COMP[a] || a; }
    const ci = Math.floor(p / 3), k = p % 3, codon = cds.substr(ci * 3, 3);
    if (codon.length < 3) return null;
    const mutant = codon.slice(0, k) + a + codon.slice(k + 1), map = codeMap(codeId);
    const from = map[codon] || 'X', to = map[mutant] || 'X';
    return { residue: ci + 1, codon, mutant, from, to, synonymous: from === to, nonsense: to === '*' && from !== '*', label: `${from}${ci + 1}${to}` };
  }

  // ---------- tree rooting, ordering and bootstrap ----------
  function treeGraph(t) {
    const nodes = [], adj = [];
    const walk = (n, parent, len) => {
      const id = nodes.length;
      nodes.push({ name: n.name, leaf: !n.children.length, support: n.support });
      adj.push([]);
      if (parent != null) { adj[parent].push({ to: id, len }); adj[id].push({ to: parent, len }); }
      n.children.forEach(c => walk(c, id, c.length || 0));
      return id;
    };
    walk(t, null, 0);
    return { nodes, adj };
  }
  function farthestLeaf(adj, nodes, from) {
    const dist = new Float64Array(nodes.length).fill(-1), prev = new Int32Array(nodes.length).fill(-1);
    const stack = [from]; dist[from] = 0;
    while (stack.length) { const u = stack.pop(); for (const { to, len } of adj[u]) if (dist[to] < 0) { dist[to] = dist[u] + len; prev[to] = u; stack.push(to); } }
    let best = from; for (let i = 0; i < nodes.length; i++) if (nodes[i].leaf && dist[i] > dist[best]) best = i;
    return { best, dist, prev };
  }
  function rerootTree(tree, mode, outgroup) {
    const { nodes, adj } = treeGraph(tree);
    let anchor, other, pos;
    if (mode === 'outgroup') {
      anchor = nodes.findIndex(n => n.leaf && n.name === outgroup);
      if (anchor < 0) throw new Error(`“${outgroup}” is not a tip of this tree.`);
      const e = adj[anchor][0]; other = e.to; pos = e.len / 2;
    } else {
      const a = farthestLeaf(adj, nodes, 0).best;
      const { best: b, dist, prev } = farthestLeaf(adj, nodes, a);
      const half = dist[b] / 2;
      let cur = b;
      while (cur !== a && prev[cur] >= 0) {
        const p = prev[cur];
        if (dist[cur] >= half && dist[p] <= half) { anchor = cur; other = p; pos = dist[cur] - half; break; }
        cur = p;
      }
      if (anchor == null) return tree;
    }
    const edgeLen = adj[anchor].find(e => e.to === other).len;
    const build = (u, from, len) => {
      if (nodes[u].leaf) return { name: nodes[u].name, children: [], length: len };
      const kids = [];
      for (const e of adj[u]) if (e.to !== from) kids.push(build(e.to, u, e.len));
      if (kids.length === 1) { kids[0].length = (kids[0].length || 0) + len; return kids[0]; }
      return { name: '', children: kids, length: len, support: nodes[u].support };
    };
    return { name: '', children: [build(anchor, other, pos), build(other, anchor, Math.max(0, edgeLen - pos))], length: 0 };
  }
  function ladderize(tree, ascending = true) {
    const size = n => (n._size != null ? n._size : (n._size = n.children.length ? n.children.reduce((s, c) => s + size(c), 0) : 1));
    const walk = n => { n.children.forEach(walk); n.children.sort((a, b) => (ascending ? size(a) - size(b) : size(b) - size(a))); delete n._size; };
    walk(tree); return tree;
  }
  function splitsOf(tree, index, n) {
    const out = new Set();
    const walk = node => {
      const mask = new Uint8Array(n);
      if (!node.children.length) { const i = index.get(node.name); if (i != null) mask[i] = 1; return mask; }
      for (const c of node.children) { const m = walk(c); for (let i = 0; i < n; i++) mask[i] |= m[i]; }
      let size = 0; for (let i = 0; i < n; i++) size += mask[i];
      if (size > 1 && size < n) out.add(canonicalSplit(mask, n));
      return mask;
    };
    walk(tree);
    return out;
  }
  function canonicalSplit(mask, n) {
    let a = '', b = '';
    for (let i = 0; i < n; i++) { a += mask[i] ? '1' : '0'; b += mask[i] ? '0' : '1'; }
    return a < b ? a : b;
  }
  // Non-parametric bootstrap: resample alignment columns with replacement, rebuild the tree
  // each time, and score each clade of the original tree by how often it reappears.
  function bootstrapTree(rows, opt = {}) {
    const reps = Math.max(10, Math.min(1000, opt.replicates || 100));
    const method = opt.method || 'nj', model = opt.model || 'JC69';
    const names = rows.map(r => r.name), n = names.length;
    if (n < 4) throw new Error('Bootstrap support needs at least four sequences.');
    const build = rs => (method === 'nj' ? neighborJoining(names, distanceMatrix(rs, model)) : upgma(names, distanceMatrix(rs, model)));
    const base = build(rows);
    const index = new Map(names.map((x, i) => [x, i]));
    const ncols = Math.max(...rows.map(r => r.seq.length));
    const rand = rng(opt.seed || 20260101);
    const tally = new Map();
    for (let r = 0; r < reps; r++) {
      const pickCols = new Int32Array(ncols);
      for (let c = 0; c < ncols; c++) pickCols[c] = Math.floor(rand() * ncols);
      const resampled = rows.map(x => { const out = new Array(ncols); for (let c = 0; c < ncols; c++) out[c] = x.seq[pickCols[c]] || '-'; return { name: x.name, seq: out.join('') }; });
      for (const k of splitsOf(build(resampled), index, n)) tally.set(k, (tally.get(k) || 0) + 1);
    }
    const label = node => {
      const mask = new Uint8Array(n);
      if (!node.children.length) { const i = index.get(node.name); if (i != null) mask[i] = 1; return mask; }
      for (const c of node.children) { const m = label(c); for (let i = 0; i < n; i++) mask[i] |= m[i]; }
      let size = 0; for (let i = 0; i < n; i++) size += mask[i];
      if (size > 1 && size < n) node.support = Math.round(((tally.get(canonicalSplit(mask, n)) || 0) / reps) * 100);
      return mask;
    };
    label(base);
    return { tree: base, replicates: reps };
  }

  // ---------- restriction fragments with real ends ----------
  function endOf(seq, top, bottom, side, L) {
    const lo = Math.min(top, bottom), hi = Math.max(top, bottom);
    const ov = hi > lo ? seq.slice(lo, hi) : '';
    const kind = bottom === top ? 'blunt' : bottom > top ? "5'" : "3'";
    return { kind, ov, side };
  }
  function digestEnds(seq, circular, enzymeNames) {
    const s = ungap(seq).toUpperCase(), L = s.length;
    const chosen = ENZYMES.filter(e => enzymeNames.includes(e.name));
    const sites = findSites(s, circular, chosen).filter(x => x.top !== x.bottom || true);
    const cuts = [];
    const seen = new Set();
    for (const x of sites) { const k = x.top + ':' + x.bottom; if (seen.has(k)) continue; seen.add(k); cuts.push({ top: x.top, bottom: x.bottom, enzyme: x.enzyme }); }
    cuts.sort((a, b) => a.top - b.top);
    if (!cuts.length) return { cuts, fragments: [{ seq: s, start: 0, end: L, length: L, left: { kind: 'blunt', ov: '', side: 'left' }, right: { kind: 'blunt', ov: '', side: 'right' }, leftEnzyme: null, rightEnzyme: null }] };
    const frags = [];
    const make = (a, b) => {
      const start = a ? a.top : 0, end = b ? b.top : L;
      let body;
      if (end >= start) body = s.slice(start, end); else body = s.slice(start) + s.slice(0, end);
      frags.push({
        seq: body, start, end, length: body.length,
        left: a ? endOf(s, a.top, a.bottom, 'left', L) : { kind: 'blunt', ov: '', side: 'left' },
        right: b ? endOf(s, b.top, b.bottom, 'right', L) : { kind: 'blunt', ov: '', side: 'right' },
        leftEnzyme: a ? a.enzyme : null, rightEnzyme: b ? b.enzyme : null,
      });
    };
    if (circular) { for (let i = 0; i < cuts.length; i++) make(cuts[i], cuts[(i + 1) % cuts.length]); }
    else { make(null, cuts[0]); for (let i = 0; i < cuts.length - 1; i++) make(cuts[i], cuts[i + 1]); make(cuts[cuts.length - 1], null); }
    return { cuts, fragments: frags.filter(f => f.length > 0) };
  }
  const flipFragment = f => ({
    ...f, seq: revcomp(f.seq), flipped: !f.flipped,
    left: { ...f.right, ov: revcomp(f.right.ov), side: 'left' },
    right: { ...f.left, ov: revcomp(f.left.ov), side: 'right' },
    leftEnzyme: f.rightEnzyme, rightEnzyme: f.leftEnzyme,
  });
  // Two ends anneal when they carry the same single-stranded sequence in top-strand
  // coordinates and the same chemistry; blunt ends join to any other blunt end.
  const endsJoin = (right, left) => (right.kind === 'blunt' && left.kind === 'blunt') || (right.kind === left.kind && right.ov.length > 0 && right.ov === left.ov);
  function ligate(vectorFrag, insertFrag) {
    for (const ins of [insertFrag, flipFragment(insertFrag)]) {
      if (!endsJoin(vectorFrag.right, ins.left) || !endsJoin(ins.right, vectorFrag.left)) continue;
      const joint = vectorFrag.right.kind === 'blunt' ? '' : vectorFrag.right.ov;
      const closing = ins.right.kind === 'blunt' ? '' : ins.right.ov;
      return {
        seq: vectorFrag.seq + joint + ins.seq + closing,
        circular: true, flipped: !!ins.flipped,
        vectorLength: vectorFrag.seq.length, insertStart: vectorFrag.seq.length + joint.length, insertLength: ins.seq.length,
        junctions: [vectorFrag.rightEnzyme, ins.rightEnzyme],
      };
    }
    return null;
  }

  // ---------- primer secondary structure ----------
  // Counts the longest run of consecutive complementary bases when a primer is slid against
  // another sequence, and flags runs that involve the 3' end, where they stall extension.
  function duplexRun(a, b) {
    const rb = revcomp(b.toUpperCase()), A = a.toUpperCase();
    let best = { run: 0, offset: 0, at3: false };
    for (let off = -(rb.length - 1); off < A.length; off++) {
      let run = 0, bestRun = 0, bestEnd = -1;
      for (let i = 0; i < A.length; i++) {
        const j = i - off;
        if (j < 0 || j >= rb.length) { run = 0; continue; }
        if (A[i] === rb[j]) { run++; if (run > bestRun) { bestRun = run; bestEnd = i; } } else run = 0;
      }
      if (bestRun > best.run) best = { run: bestRun, offset: off, at3: bestEnd >= A.length - 4 };
    }
    return best;
  }
  function hairpin(primer) {
    const p = primer.toUpperCase(), n = p.length;
    let best = { stem: 0, loop: 0, at3: false };
    for (let i = 0; i < n - 6; i++) {
      for (let j = i + 4; j < n; j++) {
        let stem = 0;
        while (i - stem >= 0 && j + stem < n && p[i - stem] === COMP[p[j + stem]]) stem++;
        const loop = j - i - 1;
        if (stem >= 3 && loop >= 3 && stem > best.stem) best = { stem, loop, at3: j + stem >= n - 3 };
      }
    }
    return best;
  }
  function primerWarnings(p, partner) {
    const w = [], self = duplexRun(p, p), hp = hairpin(p);
    if (self.run >= 5) w.push({ level: self.at3 || self.run >= 7 ? 'bad' : 'warn', text: `self-dimer ${self.run} bp${self.at3 ? " at the 3′ end" : ''}` });
    if (hp.stem >= 4) w.push({ level: hp.at3 || hp.stem >= 6 ? 'bad' : 'warn', text: `hairpin stem ${hp.stem} bp, loop ${hp.loop}` });
    if (partner) { const x = duplexRun(p, partner); if (x.run >= 5) w.push({ level: x.at3 || x.run >= 7 ? 'bad' : 'warn', text: `cross-dimer ${x.run} bp${x.at3 ? " at the 3′ end" : ''}` }); }
    const runs = p.toUpperCase().match(/(A{4,}|C{4,}|G{4,}|T{4,})/);
    if (runs) w.push({ level: runs[0].length >= 5 ? 'bad' : 'warn', text: `run of ${runs[0].length} ${runs[0][0]}` });
    return w;
  }

  // ---------- extra export formats ----------
  function alignmentRows(d) {
    return (d.rows || d.seqs).map(r => ({ name: r.name, seq: d.ncols ? ('-'.repeat(r.start || 0) + r.seq).padEnd(d.ncols, '-').replace(/ /g, '-') : r.seq }));
  }
  function toClustal(rows) {
    const w = 60, len = Math.max(...rows.map(r => r.seq.length));
    const pad = Math.min(30, Math.max(10, ...rows.map(r => r.name.length)) + 2);
    let o = 'CLUSTAL W (1.83) multiple sequence alignment\n\n';
    for (let i = 0; i < len; i += w) {
      for (const r of rows) o += r.name.replace(/\s+/g, '_').slice(0, pad - 2).padEnd(pad) + r.seq.slice(i, i + w) + '\n';
      let stars = '';
      for (let c = i; c < Math.min(len, i + w); c++) { const set = new Set(rows.map(r => r.seq[c])); stars += set.size === 1 && !set.has('-') ? '*' : ' '; }
      o += ' '.repeat(pad) + stars + '\n\n';
    }
    return o;
  }
  function toPhylip(rows) {
    const len = Math.max(...rows.map(r => r.seq.length));
    let o = ` ${rows.length} ${len}\n`;
    for (const r of rows) o += r.name.replace(/[\s:,();]/g, '_').slice(0, 10).padEnd(10) + ' ' + r.seq.padEnd(len, '-') + '\n';
    return o;
  }
  function toNexus(rows, molType) {
    const len = Math.max(...rows.map(r => r.seq.length));
    const pad = Math.max(...rows.map(r => r.name.length)) + 2;
    let o = `#NEXUS\n\nBEGIN DATA;\n  DIMENSIONS NTAX=${rows.length} NCHAR=${len};\n  FORMAT DATATYPE=${molType === 'Protein' ? 'PROTEIN' : 'DNA'} MISSING=? GAP=-;\n  MATRIX\n`;
    for (const r of rows) o += '    ' + r.name.replace(/[\s:,();]/g, '_').padEnd(pad) + r.seq.padEnd(len, '-') + '\n';
    return o + '  ;\nEND;\n';
  }
  function toGFF3(name, length, annotations) {
    let o = `##gff-version 3\n##sequence-region ${name.replace(/\s+/g, '_')} 1 ${length}\n`;
    (annotations || []).forEach((a, i) => {
      const attrs = [`ID=feature${i + 1}`, `Name=${String(a.name).replace(/[;=,]/g, '_')}`];
      for (const [k, v] of Object.entries(a.qualifiers || {})) if (v) attrs.push(`${k}=${String(v).replace(/[;=,\n]/g, ' ')}`);
      o += [name.replace(/\s+/g, '_'), 'HelixWorkbench', a.type || 'misc_feature', a.start + 1, a.end, '.', a.strand < 0 ? '-' : a.strand > 0 ? '+' : '.', '.', attrs.join(';')].join('\t') + '\n';
    });
    return o;
  }
  function toBED(name, annotations) {
    return (annotations || []).map(a => [name.replace(/\s+/g, '_'), a.start, a.end, String(a.name).replace(/\s+/g, '_'), 0, a.strand < 0 ? '-' : '+'].join('\t')).join('\n') + '\n';
  }
  function parseGFF(text) {
    const out = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line || line[0] === '#') continue;
      const f = line.split('\t');
      if (f.length < 8) continue;
      const start = parseInt(f[3], 10), end = parseInt(f[4], 10);
      if (!(start >= 1) || !(end >= start)) continue;
      const attrs = {};
      (f[8] || '').split(';').forEach(kv => { const i = kv.indexOf('='); if (i > 0) attrs[kv.slice(0, i).trim()] = decodeURIComponent(kv.slice(i + 1).trim()); });
      out.push({ seqid: f[0], name: attrs.Name || attrs.gene || attrs.ID || f[2], type: f[2], start: start - 1, end, strand: f[6] === '-' ? -1 : f[6] === '+' ? 1 : 0, qualifiers: attrs });
    }
    return out;
  }
  function parseBED(text) {
    const out = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line || /^(track|browser|#)/.test(line)) continue;
      const f = line.split(/\t|\s{2,}/);
      if (f.length < 3) continue;
      const start = parseInt(f[1], 10), end = parseInt(f[2], 10);
      if (!(start >= 0) || !(end > start)) continue;
      out.push({ seqid: f[0], name: f[3] || 'feature', type: 'misc_feature', start, end, strand: f[5] === '-' ? -1 : 1, qualifiers: {} });
    }
    return out;
  }

  // ---------- RNA / DNA secondary structure ----------
  // Nussinov maximum pairing, weighted so a G·C pair outranks A·U and a wobble G·U counts
  // least. It finds the pairing with most stacking potential, not a free-energy minimum,
  // so read it as "where could this fold", not as a thermodynamic prediction.
  const PAIR_WEIGHT = { GC: 3, CG: 3, AU: 2, UA: 2, AT: 2, TA: 2, GU: 1, UG: 1, GT: 1, TG: 1 };
  function foldNucleic(seq, opt = {}) {
    const s = ungap(seq).toUpperCase().replace(/T/g, 'U');
    const n = s.length, limit = opt.maxLength || 700;
    if (n < 6) throw new Error('Fold needs at least six bases.');
    if (n > limit) throw new Error(`Folding is quadratic in memory and cubic in time, so it is capped at ${limit.toLocaleString()} bases (this one is ${n.toLocaleString()}). Select a shorter region first.`);
    const minLoop = opt.minLoop ?? 3;
    const M = new Int16Array(n * n);
    const w = (a, b) => PAIR_WEIGHT[a + b] || 0;
    for (let span = minLoop + 1; span < n; span++) {
      for (let i = 0, j = span; j < n; i++, j++) {
        let best = M[i * n + j - 1];
        const p = w(s[i], s[j]);
        if (p && j - i - 1 >= minLoop) { const v = M[(i + 1) * n + (j - 1)] + p; if (v > best) best = v; }
        for (let k = i + 1; k < j; k++) { const v = M[i * n + k] + M[(k + 1) * n + j]; if (v > best) best = v; }
        M[i * n + j] = best;
      }
    }
    const pairs = new Int32Array(n).fill(-1);
    const stack = [[0, n - 1]];
    while (stack.length) {
      const [i, j] = stack.pop();
      if (i >= j) continue;
      if (M[i * n + j] === M[i * n + j - 1]) { stack.push([i, j - 1]); continue; }
      const p = w(s[i], s[j]);
      if (p && j - i - 1 >= minLoop && M[i * n + j] === M[(i + 1) * n + (j - 1)] + p) { pairs[i] = j; pairs[j] = i; stack.push([i + 1, j - 1]); continue; }
      let split = false;
      for (let k = i + 1; k < j; k++) if (M[i * n + j] === M[i * n + k] + M[(k + 1) * n + j]) { stack.push([i, k], [k + 1, j]); split = true; break; }
      if (!split) stack.push([i, j - 1]);
    }
    let dot = '', bonded = 0;
    for (let i = 0; i < n; i++) { dot += pairs[i] < 0 ? '.' : pairs[i] > i ? '(' : ')'; if (pairs[i] > i) bonded++; }
    // hairpin loops: a pair whose enclosed span contains no other pair
    const hairpins = [];
    for (let i = 0; i < n; i++) {
      const j = pairs[i];
      if (j <= i) continue;
      let inner = false;
      for (let k = i + 1; k < j; k++) if (pairs[k] >= 0) { inner = true; break; }
      if (!inner) hairpins.push({ start: i, end: j, loop: j - i - 1 });
    }
    return { seq: s, dotBracket: dot, pairs, score: M[n - 1], pairCount: bonded, paired: (bonded * 2) / n, hairpins };
  }

  // ---------- protein secondary structure ----------
  // Chou & Fasman: nucleate where a short window is rich in formers, extend while the
  // running propensity holds, then settle helix-versus-strand overlaps by average propensity.
  const CF = {
    //        helix  strand  turn
    A: [1.42, 0.83, 0.66], R: [0.98, 0.93, 0.95], N: [0.67, 0.89, 1.56], D: [1.01, 0.54, 1.46],
    C: [0.70, 1.19, 1.19], Q: [1.11, 1.10, 0.98], E: [1.51, 0.37, 0.74], G: [0.57, 0.75, 1.56],
    H: [1.00, 0.87, 0.95], I: [1.08, 1.60, 0.47], L: [1.21, 1.30, 0.59], K: [1.16, 0.74, 1.01],
    M: [1.45, 1.05, 0.60], F: [1.13, 1.38, 0.60], P: [0.57, 0.55, 1.52], S: [0.77, 0.75, 1.43],
    T: [0.83, 1.19, 0.96], W: [1.08, 1.37, 0.96], Y: [0.69, 1.47, 1.14], V: [1.06, 1.70, 0.50],
  };
  function chouFasman(seq) {
    const s = ungap(seq).toUpperCase().replace(/\*/g, ''), n = s.length;
    const prop = k => i => (CF[s[i]] || [1, 1, 1])[k];
    const pa = prop(0), pb = prop(1), pt = prop(2);
    const state = new Array(n).fill('C');
    const mean = (f, from, to) => { let t = 0; for (let i = from; i < to; i++) t += f(i); return t / Math.max(1, to - from); };
    const seed = (f, win, need, cut, mark) => {
      for (let i = 0; i + win <= n; i++) {
        let hits = 0;
        for (let k = i; k < i + win; k++) if (f(k) > cut) hits++;
        if (hits < need) continue;
        let a = i, b = i + win;
        while (a > 0 && mean(f, a - 1, a + 3) > 1) a--;
        while (b < n && mean(f, b - 3, b + 1) > 1) b++;
        if (mean(f, a, b) > 1.03) for (let k = a; k < b; k++) mark[k] = true;
      }
    };
    const helix = new Array(n).fill(false), strand = new Array(n).fill(false);
    seed(pa, 6, 4, 1.03, helix);
    seed(pb, 5, 3, 1.05, strand);
    for (let i = 0; i < n; i++) {
      if (helix[i] && strand[i]) state[i] = pa(i) >= pb(i) ? 'H' : 'E';
      else if (helix[i]) state[i] = 'H';
      else if (strand[i]) state[i] = 'E';
      else if (pt(i) > 1.1 && pt(i) > pa(i) && pt(i) > pb(i)) state[i] = 'T';
    }
    // drop runs too short to be real
    let i = 0;
    while (i < n) {
      let j = i; while (j < n && state[j] === state[i]) j++;
      const min = state[i] === 'H' ? 4 : state[i] === 'E' ? 3 : 1;
      if (state[i] !== 'C' && j - i < min) for (let k = i; k < j; k++) state[k] = 'C';
      i = j;
    }
    const counts = { H: 0, E: 0, T: 0, C: 0 };
    for (const c of state) counts[c]++;
    const segments = [];
    i = 0;
    while (i < n) { let j = i; while (j < n && state[j] === state[i]) j++; if (state[i] !== 'C') segments.push({ type: state[i], start: i, end: j }); i = j; }
    return { states: state.join(''), counts, segments, length: n, profile: { helix: Array.from({ length: n }, (_, k) => pa(k)), strand: Array.from({ length: n }, (_, k) => pb(k)), turn: Array.from({ length: n }, (_, k) => pt(k)) } };
  }

  // ---------- common construct elements ----------
  // Short, standard pieces of cloning vocabulary. Matching is exact on both strands for the
  // short ones and tolerant for the longer ones, where a silent change is common.
  const FEATURE_LIBRARY = [
    ['T7 promoter', 'promoter', 'TAATACGACTCACTATAG'],
    ['T3 promoter', 'promoter', 'AATTAACCCTCACTAAAG'],
    ['SP6 promoter', 'promoter', 'ATTTAGGTGACACTATAG'],
    ['lac operator', 'protein_bind', 'GGAATTGTGAGCGGATAACAATT'],
    ['lac promoter −10', 'promoter', 'TTTACACTTTATGCTTCCGGCTCG'],
    ['T7 terminator', 'terminator', 'CTAGCATAACCCCTTGGGGCCTCTAAACGGGTCTTGAGGGG'],
    ['Shine-Dalgarno', 'RBS', 'AGGAGG'],
    ['Kozak sequence', 'regulatory', 'GCCACCATGG'],
    ['polyA signal', 'polyA_signal', 'AATAAA'],
    ['His6 tag', 'CDS', 'CACCACCACCACCACCAC'],
    ['His6 tag', 'CDS', 'CATCATCATCATCATCAT'],
    ['FLAG tag', 'CDS', 'GACTACAAGGACGACGATGACAAG'],
    ['HA tag', 'CDS', 'TACCCATACGATGTTCCAGATTACGCT'],
    ['Myc tag', 'CDS', 'GAACAAAAACTCATCTCAGAAGAGGATCTG'],
    ['Strep-tag II', 'CDS', 'TGGAGCCACCCGCAGTTCGAAAAA'],
    ['TEV protease site', 'CDS', 'GAAAACCTGTATTTTCAGGGC'],
    ['Thrombin site', 'CDS', 'CTGGTGCCGCGCGGCAGC'],
    ['SV40 NLS', 'CDS', 'CCAAAAAAGAAGAGAAAGGTA'],
    ['loxP site', 'protein_bind', 'ATAACTTCGTATAATGTATGCTATACGAAGTTAT'],
    ['FRT site', 'protein_bind', 'GAAGTTCCTATTCTCTAGAAAGTATAGGAACTTC'],
    ['M13 forward primer', 'primer_bind', 'GTAAAACGACGGCCAGT'],
    ['M13 reverse primer', 'primer_bind', 'CAGGAAACAGCTATGAC'],
    ['attB1 site', 'protein_bind', 'ACAAGTTTGTACAAAAAAGCAGGCT'],
    ['attB2 site', 'protein_bind', 'ACCCAGCTTTCTTGTACAAAGTGGT'],
  ].map(([name, type, seq]) => ({ name, type, seq }));
  function detectFeatures(seq, circular, opt = {}) {
    const s = ungap(seq).toUpperCase(), L = s.length, out = [];
    const extended = circular ? s + s.slice(0, Math.min(L, 60)) : s;
    // A six-base element such as AATAAA turns up by chance about every four kilobases, so
    // short library entries stay out unless they are asked for by name.
    const minLength = opt.minLength ?? 8;
    for (const f of FEATURE_LIBRARY) {
      if (f.seq.length < minLength) continue;
      const allowed = opt.strict ? 0 : f.seq.length >= 24 ? 2 : f.seq.length >= 18 ? 1 : 0;
      for (const [pattern, strand] of [[f.seq, 1], [revcomp(f.seq), -1]]) {
        if (strand < 0 && pattern === f.seq) continue;
        for (let i = 0; i + pattern.length <= extended.length; i++) {
          if (i >= L) break;
          let mm = 0;
          for (let k = 0; k < pattern.length && mm <= allowed; k++) if (extended[i + k] !== pattern[k]) mm++;
          if (mm > allowed) continue;
          out.push({ name: f.name, type: f.type, start: i, end: Math.min(L, i + pattern.length), strand, mismatches: mm });
        }
      }
    }
    // keep the best hit when the same element matches overlapping positions
    out.sort((a, b) => a.start - b.start || a.mismatches - b.mismatches);
    const kept = [];
    for (const h of out) if (!kept.some(k => k.name === h.name && h.start < k.end && k.start < h.end)) kept.push(h);
    return kept;
  }

  // ---------- alignment quality ----------
  function sumOfPairs(rows, ncols, sc = {}) {
    const match = sc.match ?? 1, mismatch = sc.mismatch ?? -1, gap = sc.gap ?? -2;
    const padded = rows.map(r => (' '.repeat(r.start || 0) + r.seq).padEnd(ncols, ' '));
    let total = 0;
    for (let c = 0; c < ncols; c++) {
      for (let a = 0; a < padded.length; a++) {
        const x = padded[a][c]; if (x === ' ') continue;
        for (let b = a + 1; b < padded.length; b++) {
          const y = padded[b][c]; if (y === ' ') continue;
          if (x === '-' && y === '-') continue;
          total += x === '-' || y === '-' ? gap : x === y ? match : mismatch;
        }
      }
    }
    return total;
  }

  // ---------- codon-aware alignment ----------
  // Coding sequences align badly as plain nucleotides: a one-base gap shifts the frame and
  // the alignment stops meaning anything. Translating first, aligning the proteins, then
  // putting the codons back keeps every gap a multiple of three and in frame.
  function bestCodingFrame(seq, codeId) {
    const s = ungap(seq).toUpperCase().replace(/U/g, 'T'), map = codeMap(codeId);
    let best = 0, bestScore = -Infinity;
    for (let f = 0; f < 3; f++) {
      let stops = 0, codons = 0;
      for (let i = f; i + 3 <= s.length; i += 3) { const a = map[s.substr(i, 3)]; if (!a) continue; codons++; if (a === '*') stops++; }
      const tail = ((s.length - f) % 3 === 0) ? 0.5 : 0;
      const score = codons - stops * 12 + tail;
      if (score > bestScore) { bestScore = score; best = f; }
    }
    return best;
  }
  function codonAlign(seqs, opt = {}) {
    const codeId = opt.geneticCode || 1;
    const prepared = seqs.map(s => {
      const nt = ungap(s.seq).toUpperCase().replace(/U/g, 'T');
      const frame = opt.detectFrame === false ? 0 : bestCodingFrame(nt, codeId);
      const body = nt.slice(frame, frame + Math.floor((nt.length - frame) / 3) * 3);
      return { name: s.name, nt: body, frame, trailing: nt.slice(frame + body.length), leading: nt.slice(0, frame), aa: translate(body, 0, false, codeId) };
    });
    const tooShort = prepared.find(p => p.aa.length < 2);
    if (tooShort) throw new Error(`“${tooShort.name}” is too short to align as codons.`);
    const protAln = multipleAlign(prepared.map(p => ({ name: p.name, seq: p.aa })), { protein: true, thorough: opt.thorough, scoring: { match: 5, mismatch: -3, gapOpen: -10, gapExtend: -1 } });
    const rows = protAln.rows.map((r, i) => {
      const p = prepared[i];
      let out = '', k = 0;
      for (const ch of r.seq) { if (ch === '-') out += '---'; else { out += p.nt.substr(k * 3, 3); k++; } }
      return { name: r.name, start: 0, seq: out, strand: 1, frame: p.frame };
    });
    return { rows, ncols: protAln.ncols * 3, protein: protAln, frames: prepared.map(p => p.frame), trimmed: prepared.filter(p => p.leading || p.trailing).length };
  }

  // ---------- selection pressure, Nei & Gojobori ----------
  // Counts how many of each codon's positions could change silently, then how many of the
  // observed differences did, averaging over every mutational path for codons that differ
  // at more than one position.
  function siteCounts(codon, map) {
    let syn = 0;
    const aa = map[codon];
    if (!aa) return null;
    for (let p = 0; p < 3; p++) {
      for (const b of 'TCAG') {
        if (b === codon[p]) continue;
        const alt = codon.slice(0, p) + b + codon.slice(p + 1);
        if (map[alt] === aa) syn += 1 / 3;
      }
    }
    return { syn, nonsyn: 3 - syn };
  }
  function pathDifferences(a, b, map) {
    const diffs = [];
    for (let p = 0; p < 3; p++) if (a[p] !== b[p]) diffs.push(p);
    if (!diffs.length) return { syn: 0, nonsyn: 0 };
    const perms = [];
    const permute = (rest, acc) => { if (!rest.length) { perms.push(acc); return; } rest.forEach((x, i) => permute(rest.filter((_, k) => k !== i), [...acc, x])); };
    permute(diffs, []);
    let syn = 0, nonsyn = 0, used = 0;
    for (const order of perms) {
      let cur = a, s = 0, ns = 0, valid = true;
      for (const p of order) {
        const next = cur.slice(0, p) + b[p] + cur.slice(p + 1);
        const from = map[cur], to = map[next];
        if (!from || !to) { valid = false; break; }
        if (from === '*' || to === '*') { valid = false; break; }
        if (from === to) s++; else ns++;
        cur = next;
      }
      if (valid) { syn += s; nonsyn += ns; used++; }
    }
    if (!used) return { syn: 0, nonsyn: diffs.length };
    return { syn: syn / used, nonsyn: nonsyn / used };
  }
  function kaKs(alignedA, alignedB, codeId) {
    const map = codeMap(codeId || 1);
    const a = alignedA.toUpperCase().replace(/U/g, 'T'), b = alignedB.toUpperCase().replace(/U/g, 'T');
    let S = 0, N = 0, Sd = 0, Nd = 0, codons = 0;
    for (let i = 0; i + 3 <= Math.min(a.length, b.length); i += 3) {
      const ca = a.substr(i, 3), cb = b.substr(i, 3);
      if (/[^ACGT]/.test(ca) || /[^ACGT]/.test(cb)) continue;
      const sa = siteCounts(ca, map), sb = siteCounts(cb, map);
      if (!sa || !sb || map[ca] === '*' || map[cb] === '*') continue;
      S += (sa.syn + sb.syn) / 2; N += (sa.nonsyn + sb.nonsyn) / 2; codons++;
      const d = pathDifferences(ca, cb, map);
      Sd += d.syn; Nd += d.nonsyn;
    }
    const jc = p => (p <= 0 ? 0 : p >= 0.749 ? null : -0.75 * Math.log(1 - (4 / 3) * p));
    const pS = S ? Sd / S : 0, pN = N ? Nd / N : 0;
    const dS = jc(pS), dN = jc(pN);
    return {
      codons, S, N, Sd, Nd, pS, pN, dS, dN,
      omega: dS && dS > 1e-9 && dN != null ? dN / dS : null,
      verdict: dS && dN != null ? (dN / dS > 1.2 ? 'positive selection' : dN / dS < 0.5 ? 'purifying selection' : 'near neutral') : 'not estimable',
    };
  }

  // ---------- sliding-window identity ----------
  function slidingIdentity(rows, ncols, opt = {}) {
    const win = Math.max(10, opt.window || Math.max(50, Math.round(ncols / 40)));
    const step = Math.max(1, opt.step || Math.round(win / 4));
    const refIndex = opt.refIndex ?? 0;
    const padded = rows.map(r => (' '.repeat(r.start || 0) + r.seq).padEnd(ncols, ' ').toUpperCase());
    const ref = padded[refIndex];
    const positions = [], series = rows.map((r, i) => ({ name: r.name, values: [], self: i === refIndex }));
    for (let start = 0; start + win <= ncols || start === 0; start += step) {
      const end = Math.min(ncols, start + win);
      positions.push(Math.round((start + end) / 2));
      for (let i = 0; i < padded.length; i++) {
        if (i === refIndex) { series[i].values.push(1); continue; }
        let same = 0, compared = 0;
        for (let c = start; c < end; c++) {
          const x = ref[c], y = padded[i][c];
          if (x === ' ' || y === ' ' || (x === '-' && y === '-')) continue;
          compared++; if (x === y) same++;
        }
        series[i].values.push(compared ? same / compared : null);
      }
      if (end >= ncols) break;
    }
    return { positions, series, window: win, step, refIndex };
  }

  // ---------- free-energy folding ----------
  // A Zuker recursion over a nearest-neighbour energy model: helix stacking, hairpin, bulge
  // and internal loop initiation, a Ninio asymmetry term, terminal AU/GU penalties and a
  // linear multibranch cost. Simplified against full Turner 2004 — no tetraloop bonuses,
  // dangling ends or coaxial stacking, and wobble stacks use one averaged value — so the
  // shape is sound and the printed kcal/mol is an estimate, not a measurement.
  const STACK = {};
  (() => {
    const base = [
      ['AU', 'AU', -0.93], ['AU', 'UA', -1.10], ['UA', 'AU', -1.33], ['CG', 'UA', -2.08],
      ['CG', 'AU', -2.11], ['GC', 'UA', -2.24], ['GC', 'AU', -2.35], ['CG', 'GC', -2.36],
      ['GC', 'GC', -3.26], ['GC', 'CG', -3.42],
    ];
    const put = (o, i, v) => { (STACK[o] = STACK[o] || {})[i] = v; };
    for (const [o, i, v] of base) { put(o, i, v); put(i[1] + i[0], o[1] + o[0], v); }
  })();
  const WOBBLE_STACK = -0.5;
  const RT37 = 0.6163, LOOP_SCALE = 1.75 * RT37;
  const HAIRPIN_INIT = [NaN, NaN, NaN, 5.4, 5.6, 5.7, 5.4, 6.0, 5.5, 6.4];
  const BULGE_INIT = [NaN, 3.8, 2.8, 3.2, 3.6, 4.0, 4.4];
  const INTERNAL_INIT = [NaN, NaN, NaN, NaN, 1.7, 1.8, 2.0, 2.2, 2.3, 2.4, 2.5];
  const extrapolate = (table, n) => { const last = table.length - 1; return n <= last ? table[n] : table[last] + LOOP_SCALE * Math.log(n / last); };
  const ML_CLOSE = 3.4, ML_BRANCH = 0.4, ML_UNPAIRED = 0.0, TERMINAL_AU = 0.45, MAX_LOOP = 20;
  const isPair = (a, b) => !!PAIR_WEIGHT[a + b];
  const isWobble = (a, b) => a + b === 'GU' || a + b === 'UG';
  const terminalPenalty = (a, b) => (a + b === 'GC' || a + b === 'CG' ? 0 : TERMINAL_AU);
  function foldEnergy(seq, opt = {}) {
    const s = ungap(seq).toUpperCase().replace(/T/g, 'U').replace(/[^ACGU]/g, 'N');
    const n = s.length, limit = opt.maxLength || 420;
    if (n < 8) throw new Error('Energy folding needs at least eight bases.');
    if (n > limit) throw new Error(`Free-energy folding is capped at ${limit.toLocaleString()} bases (this region is ${n.toLocaleString()}). Narrow the region, or switch the method to maximum pairing.`);
    const minLoop = 3, INF = 1e9;
    const V = new Float64Array(n * n).fill(INF), WM = new Float64Array(n * n).fill(INF);
    const EPS = 1e-6;
    const at = (i, j) => i * n + j;
    const stackEnergy = (i, j, k, l) => {
      if (isWobble(s[i], s[j]) || isWobble(s[k], s[l])) return WOBBLE_STACK;
      const row = STACK[s[i] + s[j]];
      return row && row[s[k] + s[l]] != null ? row[s[k] + s[l]] : -0.5;
    };
    const hairpinEnergy = (i, j) => {
      const size = j - i - 1;
      if (size < minLoop) return INF;
      return extrapolate(HAIRPIN_INIT, size) + terminalPenalty(s[i], s[j]);
    };
    const loopEnergy = (i, j, k, l) => {
      const left = k - i - 1, right = j - l - 1;
      if (left === 0 && right === 0) return stackEnergy(i, j, k, l);
      if (left === 0 || right === 0) {
        const size = left + right;
        let e = extrapolate(BULGE_INIT, size);
        if (size === 1) e += stackEnergy(i, j, k, l);
        else e += terminalPenalty(s[i], s[j]) + terminalPenalty(s[l], s[k]);
        return e;
      }
      const size = left + right;
      return extrapolate(INTERNAL_INIT, Math.max(4, size))
        + Math.min(3.0, 0.6 * Math.abs(left - right))
        + terminalPenalty(s[i], s[j]) + terminalPenalty(s[l], s[k]);
    };
    for (let span = minLoop + 1; span < n; span++) {
      for (let i = 0, j = span; j < n; i++, j++) {
        if (isPair(s[i], s[j])) {
          let best = hairpinEnergy(i, j);
          for (let k = i + 1; k <= Math.min(i + MAX_LOOP + 1, j - minLoop - 2); k++) {
            const maxRight = MAX_LOOP - (k - i - 1);
            for (let l = Math.max(k + minLoop + 1, j - 1 - maxRight); l < j; l++) {
              if (V[at(k, l)] >= INF || !isPair(s[k], s[l])) continue;
              const e = loopEnergy(i, j, k, l) + V[at(k, l)];
              if (e < best) best = e;
            }
          }
          for (let h = i + 2; h < j - 1; h++) {
            const a = WM[at(i + 1, h)], b = WM[at(h + 1, j - 1)];
            if (a >= INF || b >= INF) continue;
            const e = ML_CLOSE + ML_BRANCH + terminalPenalty(s[i], s[j]) + a + b;
            if (e < best) best = e;
          }
          V[at(i, j)] = best;
        }
        let m = INF;
        if (V[at(i, j)] < INF) m = V[at(i, j)] + ML_BRANCH + terminalPenalty(s[i], s[j]);
        if (WM[at(i + 1, j)] + ML_UNPAIRED < m) m = WM[at(i + 1, j)] + ML_UNPAIRED;
        if (j > i && WM[at(i, j - 1)] + ML_UNPAIRED < m) m = WM[at(i, j - 1)] + ML_UNPAIRED;
        for (let h = i + 1; h < j; h++) { const e = WM[at(i, h)] + WM[at(h + 1, j)]; if (e < m) m = e; }
        WM[at(i, j)] = m;
      }
    }
    // external loop
    const W = new Float64Array(n + 1), from = new Int32Array(n + 1).fill(-1);
    for (let j = 0; j < n; j++) {
      W[j + 1] = W[j];
      for (let i = 0; i <= j - minLoop - 1; i++) {
        if (V[at(i, j)] >= INF) continue;
        const e = W[i] + V[at(i, j)] + terminalPenalty(s[i], s[j]);
        if (e < W[j + 1] - EPS) { W[j + 1] = e; from[j + 1] = i; }
      }
    }
    // traceback
    const pairs = new Int32Array(n).fill(-1);
    const stack = [];
    let j = n;
    while (j > 0) {
      const i = from[j];
      if (i < 0) { j--; continue; }
      stack.push([i, j - 1]); j = i;
    }
    const traceV = (i, j) => {
      pairs[i] = j; pairs[j] = i;
      const target = V[at(i, j)];
      if (Math.abs(target - hairpinEnergy(i, j)) < EPS) return;
      for (let k = i + 1; k <= Math.min(i + MAX_LOOP + 1, j - minLoop - 2); k++) {
        const maxRight = MAX_LOOP - (k - i - 1);
        for (let l = Math.max(k + minLoop + 1, j - 1 - maxRight); l < j; l++) {
          if (V[at(k, l)] >= INF || !isPair(s[k], s[l])) continue;
          if (Math.abs(target - (loopEnergy(i, j, k, l) + V[at(k, l)])) < EPS) { stack.push([k, l]); return; }
        }
      }
      for (let h = i + 2; h < j - 1; h++) {
        const a = WM[at(i + 1, h)], b = WM[at(h + 1, j - 1)];
        if (a >= INF || b >= INF) continue;
        if (Math.abs(target - (ML_CLOSE + ML_BRANCH + terminalPenalty(s[i], s[j]) + a + b)) < EPS) { traceWM(i + 1, h); traceWM(h + 1, j - 1); return; }
      }
    };
    function traceWM(i, j) {
      if (i >= j) return;
      const target = WM[at(i, j)];
      if (V[at(i, j)] < INF && Math.abs(target - (V[at(i, j)] + ML_BRANCH + terminalPenalty(s[i], s[j]))) < EPS) { stack.push([i, j]); return; }
      if (Math.abs(target - (WM[at(i + 1, j)] + ML_UNPAIRED)) < EPS) return traceWM(i + 1, j);
      if (j > i && Math.abs(target - (WM[at(i, j - 1)] + ML_UNPAIRED)) < EPS) return traceWM(i, j - 1);
      for (let h = i + 1; h < j; h++) if (Math.abs(target - (WM[at(i, h)] + WM[at(h + 1, j)])) < EPS) { traceWM(i, h); traceWM(h + 1, j); return; }
    }
    while (stack.length) { const [a, b] = stack.pop(); if (a < b && V[at(a, b)] < INF) traceV(a, b); }
    let dot = '', bonded = 0;
    for (let i = 0; i < n; i++) { dot += pairs[i] < 0 ? '.' : pairs[i] > i ? '(' : ')'; if (pairs[i] > i) bonded++; }
    const hairpins = [];
    for (let i = 0; i < n; i++) {
      const k = pairs[i];
      if (k <= i) continue;
      let inner = false;
      for (let q = i + 1; q < k; q++) if (pairs[q] >= 0) { inner = true; break; }
      if (!inner) hairpins.push({ start: i, end: k, loop: k - i - 1 });
    }
    return { seq: s, dotBracket: dot, pairs, energy: W[n], pairCount: bonded, paired: (bonded * 2) / n, hairpins, method: 'energy' };
  }

  // ---------- repeats ----------
  // Three kinds, because they mean different things: a tandem array that can slip during
  // replication, an inverted pair that can fold into a hairpin, and a dispersed copy that
  // makes assembly ambiguous.
  function findRepeats(seq, opt = {}) {
    const s = ungap(seq).toUpperCase(), n = s.length;
    const minUnit = opt.minUnit || 2, maxUnit = Math.min(opt.maxUnit || 60, Math.floor(n / 2));
    const minTotal = opt.minTotal || 16, minCopies = opt.minCopies || 2;
    const tandem = [];
    const covered = new Uint8Array(n);
    for (let unit = minUnit; unit <= maxUnit; unit++) {
      for (let i = 0; i + unit * 2 <= n; i++) {
        if (covered[i]) continue;
        let end = i + unit;
        while (end + unit <= n && s.substr(end, unit) === s.substr(i, unit)) end += unit;
        const copies = (end - i) / unit;
        if (copies >= minCopies && end - i >= minTotal) {
          tandem.push({ kind: 'tandem', start: i, end, unit: s.substr(i, unit), unitLength: unit, copies });
          for (let k = i; k < end; k++) covered[k] = 1;
          i = end - 1;
        }
      }
    }
    // Inverted pair: the stem runs s[p+k] against s[q-1-k], so a seed is extended outward
    // from the stem's feet and inward towards the loop until the pairing breaks.
    const minArm = opt.minArm || 10, maxSpacer = opt.maxSpacer || 100, minLoop = 3;
    const inverted = [];
    const index = kmerIndex(s, minArm);
    for (let i = 0; i + minArm <= n; i++) {
      const hits = index.get(revcomp(s.substr(i, minArm)));
      if (!hits) continue;
      for (const j of hits) {
        if (j < i + minArm + minLoop || j - (i + minArm) > maxSpacer) continue;
        let p = i, q = j + minArm, arm = minArm;
        while (p > 0 && q < n && s[p - 1] === COMP[s[q]]) { p--; q++; arm++; }
        while ((q - arm) - (p + arm) >= minLoop + 2 && s[p + arm] === COMP[s[q - 1 - arm]]) arm++;
        inverted.push({ kind: 'inverted', start: p, end: q, armLength: arm, spacer: (q - arm) - (p + arm), arm: s.substr(p, arm) });
      }
    }
    inverted.sort((a, b) => b.armLength - a.armLength);
    const invUnique = [];
    for (const r of inverted) if (!invUnique.some(o => r.start < o.end && o.start < r.end)) invUnique.push(r);
    invUnique.sort((a, b) => a.start - b.start);
    const dispersed = [];
    const K = opt.dispersedWord || 24;
    if (n >= K * 2) {
      const idx = kmerIndex(s, K);
      const used = new Uint8Array(n);
      for (const [word, positions] of idx) {
        if (positions.length < 2) continue;
        const first = positions[0];
        if (used[first]) continue;
        for (let p = 1; p < positions.length; p++) {
          const q = positions[p];
          if (q - first < K) continue;
          let len = K;
          while (first + len < q && q + len < n && s[first + len] === s[q + len]) len++;
          if (len >= K) {
            dispersed.push({ kind: 'dispersed', start: first, end: first + len, copyStart: q, copyEnd: q + len, length: len });
            for (let k = first; k < first + len; k++) used[k] = 1;
            for (let k = q; k < q + len; k++) used[k] = 1;
          }
        }
      }
    }
    dispersed.sort((a, b) => b.length - a.length);
    return { tandem, inverted: invUnique, dispersed: dispersed.slice(0, opt.maxResults || 200) };
  }

  // ---------- position-specific scoring matrices ----------
  // A profile built from an alignment scores each column separately, so a position the
  // family never varies counts for far more than one that drifts freely. Pseudocounts
  // scale with the square root of the alignment depth, which keeps a column seen in six
  // sequences from claiming the certainty of one seen in six hundred.
  const DNA_BG = { A: 0.25, C: 0.25, G: 0.25, T: 0.25 };
  const AA_BG = { A: 0.0825, R: 0.0553, N: 0.0406, D: 0.0545, C: 0.0137, Q: 0.0393, E: 0.0675, G: 0.0707, H: 0.0227, I: 0.0596, L: 0.0966, K: 0.0584, M: 0.0242, F: 0.0386, P: 0.0470, S: 0.0656, T: 0.0534, W: 0.0108, Y: 0.0292, V: 0.0687 };
  const IUPAC_FROM = { A: 'A', C: 'C', G: 'G', T: 'T', AG: 'R', CT: 'Y', CG: 'S', AT: 'W', GT: 'K', AC: 'M', CGT: 'B', AGT: 'D', ACT: 'H', ACG: 'V', ACGT: 'N' };
  function buildProfile(rows, ncols, opt = {}) {
    const protein = !!opt.protein;
    const bg = protein ? AA_BG : DNA_BG;
    const letters = Object.keys(bg);
    const maxGap = opt.maxGap ?? 0.5;
    const { cnt } = columnCounts(rows, ncols);
    const depth = rows.length, pseudo = Math.sqrt(depth);
    const columns = [];
    for (let c = 0; c < ncols; c++) {
      const o = cnt[c];
      let observed = 0, gaps = 0;
      for (const k in o) { if (k === ' ') continue; if (k === '-') gaps += o[k]; else if (bg[k] != null) observed += o[k]; }
      if (!observed || gaps / Math.max(1, observed + gaps) > maxGap) continue;
      const scores = {}, freqs = {};
      let best = -Infinity, bestLetter = letters[0], entropy = 0;
      for (const L of letters) {
        const f = ((o[L] || 0) + pseudo * bg[L]) / (observed + pseudo);
        freqs[L] = f;
        const sc = Math.log2(f / bg[L]);
        scores[L] = sc;
        if (sc > best) { best = sc; bestLetter = L; }
        if (f > 0) entropy -= f * Math.log2(f);
      }
      columns.push({ scores, freqs, best, bestLetter, information: Math.log2(letters.length) - entropy, sourceColumn: c });
    }
    if (!columns.length) throw new Error('No column of this alignment is solid enough to build a profile — every one is mostly gaps.');
    const maxScore = columns.reduce((t, col) => t + col.best, 0);
    const minScore = columns.reduce((t, col) => t + Math.min(...Object.values(col.scores)), 0);
    return {
      columns, length: columns.length, protein, depth, maxScore, minScore,
      consensus: columns.map(c => c.bestLetter).join(''),
      information: columns.reduce((t, c) => t + c.information, 0),
    };
  }
  function scanProfile(profile, seq, opt = {}) {
    const s = ungap(seq).toUpperCase(), L = profile.length, n = s.length;
    const cutoff = opt.minFraction ?? 0.8;
    const floorScore = profile.minScore, span = profile.maxScore - floorScore;
    const hits = [];
    const strands = profile.protein || opt.bothStrands === false ? [[s, 1]] : [[s, 1], [revcomp(s), -1]];
    for (const [text, strand] of strands) {
      for (let i = 0; i + L <= n; i++) {
        let total = 0, bad = false;
        for (let k = 0; k < L; k++) {
          const sc = profile.columns[k].scores[text[i + k]];
          if (sc == null) { bad = true; break; }
          total += sc;
        }
        if (bad) continue;
        const fraction = span > 0 ? (total - floorScore) / span : 0;
        if (fraction < cutoff) continue;
        const start = strand > 0 ? i : n - i - L;
        hits.push({ start, end: start + L, strand, score: total, fraction, match: strand > 0 ? text.substr(i, L) : revcomp(text.substr(i, L)) });
      }
    }
    hits.sort((a, b) => b.score - a.score);
    const kept = [];
    for (const h of hits) if (!kept.some(k => h.start < k.end && k.start < h.end)) kept.push(h);
    return kept.sort((a, b) => a.start - b.start);
  }

  // ---------- ambiguity-coded consensus ----------
  function iupacConsensus(rows, ncols, opt = {}) {
    const threshold = opt.threshold ?? 0.25;
    const { cnt } = columnCounts(rows, ncols);
    let out = '';
    for (let c = 0; c < ncols; c++) {
      const o = cnt[c];
      let total = 0;
      for (const k in o) if (k !== ' ' && k !== '-') total += o[k];
      if (!total) { out += opt.noCoverage ?? 'N'; continue; }
      const present = ['A', 'C', 'G', 'T'].filter(b => (o[b] || 0) / total >= threshold);
      out += present.length ? (IUPAC_FROM[present.join('')] || 'N') : 'N';
    }
    return out;
  }

  return { complement, revcomp, clean, guessMolType, gc, ungap, CODE, BACK, codonAA, translate, backTranslate, tm, molWeight, parseFasta, parseFastq, parseGenBank, detectAndParse, toFasta, toGenBank, wrap, align, kmerIndex, bestDiagonal, mapToReference, multipleAlign, deNovoAssemble, buildAlignment, consensus, distanceMatrix, neighborJoining, upgma, toNewick, parseNewick, leaves, ENZYMES, findSites, digest, digestEnds, foldNucleic, foldEnergy, findRepeats, buildProfile, scanProfile, iupacConsensus, chouFasman, codonAlign, bestCodingFrame, kaKs, slidingIdentity, FEATURE_LIBRARY, detectFeatures, sumOfPairs, alignAround, ligate, flipFragment, endsJoin, findORFs, callVariants, codingEffect, bootstrapTree, rerootTree, ladderize, duplexRun, hairpin, primerWarnings, alignmentRows, toClustal, toPhylip, toNexus, toGFF3, toBED, parseGFF, parseBED, CODE_TABLES, codeMap, codeName, codeList, parseAB1, phredToSanger, trimByQuality, dotPlotGrid, proteinProps, hydropathy, chargeCurve, codonUsage, simulatePCR, bindSites, assembleFragments, columnLogo, composition, columnCounts, findMotif, designPrimers, similaritySearch, rng };
})();
if (typeof module !== 'undefined') module.exports = Bio;
