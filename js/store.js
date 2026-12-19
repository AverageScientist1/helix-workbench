/* Helix Workbench — document database, undo history, example project */
'use strict';
const Store = (() => {
  let db = { version: 1, folders: [], docs: [] };
  const listeners = new Set();
  const undoStack = [], redoStack = [];
  let saveTimer = null, idb = null, persistent = false;
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  // ---------- persistence (IndexedDB, falls back to memory) ----------
  function openIDB() {
    return new Promise(res => {
      try {
        const rq = indexedDB.open('helix-workbench', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
        rq.onsuccess = () => { idb = rq.result; persistent = true; res(true); };
        rq.onerror = () => res(false);
        rq.onblocked = () => res(false);
      } catch (e) { res(false); }
    });
  }
  function idbGet(key) {
    return new Promise(res => { try { const r = idb.transaction('kv').objectStore('kv').get(key); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } });
  }
  function idbPut(key, val) {
    return new Promise(res => { try { const tx = idb.transaction('kv', 'readwrite'); tx.objectStore('kv').put(val, key); tx.oncomplete = () => res(true); tx.onerror = () => res(false); } catch (e) { res(false); } });
  }
  async function load() {
    await openIDB();
    let data = idb ? await idbGet('db') : null;
    if (data && data.folders && data.docs) db = data;
    else { db = buildDemo(); await saveNow(); }
    ensureSystemFolders();
    emit('load');
  }
  function ensureSystemFolders() {
    if (!db.folders.find(f => f.id === 'local')) db.folders.unshift({ id: 'local', name: 'Local', parentId: null, expanded: true, system: true });
    if (!db.folders.find(f => f.id === 'trash')) db.folders.push({ id: 'trash', name: 'Deleted Items', parentId: null, system: true });
  }
  async function saveNow() { if (idb) await idbPut('db', db); emit('saved'); }
  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 350); }

  // ---------- events & undo ----------
  function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function emit(type, detail) { listeners.forEach(fn => { try { fn(type, detail); } catch (e) { console.error(e); } }); }
  function checkpoint(label) { undoStack.push({ label, snap: JSON.stringify(db) }); if (undoStack.length > 30) undoStack.shift(); redoStack.length = 0; }
  function commit(type = 'change', detail) { save(); emit(type, detail); }
  function undo() { const u = undoStack.pop(); if (!u) return null; redoStack.push({ label: u.label, snap: JSON.stringify(db) }); db = JSON.parse(u.snap); commit('reload'); return u.label; }
  function redo() { const r = redoStack.pop(); if (!r) return null; undoStack.push({ label: r.label, snap: JSON.stringify(db) }); db = JSON.parse(r.snap); commit('reload'); return r.label; }
  const canUndo = () => undoStack.length > 0, canRedo = () => redoStack.length > 0;
  const undoLabel = () => undoStack.at(-1)?.label, redoLabel = () => redoStack.at(-1)?.label;

  // ---------- queries ----------
  const folder = id => db.folders.find(f => f.id === id);
  const doc = id => db.docs.find(d => d.id === id);
  const childFolders = pid => db.folders.filter(f => f.parentId === pid && f.id !== 'trash').sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const docsIn = fid => db.docs.filter(d => d.folderId === fid);
  function descendantIds(fid) { const out = [fid]; for (const c of db.folders.filter(f => f.parentId === fid)) out.push(...descendantIds(c.id)); return out; }
  function countIn(fid, deep = false) { if (!deep) return docsIn(fid).length; const ids = new Set(descendantIds(fid)); return db.docs.filter(d => ids.has(d.folderId)).length; }
  function unreadIn(fid) { return docsIn(fid).filter(d => d.unread).length; }
  function folderPath(fid) { const p = []; let f = folder(fid); while (f) { p.unshift(f.name); f = folder(f.parentId); } return p.join(' / '); }

  // ---------- mutations ----------
  function addFolder(name, parentId = 'local') { const f = { id: uid(), name, parentId, expanded: true }; db.folders.push(f); return f; }
  function addDoc(d, folderId) {
    const now = Date.now();
    const full = { id: uid(), created: now, modified: now, unread: true, description: '', organism: '', ...d, folderId: folderId || d.folderId || 'local' };
    db.docs.push(full); return full;
  }
  function touch(d) { d.modified = Date.now(); delete d._stats; }
  function removeDocs(ids, permanent) {
    for (const id of ids) {
      const d = doc(id); if (!d) continue;
      if (permanent || d.folderId === 'trash') db.docs = db.docs.filter(x => x.id !== id);
      else { d.prevFolder = d.folderId; d.folderId = 'trash'; }
    }
  }
  function restoreDocs(ids) { for (const id of ids) { const d = doc(id); if (d && d.folderId === 'trash') { d.folderId = folder(d.prevFolder) ? d.prevFolder : 'local'; delete d.prevFolder; } } }
  function emptyTrash() { db.docs = db.docs.filter(d => d.folderId !== 'trash'); }
  function removeFolder(fid) {
    const ids = descendantIds(fid);
    db.docs.forEach(d => { if (ids.includes(d.folderId)) { d.prevFolder = 'local'; d.folderId = 'trash'; } });
    db.folders = db.folders.filter(f => !ids.includes(f.id));
  }
  function replaceAll(data) { db = data; ensureSystemFolders(); }
  function exportJSON() { return JSON.stringify({ app: 'Helix Workbench', exported: new Date().toISOString(), ...db }, (k, v) => (k === '_stats' ? undefined : v)); }

  // ---------- derived statistics (cached) ----------
  function stats(d) {
    if (d._stats) return d._stats;
    let s = { length: 0, gc: null, n: 1, mol: d.molType || 'DNA', pairwise: null, identical: null, max: null, min: null };
    if (d.type === 'sequence') { const u = Bio.ungap(d.seq); s.length = u.length; s.gc = s.mol === 'Protein' ? null : Bio.gc(u); }
    else if (d.type === 'alignment') {
      const rows = d.rows; s.n = rows.length; s.mol = rows[0]?.molType || d.molType || 'DNA';
      const lens = rows.map(r => Bio.ungap(r.seq).length);
      s.length = d.ncols; s.max = Math.max(...lens); s.min = Math.min(...lens);
      const sub = d.subtype === 'contig' ? rows.filter(r => !r.ref) : rows;
      const c = Bio.consensus(sub, d.ncols);
      s.pairwise = c.pctPairwise; s.identical = c.pctIdenticalSites; s.gc = s.mol === 'Protein' ? null : Bio.gc(c.seq.replace(/N/g, ''));
    } else if (d.type === 'list') {
      const lens = d.seqs.map(r => Bio.ungap(r.seq).length); s.n = d.seqs.length; s.mol = d.seqs[0]?.molType || 'DNA';
      s.length = Math.max(0, ...lens); s.max = s.length; s.min = Math.min(...lens);
      s.gc = s.mol === 'Protein' ? null : Bio.gc(d.seqs.map(x => x.seq).join(''));
    } else if (d.type === 'tree') { s.n = Bio.leaves(Bio.parseNewick(d.newick)).length; s.mol = '—'; }
    else if (d.type === 'gel') { s.n = d.lanes.length; s.mol = 'DNA'; }
    else if (d.type === 'dotplot') { s.n = 2; s.length = Math.max(d.a.seq.length, d.b.seq.length); s.mol = 'DNA'; }
    else if (d.type === 'search') { s.n = d.hits.length; s.mol = d.molType || 'DNA'; }
    Object.defineProperty(d, '_stats', { value: s, enumerable: false, configurable: true, writable: true });
    return s;
  }

  // ---------- example data ----------
  // A synthetic teaching project: a small cloning vector carrying a reporter cassette, the
  // Sanger reads that cover it, and a set of marker-locus homologues. Every base below is
  // generated from a seeded random source, so it matches no real organism or construct.
  function buildDemo() {
    const R = Bio.rng(84127);
    const pick = s => s[Math.floor(R() * s.length)];
    const rand = n => { let o = ''; for (let i = 0; i < n; i++) o += pick('AACGGCCTTG'); return o; };
    const SENSE = Object.keys(Bio.CODE).filter(c => Bio.CODE[c] !== '*' && c !== 'ATG');
    const CUTTERS = /GAATTC|GGATCC|AAGCTT|CTGCAG|TCTAGA|GTCGAC|GGTACC|GAGCTC/;
    const cds = nAA => {
      let o = 'ATG';
      for (let i = 1; i < nAA; i++) { let c; do { c = pick(SENSE); } while (CUTTERS.test(o.slice(-5) + c)); o += c; }
      return o + pick(['TAA', 'TGA', 'TAG']);
    };
    const mutate = (s, rate, indel = 0) => {
      let o = '';
      for (const c of s) {
        const x = R();
        if (x < rate) o += pick('ACGT'.replace(c, ''));
        else if (x < rate + indel) continue;
        else if (x < rate + 2 * indel) o += c + pick('ACGT');
        else o += c;
      }
      return o;
    };
    const DAY = 86400000, t0 = Date.now() - 44 * DAY;
    const folders = [{ id: 'local', name: 'Local', parentId: null, expanded: true, system: true }];
    const docs = [];
    const F = (name, parentId = 'local', extra = {}) => { const f = { id: uid(), name, parentId, expanded: true, ...extra }; folders.push(f); return f.id; };
    const D = (o, fid, dt = 0) => { const d = { id: uid(), created: t0 + dt, modified: t0 + dt, unread: false, description: '', organism: '', ...o, folderId: fid }; docs.push(d); return d; };

    // --- the reporter cassette that gets cloned into the vector ---
    const cassette = [
      ['transcriptional regulator', 118],
      ['fluorescent reporter', 238],
      ['hypothetical protein', 84],
      ['aminoglycoside resistance marker', 271],
      ['membrane anchor protein', 152],
    ];
    let insert = rand(55);
    const insAnn = [];
    for (const [product, aa] of cassette) {
      const st = insert.length;
      insert += cds(aa);
      insAnn.push({ name: product.split(' ')[0], type: 'gene', start: st, end: insert.length, strand: 1 });
      insAnn.push({ name: product + ' CDS', type: 'CDS', start: st, end: insert.length, strand: 1, qualifiers: { product } });
      insert += rand(28 + Math.floor(R() * 55));
    }
    insert += rand(42);

    // --- a conventional small cloning vector around it ---
    const MCS_A = 'GAATTCGAGCTCGGTACCCGGGGATCC', MCS_B = 'GTCGACCTGCAGGCATGCAAGCTT';
    const lacP = 'TTTACACTTTATGCTTCCGGCTCGTATGTTGTGTGGAATTGTGAGCGGATAACAATTTCACACAGGAAACAGCT';
    const ampP = 'TTCAAATATGTATCCGCTCATGAGACAATAACCCTGATAAATGCTTCAATAATATTGAAAAAGGAAGAGT';
    const lacZa = cds(78), ampR = cds(286), ori = rand(589);
    const parts = [];
    let vec = '';
    const addPart = (seq, ann) => { const st = vec.length; vec += seq; if (ann) parts.push({ ...ann, start: st, end: vec.length }); };
    addPart(rand(138));
    addPart(lacP, { name: 'lac promoter', type: 'promoter', strand: 1 });
    addPart(rand(12));
    const lacStart = vec.length;
    addPart(lacZa.slice(0, 60));
    addPart(MCS_A, { name: 'MCS', type: 'misc_feature', strand: 1 });
    const insertAt = vec.length;
    addPart(MCS_B);
    addPart(lacZa.slice(60));
    parts.push({ name: 'lacZα', type: 'CDS', strand: 1, start: lacStart, end: vec.length });
    addPart(rand(178));
    addPart(ori, { name: 'ori', type: 'rep_origin', strand: -1 });
    addPart(rand(122));
    addPart(ampP, { name: 'AmpR promoter', type: 'promoter', strand: -1 });
    addPart(Bio.revcomp(ampR), { name: 'AmpR', type: 'CDS', strand: -1 });
    addPart(rand(216));

    const fProj = F('Example project'), fClones = F('Clones', fProj), fReads = F('Sanger reads', fProj), fAsm = F('Assemblies', fProj);
    const fRef = F('Reference'), fPhy = F('Phylogeny');

    const clones = [];
    const clone = n => 'pDEX-' + String(n).padStart(2, '0');
    for (let k = 0; k < 6; k++) {
      const truncated = k === 3;
      const ins = truncated ? mutate(insert.slice(0, 2300), 0.004) : mutate(insert, 0.003);
      const seq = vec.slice(0, insertAt) + ins + vec.slice(insertAt);
      const L = ins.length;
      const ann = parts.map(p => {
        const shift = p.start >= insertAt ? L : 0;
        const end = p.end > insertAt && p.start < insertAt ? p.end + L : p.end + shift;
        return { ...p, start: p.start + shift, end };
      });
      insAnn.forEach(a => { if (a.end <= L) ann.push({ ...a, start: a.start + insertAt, end: a.end + insertAt }); });
      const d = D({
        type: 'sequence', name: clone(k + 1), seq, molType: 'DNA', topology: 'circular', annotations: ann,
        organism: 'synthetic construct',
        description: truncated ? 'Cloning vector, truncated cassette' : 'Cloning vector + reporter cassette',
      }, fClones, k * 60000);
      clones.push({ d, ins });
      const x0 = Math.max(0, insertAt - 240), x1 = Math.min(seq.length, insertAt + L + 290);
      D({
        type: 'sequence', name: `${clone(k + 1)} insert region`, seq: seq.slice(x0, x1), molType: 'DNA', topology: 'linear',
        annotations: ann.filter(a => a.start >= x0 && a.end <= x1).map(a => ({ ...a, start: a.start - x0, end: a.end - x0 })),
        description: 'Cassette with flanking vector',
      }, fClones, 11 * DAY + k * 60000);
    }

    // --- Sanger reads tiling the cassette of the first four clones ---
    const reads = [];
    for (let k = 0; k < 19; k++) {
      const c = clones[k % 4];
      const st = Math.max(0, Math.floor(R() * (c.ins.length - 700)));
      let s = mutate(c.ins.slice(st, st + 650 + Math.floor(R() * 240)), 0.006, 0.002);
      const rev = k % 3 === 1;
      if (rev) s = Bio.revcomp(s);
      const name = `${clone((k % 4) + 1)} ${rev ? 'R' : 'F'}${Math.floor(k / 4) + 1}`;
      reads.push({ name, seq: s, strand: rev ? -1 : 1 });
      D({ type: 'sequence', name, seq: s, molType: 'DNA', topology: 'linear', annotations: [], readDirection: rev ? 'reverse' : 'forward', description: 'Sanger read' }, fReads, 5 * DAY + k * 30000);
    }

    // One read also carries a synthetic trace, so the chromatogram view has something to show.
    const makeTrace = (seq, rng) => {
      const spacing = 12, n = seq.length, samples = n * spacing + 40, order = 'GATC';
      const traces = {}; for (const b of order) traces[b] = new Array(samples).fill(0);
      const peaks = [], quality = [];
      for (let i = 0; i < n; i++) {
        const centre = 20 + i * spacing;
        const decay = i < 22 ? i / 22 : i > n - 70 ? Math.max(0.12, (n - i) / 70) : 1;
        const height = 420 + rng() * 520 * decay;
        peaks.push(centre);
        quality.push(Math.max(4, Math.round(Math.min(58, 12 + 46 * decay - rng() * 7))));
        const main = seq[i];
        for (const b of order) {
          const amp = b === main ? height : height * 0.035 * rng();
          for (let dd = -6; dd <= 6; dd++) {
            const v = Math.round(amp * Math.exp(-(dd * dd) / 5.5));
            const k = centre + dd;
            if (k >= 0 && k < samples && v > traces[b][k]) traces[b][k] = v;
          }
        }
      }
      return { seq, peaks, quality, traces, order };
    };
    const traceRead = docs.find(x => x.readDirection === 'forward');
    if (traceRead) {
      const t = makeTrace(traceRead.seq, R);
      traceRead.trace = t;
      traceRead.description = 'Sanger read with chromatogram';
      traceRead.traceTrim = Bio.trimByQuality(t.quality, 20, 10);
    }

    const refDoc = D({
      type: 'sequence', name: 'Reporter cassette', seq: insert, molType: 'DNA', topology: 'linear',
      annotations: insAnn.map(a => ({ ...a })), organism: 'synthetic construct',
      description: 'Reference — designed expression cassette',
    }, fRef, -DAY);

    const asm = Bio.mapToReference(refDoc.name, insert, reads);
    const rows = [{ name: refDoc.name, start: 0, seq: asm.refRow, strand: 1, ref: true, annotations: insAnn.map(a => ({ ...a })) }];
    asm.rows.forEach(r => rows.push({ name: r.name, start: r.start, seq: r.seq, strand: r.strand }));
    D({
      type: 'alignment', subtype: 'contig', name: 'reads assembled to reporter cassette',
      description: `${asm.rows.length} reads mapped to ${refDoc.name}`,
      rows, ncols: asm.ncols, molType: 'DNA', unread: true,
    }, fAsm, 6 * DAY);

    const reporter = insert.slice(insAnn[3].start, insAnn[3].end);
    D({
      type: 'sequence', name: 'Fluorescent reporter (translation)', seq: Bio.translate(reporter), molType: 'Protein',
      topology: 'linear', annotations: [], description: 'Translated from the reporter cassette',
    }, fRef, -DAY + 4000);

    // --- marker-locus homologues for the phylogeny example ---
    const strains = ['Strain A', 'Strain B', 'Strain C', 'Strain D', 'Strain E', 'Strain F'];
    const ancestor = reporter.slice(0, 900);
    const cladeI = mutate(ancestor, 0.04), cladeII = mutate(ancestor, 0.05, 0.002);
    const homologs = strains.map((n, i) => ({ name: n, seq: mutate(i < 3 ? cladeI : cladeII, 0.012 + i * 0.004, 0.001) }));
    homologs.forEach((h, i) => D({
      type: 'sequence', name: h.name + ' marker locus', seq: h.seq, molType: 'DNA', topology: 'linear',
      annotations: [], description: 'Marker locus fragment',
    }, fPhy, 18 * DAY + i * 1000));
    const msa = Bio.multipleAlign(homologs);
    D({
      type: 'alignment', subtype: 'msa', name: 'marker locus alignment',
      description: `${homologs.length} sequences, center-star alignment`,
      rows: msa.rows.map(r => ({ ...r, name: r.name + ' marker locus' })), ncols: msa.ncols, molType: 'DNA',
    }, fPhy, 19 * DAY);
    const tree = Bio.neighborJoining(homologs.map(h => h.name), Bio.distanceMatrix(msa.rows));
    D({
      type: 'tree', name: 'marker locus tree', newick: Bio.toNewick(tree),
      method: 'Neighbor-Joining', description: `${homologs.length} taxa`,
    }, fPhy, 19 * DAY + 5000);

    const enzymes = ['EcoRI', 'HindIII'];
    D({
      type: 'gel', name: 'EcoRI + HindIII digest', enzymes, description: 'Virtual digest of the first four clones',
      lanes: clones.slice(0, 4).map(c => ({ name: c.d.name, sizes: Bio.digest(c.d.seq, true, enzymes).fragments.map(f => f.length) })),
    }, fClones, 7 * DAY);

    folders.push({ id: 'trash', name: 'Deleted Items', parentId: null, system: true });
    return { version: 1, folders, docs };
  }

  return {
    get db() { return db; }, load, save, saveNow, on, emit, checkpoint, commit, undo, redo, canUndo, canRedo, undoLabel, redoLabel,
    folder, doc, childFolders, docsIn, countIn, unreadIn, folderPath, descendantIds, addFolder, addDoc, touch, removeDocs, restoreDocs, emptyTrash, removeFolder,
    replaceAll, exportJSON, stats, uid, buildDemo, get persistent() { return persistent; },
  };
})();
