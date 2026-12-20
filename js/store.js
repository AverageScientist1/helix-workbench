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

  // ---------- example project ----------
  // Built from public reference records (see js/examples.js for the accessions). The
  // construct is assembled here by the application's own digest and ligation; the reads
  // and the chromatogram are simulated from it and labelled as such.
  function buildDemo() {
    const E = typeof EXAMPLES !== 'undefined' ? EXAMPLES : null;
    if (!E) return { version: 1, folders: [{ id: 'local', name: 'Local', parentId: null, expanded: true, system: true }, { id: 'trash', name: 'Deleted Items', parentId: null, system: true }], docs: [] };
    const DAY = 86400000, t0 = Date.now() - 30 * DAY;
    const folders = [{ id: 'local', name: 'Local', parentId: null, expanded: true, system: true }];
    const docs = [];
    const F = (name, parentId = 'local') => { const f = { id: uid(), name, parentId, expanded: true }; folders.push(f); return f.id; };
    const D = (o, fid, dt = 0) => { const d = { id: uid(), created: t0 + dt, modified: t0 + dt, unread: false, description: '', organism: '', ...o, folderId: fid }; docs.push(d); return d; };

    const fVec = F('Vectors'), fClone = F('Cloning'), fReads = F('Sanger reads', fClone), fAsm = F('Assembly', fClone), fRrna = F('16S rRNA');

    for (const v of E.vectors) {
      D({
        type: 'sequence', name: v.name, seq: v.seq, molType: 'DNA', topology: 'circular',
        annotations: v.annotations.map(a => ({ ...a })),
        organism: 'cloning vector', description: `${v.description} · ${v.accession}`,
        notes: v.computed
          ? `Sequence from NCBI ${v.accession}. That record carries no feature table, so these landmarks were found by this application: library elements it recognises, open reading frames of 80 codons or more, and the unique cutters of the polylinker.`
          : `Sequence and features from NCBI ${v.accession}.`,
      }, fVec, v.name === 'pUC19' ? 0 : 60000);
    }

    D({
      type: 'sequence', name: 'GFP coding sequence', seq: E.gfp.cds, molType: 'DNA', topology: 'linear',
      annotations: [{ name: 'GFP', type: 'CDS', start: 0, end: E.gfp.cds.length, strand: 1 }],
      organism: E.gfp.organism, description: `${E.gfp.description} · ${E.gfp.accession}`,
      notes: `Coding sequence taken from the CDS feature of NCBI ${E.gfp.accession}.`,
    }, fClone, 2 * DAY);
    D({
      type: 'sequence', name: 'GFP protein', seq: E.gfp.protein, molType: 'Protein', topology: 'linear',
      annotations: [], organism: E.gfp.organism, description: 'Translated from the GFP coding sequence',
    }, fClone, 2 * DAY + 1000);

    const construct = D({
      type: 'sequence', name: 'pUC19-GFP', seq: E.construct.seq, molType: 'DNA', topology: 'circular',
      annotations: E.construct.annotations.map(a => ({ ...a })), organism: 'cloning vector',
      description: 'pUC19 cut with EcoRI and BamHI, ligated to the GFP coding sequence',
      notes: 'Assembled by this application: pUC19 and a flanked GFP coding sequence were each digested with EcoRI and BamHI, and the fragments whose overhangs anneal were joined.',
    }, fClone, 3 * DAY);

    const reads = [];
    E.reads.forEach((r, i) => {
      reads.push({ name: r.name, seq: r.seq, strand: r.reverse ? -1 : 1 });
      const d = { type: 'sequence', name: r.name, seq: r.seq, molType: 'DNA', topology: 'linear', annotations: [], readDirection: r.reverse ? 'reverse' : 'forward', description: 'Simulated Sanger read over the GFP insert' };
      if (i === 0 && E.trace) {
        d.trace = E.trace;
        d.description = 'Simulated Sanger read with chromatogram';
        d.traceTrim = Bio.trimByQuality(E.trace.quality, 20, 10);
      }
      D(d, fReads, 4 * DAY + i * 30000);
    });

    const insert = E.construct.seq.slice(E.construct.insertStart, E.construct.insertStart + E.construct.insertLength);
    const refDoc = D({
      type: 'sequence', name: 'GFP insert', seq: insert, molType: 'DNA', topology: 'linear',
      annotations: [{ name: 'GFP', type: 'CDS', start: 10, end: 10 + E.gfp.cds.length, strand: 1 }],
      description: 'The cloned region of pUC19-GFP, used as the mapping reference',
    }, fAsm, 5 * DAY - 1000);
    const asm = Bio.mapToReference(refDoc.name, insert, reads);
    D({
      type: 'alignment', subtype: 'contig', name: 'reads mapped to the GFP insert',
      description: `${asm.rows.length} simulated reads mapped to ${refDoc.name}`,
      rows: [{ name: refDoc.name, start: 0, seq: asm.refRow, strand: 1, ref: true, annotations: refDoc.annotations.map(a => ({ ...a })) }, ...asm.rows],
      ncols: asm.ncols, molType: 'DNA', unread: true,
    }, fAsm, 5 * DAY);

    const rrna = E.ribosomal.map(r => ({ name: r.organism, seq: r.seq }));
    E.ribosomal.forEach((r, i) => D({
      type: 'sequence', name: r.organism, seq: r.seq, molType: 'DNA', topology: 'linear', annotations: [],
      organism: r.organism, description: `16S ribosomal RNA gene · ${r.accession}`,
    }, fRrna, 8 * DAY + i * 1000));
    const msa = Bio.multipleAlign(rrna, { thorough: true });
    D({
      type: 'alignment', subtype: 'msa', name: '16S rRNA alignment',
      description: `${rrna.length} ribosomal RNA genes, centre-star alignment`,
      rows: msa.rows, ncols: msa.ncols, molType: 'DNA',
    }, fRrna, 9 * DAY);
    const tree = Bio.neighborJoining(rrna.map(r => r.name), Bio.distanceMatrix(msa.rows));
    D({
      type: 'tree', name: '16S rRNA tree', newick: Bio.toNewick(Bio.rerootTree(tree, 'outgroup', 'Archaeoglobus fulgidus')),
      method: 'Neighbor-Joining, Jukes-Cantor, rooted on the archaeon',
      description: `${rrna.length} taxa`,
    }, fRrna, 9 * DAY + 5000);

    const enzymes = ['EcoRI', 'HindIII'];
    D({
      type: 'gel', name: 'EcoRI + HindIII digest', enzymes,
      description: 'Virtual digest of the vectors and the construct',
      lanes: [...E.vectors.map(v => ({ name: v.name, sizes: Bio.digest(v.seq, true, enzymes).fragments.map(f => f.length) })),
        { name: 'pUC19-GFP', sizes: Bio.digest(E.construct.seq, true, enzymes).fragments.map(f => f.length) }],
    }, fClone, 6 * DAY);

    folders.push({ id: 'trash', name: 'Deleted Items', parentId: null, system: true });
    return { version: 2, folders, docs };
  }

  return {
    get db() { return db; }, load, save, saveNow, on, emit, checkpoint, commit, undo, redo, canUndo, canRedo, undoLabel, redoLabel,
    folder, doc, childFolders, docsIn, countIn, unreadIn, folderPath, descendantIds, addFolder, addDoc, touch, removeDocs, restoreDocs, emptyTrash, removeFolder,
    replaceAll, exportJSON, stats, uid, buildDemo, get persistent() { return persistent; },
  };
})();
