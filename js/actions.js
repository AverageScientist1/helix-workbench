/* Helix Workbench — commands */
'use strict';
(() => {
  const { $, $$, S, F, cmd, run, toast, dialog, confirmDlg, showText, copyText, busy, selDocs, curDoc, curSeqDoc, seqRecords, addDocs, afterChange, targetFolder } = App;
  const esc = Views.esc, fmt = Views.fmt;
  const V = () => App.viewer;
  const has = n => () => S.sel.length >= n;
  const seqDocs = () => selDocs().filter(d => d.type === 'sequence');
  const dnaDocs = () => seqDocs().filter(d => d.molType !== 'Protein');
  const protDocs = () => seqDocs().filter(d => d.molType === 'Protein');
  const alnDoc = () => { const d = curDoc(); return d && d.type === 'alignment' ? d : null; };
  const vsel = () => { const v = V(); const i = v?.selectionInfo(); return i && i.cols > 0 ? i : null; };
  const now = () => new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const mirror = (anns, L) => (anns || []).map(a => ({ ...a, start: L - a.end, end: L - a.start, strand: -(a.strand || 1) }));
  const inRegion = (anns, s, e) => (anns || []).filter(a => a.start >= s && a.end <= e).map(a => ({ ...a, start: a.start - s, end: a.end - s }));
  const scoring = () => ({ match: S.align.match, mismatch: S.align.mismatch, gapOpen: S.align.gapOpen, gapExtend: S.align.gapExtend });
  const rec2doc = (r, extra = {}) => ({ type: 'sequence', name: r.name, seq: r.seq, molType: r.molType || Bio.guessMolType(r.seq), topology: r.topology || 'linear', annotations: r.annotations || [], description: r.description || '', ...extra });

  // ============ File ============
  cmd('newFolder', 'New Folder…', () => dialog({ title: 'New Folder', body: F.text('name', 'Folder name', 'New folder') + F.note(`Created inside <b>${esc(Store.folder(targetFolder()).name)}</b>.`), buttons: [{ label: 'Cancel' }, { label: 'Create', primary: true, action: api => { const n = api.vals().name.trim(); if (!n) return false; Store.checkpoint('New folder'); const p = Store.folder(targetFolder()); p.expanded = true; const f = Store.addFolder(n, p.id); Store.commit(); App.openFolder(f.id); } }] }), { key: 'Ctrl+Shift+N' });
  cmd('newSequence', 'New Sequence…', () => dialog({
    title: 'New Sequence', wide: true,
    body: F.row(F.text('name', 'Name', 'Untitled sequence'), F.select('mol', 'Type', [['auto', 'Detect automatically'], ['DNA', 'Nucleotide (DNA)'], ['RNA', 'Nucleotide (RNA)'], ['Protein', 'Protein']], 'auto'), F.select('topology', 'Topology', ['linear', 'circular'], 'linear')) + F.text('description', 'Description', '') + F.area('seq', 'Residues (FASTA headers, numbers and spaces are ignored)', '', 'ATGGCTAGCAAAGGAGAAGAACTTTTCACTGGAGTTGTCCCAATTC…'),
    buttons: [{ label: 'Cancel' }, { label: 'Create', primary: true, action: api => {
      const v = api.vals(); let raw = v.seq.replace(/^>.*$/gm, ''); const mol = v.mol === 'auto' ? Bio.guessMolType(raw.replace(/[\s\d]/g, '')) : v.mol; const seq = Bio.clean(raw, mol === 'Protein');
      if (!seq) { toast('Enter some residues first.', true); return false; }
      Store.checkpoint('New sequence'); addDocs([{ type: 'sequence', name: v.name.trim() || 'Untitled sequence', description: v.description, seq, molType: mol, topology: mol === 'Protein' ? 'linear' : v.topology, annotations: [] }]); toast(`Created ${fmt(seq.length)} ${mol === 'Protein' ? 'aa' : 'bp'} sequence`);
    } }],
  }), { key: 'Ctrl+Alt+N' });
  const userFolder = () => { const f = Store.folder(S.folderId); return f && !f.system; };
  cmd('renameFolder', 'Rename Folder…', () => App.renameFolderInline(S.folderId), { enabled: userFolder });
  cmd('folderColor', 'Set Folder Color…', () => colorDlg('Folder color', Store.folder(S.folderId).color, c => { Store.checkpoint('Folder color'); Store.folder(S.folderId).color = c || undefined; Store.commit(); App.renderTree(); }), { enabled: userFolder });
  cmd('moveFolder', 'Move Folder…', () => {
    const fid = S.folderId, banned = new Set(Store.descendantIds(fid)); const opts = [];
    const walk = (id, depth) => { if (banned.has(id)) return; opts.push([id, ' '.repeat(depth) + Store.folder(id).name]); Store.childFolders(id).forEach(c => walk(c.id, depth + 1)); }; walk('local', 0);
    dialog({ title: 'Move Folder', body: F.select('to', `Move “${esc(Store.folder(fid).name)}” into`, opts, Store.folder(fid).parentId), buttons: [{ label: 'Cancel' }, { label: 'Move', primary: true, action: api => { Store.checkpoint('Move folder'); Store.folder(fid).parentId = api.vals().to; Store.commit(); App.renderTree(); } }] });
  }, { enabled: userFolder });
  cmd('deleteDocs', 'Delete Document', async () => {
    const ids = [...S.sel]; if (S.folderId === 'trash') return run('eraseDocs');
    Store.checkpoint('Delete documents'); Store.removeDocs(ids); Store.commit(); toast(`Moved ${ids.length} document${ids.length > 1 ? 's' : ''} to Deleted Items — Ctrl+Z to undo`); afterChange([]);
  }, { key: 'Del', enabled: has(1) });
  cmd('eraseDocs', 'Erase Document Permanently…', async () => { const ids = [...S.sel]; if (!(await confirmDlg('Erase permanently', `Erase ${ids.length} document${ids.length > 1 ? 's' : ''} permanently? This skips Deleted Items.`, 'Erase', true))) return; Store.checkpoint('Erase documents'); Store.removeDocs(ids, true); Store.commit(); afterChange([]); }, { key: 'Shift+Del', enabled: has(1) });
  cmd('restoreDocs', 'Restore from Deleted Items', () => { Store.checkpoint('Restore documents'); Store.restoreDocs(S.sel); Store.commit(); toast('Restored'); afterChange([]); }, { enabled: () => S.folderId === 'trash' && S.sel.length > 0 });
  cmd('emptyTrash', 'Erase All Deleted Items…', async () => { const n = Store.docsIn('trash').length; if (!(await confirmDlg('Erase all deleted items', `Permanently erase ${n} document${n === 1 ? '' : 's'} in Deleted Items?`, 'Erase all', true))) return; Store.checkpoint('Empty Deleted Items'); Store.emptyTrash(); Store.commit(); afterChange([]); }, { enabled: () => Store.docsIn('trash').length > 0 });
  cmd('save', 'Save', async () => { await Store.saveNow(); toast(Store.persistent ? 'Saved' : 'Browser storage is blocked here; use File → Back Up Data to keep your work', !Store.persistent); }, { key: 'Ctrl+S' });
  cmd('saveAs', 'Save As (Duplicate)…', () => {
    const ds = selDocs(); if (ds.length > 1) { Store.checkpoint('Duplicate'); addDocs(ds.map(d => ({ ...JSON.parse(JSON.stringify(d)), id: undefined, name: d.name + ' copy' }))); return; }
    dialog({ title: 'Save As', body: F.text('name', 'New document name', ds[0].name + ' copy'), buttons: [{ label: 'Cancel' }, { label: 'Save', primary: true, action: api => { Store.checkpoint('Save as'); const c = JSON.parse(JSON.stringify(ds[0])); delete c.id; c.name = api.vals().name || c.name; addDocs([c], ds[0].folderId); } }] });
  }, { key: 'Ctrl+Shift+S', enabled: has(1) });
  cmd('backup', 'Back Up Data…', () => showText(`Back up (${Store.db.docs.length} documents)`, Store.exportJSON(), `helix-backup-${new Date().toISOString().slice(0, 10)}.json`), { key: 'Ctrl+Shift+B' });
  cmd('restoreBackup', 'Restore Backup…', () => dialog({
    title: 'Restore Backup', wide: true, body: `<p>Choose a backup file (.json) made with Back Up Data, or paste its contents below.</p><label class="fld"><span>Backup file</span><input type="file" name="file" accept=".json,application/json"></label>` + F.area('json', 'Or paste backup JSON', ''),
    buttons: [{ label: 'Cancel' }, { label: 'Restore', primary: true, action: async api => { const f = $('input[type=file]', api.form).files[0]; let txt = f ? await f.text() : api.vals().json; try { const data = JSON.parse(txt); if (!data.folders || !data.docs) throw new Error(); api.close(); await App.restoreFrom(data); } catch (e) { toast('That is not a Helix Workbench backup.', true); return false; } } }],
  }));
  cmd('importFile', 'From File…', () => $('#fileInput').click(), { key: 'Ctrl+O' });
  cmd('importPaste', 'From Text / Clipboard…', () => pasteDialog(false));
  function pasteDialog(rc) {
    dialog({ title: rc ? 'Paste Reverse Complement' : 'Import from Text', wide: true, body: F.text('name', 'Name (used for plain sequences)', 'Pasted sequence') + F.area('text', 'FASTA, GenBank, FASTQ, Newick or plain sequence', '') + F.check('rc', 'Reverse complement nucleotide sequences', rc) + F.note('Tip: you can also press Ctrl+V anywhere outside a text box to import whatever is on your clipboard.'),
      buttons: [{ label: 'Cancel' }, { label: 'Import', primary: true, action: api => { const v = api.vals(); if (!v.text.trim()) return false; return App.importText(v.text, v.name, v.rc) > 0; } }] });
  }
  cmd('resetDemo', 'Load Example Data…', async () => { if (!(await confirmDlg('Load example data', 'Replace everything in this workspace with the example plasmid project? Undo can bring the current workspace back.', 'Load examples', true))) return; Store.checkpoint('Load example data'); Store.replaceAll(Store.buildDemo()); Store.commit('reload'); App.openFolder('local'); });
  cmd('exportFasta', 'Export as FASTA…', () => { const r = seqRecords(); showText(`FASTA (${r.length} sequences)`, r.map(x => Bio.toFasta(x.name, x.seq)).join(''), (selDocs()[0]?.name || 'sequences').replace(/\W+/g, '_') + '.fasta'); }, { enabled: () => seqRecords().length > 0 });
  cmd('exportGenBank', 'Export as GenBank…', () => { const ds = seqDocs(); showText(`GenBank (${ds.length})`, ds.map(Bio.toGenBank).join(''), ds[0].name.replace(/\W+/g, '_') + '.gb'); }, { enabled: () => seqDocs().length > 0 });
  cmd('exportNewick', 'Export Tree as Newick…', () => { const ds = selDocs().filter(d => d.type === 'tree'); showText('Newick', ds.map(d => d.newick).join('\n'), ds[0].name.replace(/\W+/g, '_') + '.nwk'); }, { enabled: () => selDocs().some(d => d.type === 'tree') });
  cmd('exportCsv', 'Export Document Table (CSV)…', () => {
    const ds = selDocs().length ? selDocs() : Store.docsIn(S.folderId);
    const head = ['Name', 'Description', 'Type', 'Length', '%GC', 'Topology', '# Sequences', 'Molecule', '% Pairwise identity', 'Modified'];
    const rows = ds.map(d => { const s = Store.stats(d); return [d.name, d.description || '', App.kindName(d), s.length, s.gc == null ? '' : (s.gc * 100).toFixed(1), d.topology || '', s.n, s.mol, s.pairwise == null ? '' : (s.pairwise * 100).toFixed(1), new Date(d.modified).toISOString()]; });
    showText('Documents (CSV)', [head, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'), 'documents.csv');
  });
  cmd('saveImage', 'Save As Image File…', () => {
    const cv = App.mapView?.cv || $('#viewMain .sv-canvas'); if (!cv) return toast('Open a sequence, contig or map view first.', true);
    const url = cv.toDataURL('image/png');
    dialog({ title: 'View image', wide: true, body: `<img src="${url}" alt="Snapshot of the current view" style="border:1px solid var(--line);border-radius:6px;max-width:100%">${App.embedded ? F.note('Right-click the image to copy or save it.') : ''}`, buttons: [...(App.embedded ? [] : [{ label: 'Download PNG', action: () => { const a = document.createElement('a'); a.href = url; a.download = (curDoc()?.name || 'view').replace(/\W+/g, '_') + '.png'; a.click(); return false; } }]), { label: 'Close', primary: true }] });
  }, { key: 'Ctrl+Alt+S', enabled: () => !!(V() || App.mapView) });
  function colorDlg(title, cur, apply) {
    const C = ['', '#e8590c', '#f2cf4a', '#63b86a', '#4fb3bf', '#4a86e8', '#9775fa', '#e8558a', '#868e96'];
    let pick = cur || '';
    const dlg = dialog({ title, body: `<div class="swatches">${C.map(c => `<button type="button" data-c="${c}" class="${c === pick ? 'on' : ''}" style="background:${c || 'linear-gradient(135deg,var(--panel) 45%,var(--bad) 50%,var(--panel) 55%)'}" title="${c || 'None'}"></button>`).join('')}</div>`, buttons: [{ label: 'Cancel' }, { label: 'Apply', primary: true, action: () => apply(pick) }] });
    dlg.form.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { pick = b.dataset.c; $$('[data-c]', dlg.form).forEach(x => x.classList.toggle('on', x === b)); } });
  }

  // ============ Edit ============
  cmd('undo', () => 'Undo' + (Store.undoLabel() ? ' ' + Store.undoLabel() : ''), () => { const l = Store.undo(); if (l) toast('Undid ' + l); }, { key: 'Ctrl+Z', enabled: Store.canUndo });
  cmd('redo', () => 'Redo' + (Store.redoLabel() ? ' ' + Store.redoLabel() : ''), () => { const l = Store.redo(); if (l) toast('Redid ' + l); }, { key: 'Ctrl+Y', enabled: Store.canRedo });
  cmd('copy', 'Copy', () => {
    const v = V(), i = vsel();
    if (i && document.activeElement === v.sc) {
      if (i.r0 >= 0 && i.r1 > i.r0) { const t = v.m.rows.slice(i.r0, i.r1 + 1).map(r => '>' + r.name + '\n' + Bio.ungap(r.seq.slice(Math.max(0, i.c0 - r.start), Math.max(0, i.c1 - r.start)))).join('\n'); copyText(t); }
      else copyText(i.text); return;
    }
    const recs = seqRecords(); const text = recs.map(r => Bio.toFasta(r.name, r.seq)).join('');
    S.clipboardDocs = { ids: [...S.sel], text, cut: false }; copyText(text || selDocs().map(d => d.name).join('\n'));
  }, { key: 'Ctrl+C', enabled: () => S.sel.length > 0 });
  cmd('cut', 'Cut', () => {
    const v = V(), i = vsel(), d = curSeqDoc();
    if (i && d && S.view.editing) { copyText(i.text); Store.checkpoint('Cut'); App.editSequence(d, i.c0, i.c1, ''); v.invalidate(); v.setDoc(d, true); v.sel = null; v.afterSel(); return; }
    const text = seqRecords().map(r => Bio.toFasta(r.name, r.seq)).join(''); S.clipboardDocs = { ids: [...S.sel], text, cut: true }; copyText(text); toast('Paste (Ctrl+V) in another folder to move the documents');
  }, { key: 'Ctrl+X', enabled: () => S.sel.length > 0 });
  cmd('paste', 'Paste', () => { if (S.clipboardDocs) App.pasteDocs(); else pasteDialog(false); }, { key: 'Ctrl+V' });
  cmd('pasteRC', 'Paste Reverse Complement…', () => pasteDialog(true));
  cmd('deleteSel', 'Delete', () => { const v = V(), i = vsel(), d = curSeqDoc(); if (i && d && S.view.editing) { Store.checkpoint('Delete residues'); App.editSequence(d, i.c0, i.c1, ''); v.invalidate(); v.setDoc(d, true); v.caret = i.c0; v.sel = { r0: 0, r1: 0, c0: i.c0, c1: i.c0 }; v.afterSel(); } else run('deleteDocs'); }, { enabled: has(1) });
  cmd('selectAll', 'Select All', () => { const v = V(); if (v && document.activeElement === v.sc) { v.sel = { r0: -1, r1: -1, c0: 0, c1: v.m.ncols }; v.afterSel(); } else App.select(Store.docsIn(S.folderId).filter(d => !S.filter || d.name.toLowerCase().includes(S.filter)).map(d => d.id)); }, { key: 'Ctrl+A' });
  cmd('markRead', 'Mark Document Read', () => { selDocs().forEach(d => { d.unread = false; }); Store.commit(); App.renderTree(); App.renderTable(); }, { key: 'Ctrl+R', enabled: () => selDocs().some(d => d.unread) });
  cmd('markUnread', 'Mark Document Unread', () => { selDocs().forEach(d => { d.unread = true; }); Store.commit(); App.renderTree(); App.renderTable(); }, { key: 'Ctrl+U', enabled: () => selDocs().some(d => !d.unread) });
  cmd('docColor', 'Set Document Color…', () => colorDlg('Document color', selDocs()[0].color, c => { Store.checkpoint('Document color'); selDocs().forEach(d => { d.color = c || undefined; }); Store.commit(); App.renderTable(); }), { enabled: has(1) });
  cmd('find', 'Find in Document…', () => {
    const v = V();
    if (!v) { $('#filterBox').focus(); return; }
    const prot = v.m.protein;
    dialog({ title: 'Find in Document', body: F.text('q', prot ? 'Residues or motif' : 'Sequence or motif (IUPAC codes like N, R, Y allowed)', S.findQuery) + F.row(F.num('mm', 'Mismatches allowed', 0, { min: 0, max: 5 }), F.select('scope', 'Search', [['all', 'All sequences'], ['sel', 'Selected sequence only']], 'all')) + (prot ? '' : F.check('both', 'Search both strands', true)) + F.check('ann', 'Also match annotation names', true),
      buttons: [{ label: 'Cancel' }, { label: 'Find', primary: true, action: api => {
        const o = api.vals(); S.findQuery = o.q.trim(); if (!S.findQuery) return false;
        const out = []; const rows = v.m.rows;
        const idxs = o.scope === 'sel' && v.sel?.r0 >= 0 ? [v.sel.r0] : rows.map((_, i) => i);
        for (const ri of idxs) {
          const r = rows[ri], u = Bio.ungap(r.seq), cm = v.colMap(r);
          if (/^[A-Za-z*]+$/.test(S.findQuery)) for (const h of Bio.findMotif(u, S.findQuery, { bothStrands: o.both, mismatches: o.mm || 0, protein: prot })) out.push({ ri, c0: cm[h.start], c1: cm[h.end - 1] + 1 });
          if (o.ann) for (const a of r.annotations || []) if ((a.name || '').toLowerCase().includes(S.findQuery.toLowerCase())) { const c = v.annCols(r, a); out.push({ ri, ...c }); }
        }
        out.sort((a, b) => a.c0 - b.c0 || a.ri - b.ri);
        v.setMatches(out); toast(out.length ? `${out.length} match${out.length > 1 ? 'es' : ''} — F3 for next, Shift+F3 for previous` : `“${S.findQuery}” was not found`, !out.length);
      } }] });
  }, { key: 'Ctrl+F' });
  cmd('findNext', 'Find Next', () => { const v = V(); if (v?.matches.length) v.gotoMatch(v.matchIdx + 1); else run('find'); }, { key: 'F3' });
  cmd('findPrev', 'Find Previous', () => { const v = V(); if (v?.matches.length) v.gotoMatch(v.matchIdx - 1); else run('find'); }, { key: 'Shift+F3' });
  cmd('findDuplicates', 'Find Duplicates…', () => {
    const pool = (S.sel.length > 1 ? selDocs() : Store.docsIn(S.folderId)).filter(d => d.type === 'sequence');
    const by = new Map(); pool.forEach(d => { const u = Bio.ungap(d.seq).toUpperCase(); const key = d.molType === 'Protein' ? u : [u, Bio.revcomp(u)].sort()[0]; (by.get(key) || by.set(key, []).get(key)).push(d); });
    const groups = [...by.values()].filter(g => g.length > 1); const dupIds = groups.flatMap(g => g.slice(1).map(d => d.id));
    dialog({ title: 'Find Duplicates', body: groups.length ? `<p>${groups.length} group${groups.length > 1 ? 's' : ''} of identical sequences (reverse complements count as identical) among ${pool.length} sequences.</p><div class="result-box"><table class="grid"><tbody>${groups.map(g => `<tr><td>${g.map(d => esc(d.name)).join('<br>')}</td><td class="num">${fmt(Bio.ungap(g[0].seq).length)}</td></tr>`).join('')}</tbody></table></div>` : `<p>No duplicates among ${pool.length} sequences.</p>`,
      buttons: groups.length ? [{ label: 'Close' }, { label: `Select ${dupIds.length} duplicate${dupIds.length > 1 ? 's' : ''}`, primary: true, action: () => { const f = Store.doc(dupIds[0]).folderId; if (f !== S.folderId) App.openFolder(f, { keepSel: true }); App.select(dupIds); toast('Duplicates selected (the first of each group is kept). Press Delete to remove them.'); } }] : undefined });
  });
  cmd('batchRename', 'Batch Rename…', () => {
    const ds = selDocs();
    dialog({ title: `Batch Rename (${ds.length} documents)`, body: F.select('mode', 'Operation', [['replace', 'Find and replace'], ['prefix', 'Add prefix'], ['suffix', 'Add suffix'], ['number', 'Name + number']], 'replace') + F.row(F.text('a', 'Find / text', ''), F.text('b', 'Replace with', '')) + F.check('regex', 'Find is a regular expression', false) + `<div class="result-box" style="max-height:180px"><table class="grid"><tbody class="prev"></tbody></table></div>`,
      onOpen: api => { const upd = () => { const v = api.vals(); $('.prev', api.form).innerHTML = ds.slice(0, 50).map((d, i) => `<tr><td>${esc(d.name)}</td><td>→</td><td>${esc(rename(d.name, v, i))}</td></tr>`).join(''); }; api.form.addEventListener('input', upd); upd(); },
      buttons: [{ label: 'Cancel' }, { label: 'Rename', primary: true, action: api => { const v = api.vals(); Store.checkpoint('Batch rename'); ds.forEach((d, i) => { d.name = rename(d.name, v, i) || d.name; Store.touch(d); }); Store.commit(); App.renderTable(); App.renderViewer(true); toast(`Renamed ${ds.length} documents`); } }] });
    function rename(n, v, i) { try { if (v.mode === 'prefix') return v.a + n; if (v.mode === 'suffix') return n + v.a; if (v.mode === 'number') return (v.a || n) + ' ' + String(i + 1).padStart(String(ds.length).length, '0'); if (!v.a) return n; return v.regex ? n.replace(new RegExp(v.a, 'g'), v.b) : n.split(v.a).join(v.b); } catch (e) { return n; } }
  }, { enabled: has(1) });
  cmd('nextAnnotation', 'Go to Next Annotation', () => {
    const v = V(); const ri = v.sel?.r0 >= 0 ? v.sel.r0 : Math.max(0, v.m.refIndex); const r = v.m.rows[ri]; const from = v.sel ? v.sel.c0 : -1;
    const list = (r.annotations || []).map(a => ({ a, ...v.annCols(r, a) })).sort((x, y) => x.c0 - y.c0);
    const nx = list.find(x => x.c0 > from) || list[0]; if (!nx) return toast('This sequence has no annotations', true);
    v.selectAnnotation({ row: r, a: nx.a, ri }); v.scrollToCol(nx.c0, true);
  }, { key: 'Ctrl+D', enabled: () => !!V() });
  cmd('gotoBase', 'Go to Base…', () => {
    const v = V(); const ri = v.sel?.r0 >= 0 ? v.sel.r0 : Math.max(0, v.m.refIndex); const r = v.m.rows[ri]; const len = Bio.ungap(r.seq).length;
    dialog({ title: 'Go to Base', body: F.num('pos', `Position in ${esc(r.name)} (1–${fmt(len)})`, Math.min(len, (v.sel ? v.ungappedAt(r, v.sel.c0) : 0) + 1), { min: 1, max: len }), buttons: [{ label: 'Cancel' }, { label: 'Go', primary: true, action: api => { const p = Math.max(1, Math.min(len, api.vals().pos || 1)) - 1; const c = v.colMap(r)[p]; v.selectRange(ri, c, c + 1); v.sc.focus(); } }] });
  }, { key: 'Ctrl+G', enabled: () => !!V() });

  // ============ View ============
  const isDark = () => S.theme === 'dark' || (S.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  cmd('toggleDark', 'Dark Mode', () => App.setTheme(isDark() ? 'light' : 'dark'), { key: 'Ctrl+Shift+L', checked: isDark });
  cmd('toggleSources', 'Sources Panel', () => { if (innerWidth <= 760) document.body.classList.toggle('show-sources'); else document.body.classList.toggle('hide-sources'); setTimeout(() => V()?.resize(), 30); }, { checked: () => innerWidth <= 760 ? document.body.classList.contains('show-sources') : !document.body.classList.contains('hide-sources') });
  cmd('toggleOptions', 'Options Panel', () => { document.body.classList.toggle('hide-options'); setTimeout(() => V()?.resize(), 30); }, { checked: () => !document.body.classList.contains('hide-options') });
  cmd('zoomIn', 'Zoom In', () => V().zoomIn(), { key: 'Ctrl++', enabled: () => !!V() });
  cmd('zoomOut', 'Zoom Out', () => V().zoomOut(), { key: 'Ctrl+−', enabled: () => !!V() });
  cmd('zoomFit', 'Zoom to Fit', () => V().zoomFit(), { key: 'Ctrl+0', enabled: () => !!V() });
  cmd('zoomBases', 'Zoom to Bases', () => V().zoomBases(), { enabled: () => !!V() });
  cmd('toggleWrap', 'Wrap Sequence', () => { S.view.wrap = !S.view.wrap; App.savePrefs(); V().fitted = false; V().resize(true); App.renderViewer(true); }, { checked: () => S.view.wrap, enabled: () => V()?.m.kind === 'single' });
  cmd('toggleEdit', 'Allow Editing', () => {
    S.view.editing = !S.view.editing;
    const v = V(), d = curDoc();
    if (S.view.editing && v) {
      v.caret = v.sel ? v.sel.c0 : 0; v.sc.focus();
      toast(d && d.type === 'alignment'
        ? 'Editing on: select rows, then Space pads a gap at the caret and Backspace or Delete takes one out. Ctrl+Z undoes.'
        : 'Editing on: type bases to insert at the caret, Backspace or Delete to remove. Ctrl+Z undoes.');
    }
    App.renderViewer(true); v?.draw();
  }, { checked: () => S.view.editing, enabled: () => !!V() && (!!curSeqDoc() || curDoc()?.type === 'alignment') });
  cmd('back', 'Back', () => App.goHistory(-1), { key: 'Alt+←', enabled: () => S.hpos > 0 });
  cmd('forward', 'Forward', () => App.goHistory(1), { key: 'Alt+→', enabled: () => S.hpos < S.history.length - 1 });

  // ============ Sequence ============
  cmd('extractRegion', 'Extract Region…', () => {
    const i = vsel(); const d = curDoc(); if (!i) return toast('Select a region in the sequence view first (drag across the bases).', true);
    const rows = i.r0 >= 0 ? V().m.rows.slice(i.r0, i.r1 + 1) : [i.row];
    dialog({ title: 'Extract Region', body: F.text('name', 'Name', `${rows[0].name} ${fmt(i.u0 + 1)}–${fmt(i.u1)}`) + F.note(`${rows.length > 1 ? rows.length + ' sequences, ' : ''}${fmt(i.cols)} columns (${fmt(i.ungapped)} bases in ${esc(i.row.name)}).`), buttons: [{ label: 'Cancel' }, { label: 'Extract', primary: true, action: api => {
      Store.checkpoint('Extract region'); const name = api.vals().name;
      const out = rows.map((r, k) => { const v = V(); const u0 = v.ungappedAt(r, i.c0), u1 = v.ungappedAt(r, i.c1); const s = Bio.ungap(r.seq).slice(u0, u1); return rec2doc({ name: rows.length > 1 ? `${name} – ${r.name}` : name, seq: s, molType: d.molType || 'DNA', annotations: inRegion(r.annotations, u0, u1), description: `Extracted from ${d.name} (${u0 + 1}–${u1})` }); }).filter(x => x.seq.length);
      addDocs(out, d.folderId); toast(`Extracted ${out.length} sequence${out.length > 1 ? 's' : ''}`);
    } }] });
  }, { enabled: () => !!vsel() });
  cmd('revcomp', 'Reverse Complement', () => {
    const ds = selDocs().filter(d => (d.type === 'sequence' && d.molType !== 'Protein') || d.type === 'list' || d.type === 'alignment'); Store.checkpoint('Reverse complement');
    const out = ds.map(d => {
      if (d.type === 'sequence') { const L = d.seq.length; return { ...rec2doc({ name: d.name + ' (reversed)', seq: Bio.revcomp(d.seq), molType: d.molType, topology: d.topology, annotations: mirror(d.annotations, L), description: 'Reverse complement of ' + d.name }), readDirection: d.readDirection ? (d.readDirection === 'forward' ? 'reverse' : 'forward') : undefined }; }
      if (d.type === 'list') return { type: 'list', name: d.name + ' (reversed)', seqs: d.seqs.map(s => ({ ...s, seq: Bio.revcomp(s.seq), annotations: mirror(s.annotations, s.seq.length) })), description: 'Reverse complement' };
      const N = d.ncols; return { type: 'alignment', subtype: d.subtype, name: d.name + ' (reversed)', ncols: N, molType: d.molType, description: 'Reverse complement of ' + d.name, rows: d.rows.map(r => ({ ...r, start: N - (r.start + r.seq.length), seq: Bio.revcomp(r.seq), strand: -(r.strand || 1), annotations: mirror(r.annotations, Bio.ungap(r.seq).length) })) };
    });
    addDocs(out); toast(`Created ${out.length} reverse-complemented document${out.length > 1 ? 's' : ''}`);
  }, { enabled: () => selDocs().some(d => (d.type === 'sequence' && d.molType !== 'Protein') || d.type === 'list' || d.type === 'alignment') });
  cmd('translate', 'Translate…', () => {
    const i = vsel(), ds = dnaDocs(); const useSel = i && ds.length === 1 && V()?.m.kind === 'single';
    const cdsCount = ds.reduce((n, d) => n + (d.annotations || []).filter(a => a.type === 'CDS').length, 0);
    dialog({ title: 'Translate', body: `<p>${useSel ? `Translating the selected ${fmt(i.cols)} bases of ${esc(ds[0].name)}.` : `Translating ${ds.length} sequence${ds.length > 1 ? 's' : ''}.`}</p>` + F.row(F.select('frame', 'Reading frame', [['0', 'Frame 1'], ['1', 'Frame 2'], ['2', 'Frame 3'], ['rc0', 'Reverse frame 1'], ['rc1', 'Reverse frame 2'], ['rc2', 'Reverse frame 3'], ...(cdsCount ? [['cds', `Each CDS annotation (${cdsCount})`]] : [])], cdsCount && !useSel ? 'cds' : '0'), F.select('code', 'Genetic code', Bio.codeList(), ds[0].geneticCode || 1)) + F.check('stop', 'Stop at first stop codon', false),
      buttons: [{ label: 'Cancel' }, { label: 'Translate', primary: true, action: api => {
        const o = api.vals(); const out = [];
        for (const d of ds) {
          const code = +o.code || d.geneticCode || 1;
          if (o.frame === 'cds') { (d.annotations || []).filter(a => a.type === 'CDS').forEach(a => { let s = d.seq.slice(a.start, a.end); if (a.strand < 0) s = Bio.revcomp(s); out.push(rec2doc({ name: a.name.replace(/ CDS$/, ''), seq: Bio.translate(s, 0, o.stop, code).replace(/\*$/, ''), molType: 'Protein', description: `CDS ${a.start + 1}–${a.end} of ${d.name}` })); }); continue; }
          let s = useSel ? i.text : d.seq; const rc = o.frame.startsWith('rc'); if (rc) s = Bio.revcomp(s); const f = +o.frame.replace('rc', '');
          out.push(rec2doc({ name: `${d.name} translation${useSel ? ` ${i.u0 + 1}–${i.u1}` : ''}`, seq: Bio.translate(s, f, o.stop, code), molType: 'Protein', description: `${rc ? 'Reverse frame ' : 'Frame '}${f + 1} of ${d.name}, ${Bio.codeName(code)} table` }));
        }
        if (!out.length) { toast('Nothing to translate', true); return false; }
        Store.checkpoint('Translate'); addDocs(out, ds[0].folderId); toast(`Created ${out.length} protein sequence${out.length > 1 ? 's' : ''}`);
      } }] });
  }, { enabled: () => dnaDocs().length > 0 });
  cmd('backTranslate', 'Back Translate', () => { Store.checkpoint('Back translate'); const out = protDocs().map(d => rec2doc({ name: d.name + ' (back-translated)', seq: Bio.backTranslate(d.seq), molType: 'DNA', description: 'Back-translated with E. coli-preferred codons from ' + d.name })); addDocs(out); toast('Back-translated using common E. coli codons'); }, { enabled: () => protDocs().length > 0 });
  cmd('toggleCircular', 'Circular Sequences', () => { Store.checkpoint('Change topology'); const ds = dnaDocs(); const to = ds.every(d => d.topology === 'circular') ? 'linear' : 'circular'; ds.forEach(d => { d.topology = to; Store.touch(d); }); Store.commit(); toast(`Marked ${ds.length} sequence${ds.length > 1 ? 's' : ''} as ${to}`); App.renderTable(); App.renderViewer(); }, { enabled: () => dnaDocs().length > 0, checked: () => dnaDocs().length > 0 && dnaDocs().every(d => d.topology === 'circular') });
  cmd('convertRNA', 'Convert between RNA and DNA', () => { Store.checkpoint('Convert RNA/DNA'); dnaDocs().forEach(d => { const toRNA = d.molType !== 'RNA'; d.seq = toRNA ? d.seq.replace(/T/g, 'U').replace(/t/g, 'u') : d.seq.replace(/U/g, 'T').replace(/u/g, 't'); d.molType = toRNA ? 'RNA' : 'DNA'; Store.touch(d); }); Store.commit(); App.renderTable(); App.renderViewer(true); }, { enabled: () => dnaDocs().length > 0 });
  cmd('setReadDir', 'Set Read Direction…', () => dialog({ title: 'Set Read Direction', body: F.select('dir', 'Direction', [['forward', 'Forward'], ['reverse', 'Reverse']], 'forward') + F.check('rc', 'Reverse complement the sequence when changing direction', false) + F.note('Read mapping detects orientation automatically; direction is kept as metadata and shown in the Info tab.'),
    buttons: [{ label: 'Cancel' }, { label: 'Apply', primary: true, action: api => { const v = api.vals(); Store.checkpoint('Set read direction'); dnaDocs().forEach(d => { if (v.rc && d.readDirection !== v.dir) { d.seq = Bio.revcomp(d.seq); d.annotations = mirror(d.annotations, d.seq.length); } d.readDirection = v.dir; Store.touch(d); }); Store.commit(); App.renderTable(); App.renderViewer(); } }] }), { enabled: () => dnaDocs().length > 0 });
  cmd('removeDupReads', 'Remove Duplicate Reads', () => {
    const ds = dnaDocs(); const seen = new Map(), dup = [];
    ds.forEach(d => { const u = Bio.ungap(d.seq).toUpperCase(); const k = [u, Bio.revcomp(u)].sort()[0]; if (seen.has(k)) dup.push(d.id); else seen.set(k, d.id); });
    if (!dup.length) return toast(`No duplicates among ${ds.length} reads`);
    Store.checkpoint('Remove duplicate reads'); Store.removeDocs(dup); Store.commit(); toast(`Moved ${dup.length} duplicate read${dup.length > 1 ? 's' : ''} to Deleted Items`); afterChange(S.sel.filter(id => !dup.includes(id)));
  }, { enabled: () => dnaDocs().length > 1 });
  cmd('groupList', 'Group Sequences into a List…', () => dialog({ title: 'Group into Sequence List', body: F.text('name', 'List name', `${seqDocs().length} sequences`) + F.check('del', 'Move the original documents to Deleted Items', false), buttons: [{ label: 'Cancel' }, { label: 'Group', primary: true, action: api => {
    const v = api.vals(), ds = seqDocs(); Store.checkpoint('Group into list');
    const [d] = addDocs([{ type: 'list', name: v.name, seqs: ds.map(x => ({ name: x.name, seq: x.seq, molType: x.molType, annotations: x.annotations || [] })), description: 'Sequence list' }]);
    if (v.del) { Store.removeDocs(ds.map(x => x.id)); Store.commit(); afterChange([d.id]); }
  } }] }), { enabled: () => seqDocs().length > 1 });
  cmd('extractList', 'Extract Sequences from List', () => { const ds = selDocs().filter(d => d.type === 'list' || d.type === 'alignment'); Store.checkpoint('Extract from list'); const out = ds.flatMap(d => (d.seqs || d.rows).map(s => rec2doc({ name: s.name, seq: Bio.ungap(s.seq), molType: s.molType || d.molType || 'DNA', annotations: s.annotations || [], description: 'From ' + d.name }))); addDocs(out); toast(`Extracted ${out.length} sequences`); }, { enabled: () => selDocs().some(d => d.type === 'list' || d.type === 'alignment') });

  // ============ Align / Assemble ============
  function refChoices(recs) {
    const sel = recs.map((r, i) => [`sel:${i}`, `${r.name} (${fmt(r.seq.length)} bp, selected)`]);
    const others = Store.db.docs.filter(d => d.type === 'sequence' && d.molType !== 'Protein' && d.folderId !== 'trash' && !S.sel.includes(d.id)).sort((a, b) => b.seq.length - a.seq.length).slice(0, 150).map(d => [`doc:${d.id}`, `${d.name} (${fmt(d.seq.length)} bp)`]);
    return [...sel, ...others];
  }
  cmd('mapToRef', 'Map to Reference…', () => {
    const recs = seqRecords().filter(r => r.molType !== 'Protein'); if (!recs.length) return toast('Select reads (and optionally the reference) first.', true);
    let def = 0; recs.forEach((r, i) => { if (r.seq.length > recs[def].seq.length) def = i; });
    const refDocInDb = Store.db.docs.find(d => d.type === 'sequence' && /reference|cluster/i.test(d.name + Store.folderPath(d.folderId)) && !S.sel.includes(d.id));
    const defVal = recs.length > 1 && recs[def].seq.length > 1.5 * Math.max(...recs.filter((_, i) => i !== def).map(r => r.seq.length)) ? `sel:${def}` : refDocInDb ? `doc:${refDocInDb.id}` : `sel:${def}`;
    dialog({ title: 'Map to Reference', body: F.select('ref', 'Reference sequence', refChoices(recs), defVal) + F.row(F.num('minId', 'Minimum identity (%)', S.align.minIdentity, { min: 50, max: 100 }), F.num('k', 'Seed word length', S.align.k, { min: 8, max: 20 })) + F.text('name', 'Name of the new contig', '') + F.note(`The reads are aligned with free end gaps against the reference; insertions in reads open gap columns in the reference. Selected: ${recs.length} sequence${recs.length > 1 ? 's' : ''}.`),
      buttons: [{ label: 'Cancel' }, { label: 'Map', primary: true, action: api => busy('Mapping reads', () => {
        const o = api.vals(); let ref, reads;
        if (o.ref.startsWith('sel:')) { const k = +o.ref.slice(4); ref = recs[k]; reads = recs.filter((_, i) => i !== k); } else { const d = Store.doc(o.ref.slice(4)); ref = { name: d.name, seq: Bio.ungap(d.seq), annotations: d.annotations || [] }; reads = recs; }
        if (!reads.length) throw new Error('Select at least one read besides the reference.');
        const res = Bio.mapToReference(ref.name, ref.seq.toUpperCase(), reads.map(r => ({ name: r.name, seq: r.seq.toUpperCase() })), { k: o.k, minIdentity: o.minId / 100, scoring: scoring() });
        if (!res.rows.length) throw new Error('None of the reads mapped. Check that you picked the right reference, or lower the minimum identity.');
        Store.checkpoint('Map to reference');
        const rows = [{ name: ref.name, start: 0, seq: res.refRow, strand: 1, ref: true, annotations: (ref.annotations || []).map(a => ({ ...a })) }, ...res.rows];
        addDocs([{ type: 'alignment', subtype: 'contig', name: o.name || `${res.rows.length} reads assembled to ${ref.name}`, description: `${res.rows.length} reads mapped to ${ref.name}${res.unmapped.length ? `, ${res.unmapped.length} unmapped` : ''}`, rows, ncols: res.ncols, molType: 'DNA', unread: true }]);
        toast(`Mapped ${res.rows.length} of ${reads.length} reads${res.unmapped.length ? ` · unmapped: ${res.unmapped.slice(0, 4).join(', ')}${res.unmapped.length > 4 ? '…' : ''}` : ''}`);
      }) }] });
  }, { enabled: () => seqRecords().length >= 1 });
  cmd('deNovo', 'De Novo Assemble…', () => {
    const recs = seqRecords().filter(r => r.molType !== 'Protein');
    dialog({ title: 'De Novo Assemble', body: `<p>Greedy overlap assembly of ${recs.length} reads, followed by re-mapping every read to each contig.</p>` + F.row(F.num('ovl', 'Minimum overlap (bp)', 40, { min: 15 }), F.num('id', 'Minimum overlap identity (%)', 85, { min: 60, max: 100 })),
      buttons: [{ label: 'Cancel' }, { label: 'Assemble', primary: true, action: api => busy('Assembling', () => {
        const o = api.vals(); const contigs = Bio.deNovoAssemble(recs.map(r => ({ name: r.name, seq: r.seq.toUpperCase() })), { minOverlap: o.ovl, minIdentity: o.id / 100 });
        const multi = []; let singles = 0;
        contigs.forEach((c, i) => {
          const res = Bio.mapToReference('Contig ' + (i + 1), c, recs.map(r => ({ name: r.name, seq: r.seq.toUpperCase() })), { minIdentity: 0.85, scoring: scoring() });
          if (res.rows.length < 2) { singles++; return; }
          const sub = res.rows; const cons = Bio.consensus(sub, res.ncols);
          multi.push({ type: 'alignment', subtype: 'contig', name: `Contig ${multi.length + 1}`, description: `De novo: ${sub.length} reads, ${fmt(Bio.ungap(cons.seq).length)} bp`, ncols: res.ncols, molType: 'DNA', rows: [{ name: `Contig ${multi.length + 1} consensus`, start: 0, seq: cons.seq.replace(/N/g, '-') === cons.seq ? cons.seq : cons.seq, strand: 1, ref: true, annotations: [] }, ...sub], unread: true });
        });
        if (!multi.length) throw new Error('No overlaps found between the reads with these settings.');
        Store.checkpoint('De novo assembly'); addDocs(multi); toast(`${multi.length} contig${multi.length > 1 ? 's' : ''} assembled${singles ? `, ${singles} unassembled` : ''}`);
      }) }] });
  }, { enabled: () => seqRecords().filter(r => r.molType !== 'Protein').length >= 2 });
  function alignRecs(recs, label, thorough) {
    const prot = recs.every(r => r.molType === 'Protein'), mixed = !prot && recs.some(r => r.molType === 'Protein');
    if (mixed) throw new Error('Select only nucleotide or only protein sequences.');
    const total = recs.reduce((m, r) => Math.max(m, r.seq.length), 0); if (total > 9000) throw new Error(`Sequences up to 9,000 residues can be aligned (longest is ${fmt(total)}). Use Map to Reference for long references.`);
    const res = Bio.multipleAlign(recs.map(r => ({ name: r.name, seq: r.seq.toUpperCase() })), { thorough, protein: prot, scoring: prot ? { match: 5, mismatch: -3, gapOpen: -10, gapExtend: -1 } : scoring() });
    return { type: 'alignment', subtype: recs.length === 2 ? 'pairwise' : 'msa', name: label, molType: prot ? 'Protein' : 'DNA', ncols: res.ncols, rows: res.rows.map((r, i) => ({ ...r, annotations: (recs[i].annotations || []).map(a => ({ ...a })) })), description: `${recs.length} sequences, ${recs.length === 2 ? 'global pairwise (Gotoh)' : res.thorough ? 'centre-star alignment, best of every pivot' : 'centre-star progressive'} alignment` };
  }
  cmd('msa', 'Multiple Align…', () => {
    const recs = seqRecords();
    dialog({ title: 'Multiple Alignment', body: `<p>${recs.length} sequences. Each sequence is aligned globally to the most similar “center” sequence, and the pairwise alignments are merged.</p>` + F.text('name', 'Name', `${recs.length} sequences alignment`) + F.check('thorough', `Try every sequence as the pivot and keep the best-scoring alignment${recs.length > 16 ? ' (off above 16 sequences)' : ''}`, recs.length <= 8), buttons: [{ label: 'Cancel' }, { label: 'Align', primary: true, action: api => busy('Aligning', () => { const v = api.vals(); const d = alignRecs(recs, v.name, v.thorough); Store.checkpoint('Align'); addDocs([d]); toast(`Aligned ${recs.length} sequences · ${(Store.stats(Store.doc(S.sel[0])).pairwise * 100).toFixed(1)}% pairwise identity`); }) }] });
  }, { enabled: () => seqRecords().length >= 2 });
  cmd('pairwise', 'Pairwise Align', () => busy('Aligning', () => { const r = seqRecords().slice(0, 2); const d = alignRecs(r, `${r[0].name} vs ${r[1].name}`); Store.checkpoint('Pairwise align'); addDocs([d]); toast(`Pairwise identity ${(Store.stats(Store.doc(S.sel[0])).pairwise * 100).toFixed(1)}%`); }), { enabled: () => seqRecords().length === 2 });
  cmd('tree', 'Tree…', () => {
    const a = alnDoc(); const recs = a ? null : seqRecords(); if (!a && recs.length < 3) return toast('Select an alignment, or three or more sequences.', true);
    dialog({ title: 'Build Tree', body: `<p>${a ? `From alignment <b>${esc(a.name)}</b> (${a.rows.length} sequences).` : `${recs.length} sequences will be aligned first.`}</p>` + F.row(F.select('method', 'Method', [['nj', 'Neighbor-Joining'], ['upgma', 'UPGMA']], 'nj'), F.select('model', 'Genetic distance', [['JC69', 'Jukes-Cantor'], ['p', 'p-distance (no correction)']], 'JC69')) + F.text('name', 'Name', `${a ? a.name.replace(/ alignment$/, '') : recs.length + ' sequences'} tree`),
      buttons: [{ label: 'Cancel' }, { label: 'Build', primary: true, action: api => busy('Building tree', () => {
        const o = api.vals(); let rows, newDocs = [];
        if (a) rows = a.rows.filter(r => !(a.subtype === 'contig' && r.ref)).map(r => ({ name: r.name, seq: (' '.repeat(r.start) + r.seq).padEnd(a.ncols, ' ') }));
        else { const al = alignRecs(recs, `${recs.length} sequences alignment`); newDocs.push(al); rows = al.rows; }
        if (rows.length < 3) throw new Error('A tree needs at least three sequences.');
        const D = Bio.distanceMatrix(rows, o.model); const names = rows.map(r => r.name);
        const t = o.method === 'nj' ? Bio.neighborJoining(names, D) : Bio.upgma(names, D);
        Store.checkpoint('Build tree'); addDocs([...newDocs, { type: 'tree', name: o.name, newick: Bio.toNewick(t), method: `${o.method === 'nj' ? 'Neighbor-Joining' : 'UPGMA'}, ${o.model === 'p' ? 'p-distance' : 'Jukes-Cantor'}`, description: `${rows.length} taxa` }]);
        if (newDocs.length) { const ids = S.sel; App.select([ids[ids.length - 1]]); }
      }) }] });
  }, { enabled: () => !!alnDoc() || seqRecords().length >= 3 });

  // ============ Primers ============
  cmd('designPrimers', 'Design New Primers…', () => {
    const d = curSeqDoc(); const i = vsel(); const L = d.seq.length;
    const ts = i ? i.u0 : Math.round(L * 0.4), te = i ? i.u1 : Math.round(L * 0.6);
    let pairs = [];
    const api = dialog({ title: `Design Primers — ${d.name}`, wide: true,
      body: F.row(F.num('ts', 'Target start', ts + 1, { min: 1, max: L }), F.num('te', 'Target end', te, { min: 1, max: L }), F.num('pmin', 'Product min (bp)', Math.max(80, te - ts + 40)), F.num('pmax', 'Product max (bp)', Math.max(400, te - ts + 400))) +
        F.row(F.num('lmin', 'Length min', 18), F.num('lmax', 'Length max', 25), F.num('tmin', 'Tm min (°C)', 54), F.num('topt', 'Tm optimum', 60), F.num('tmax', 'Tm max', 65)) +
        `<div class="grid-tools"><button class="btn" type="button" data-go>Find primer pairs</button><span class="note" data-msg>${i ? 'Target taken from your selection.' : 'Tip: select the target region in the sequence view before opening this dialog.'}</span></div><div class="result-box"><table class="grid"><thead><tr><th></th><th>Forward (5′→3′)</th><th>Tm</th><th>Reverse (5′→3′)</th><th>Tm</th><th>Product</th><th>Structure</th></tr></thead><tbody data-res><tr><td colspan="6" class="note">Press “Find primer pairs”.</td></tr></tbody></table></div>`,
      buttons: [{ label: 'Close' }, { label: 'Save as documents', action: () => save(false) }, { label: 'Add as annotations', primary: true, action: () => save(true) }] });
    const go = () => {
      const o = api.vals(); pairs = Bio.designPrimers(d.seq, { targetStart: o.ts - 1, targetEnd: o.te, prodMin: o.pmin, prodMax: o.pmax, lenMin: o.lmin, lenMax: o.lmax, tmMin: o.tmin, tmMax: o.tmax, tmOpt: o.topt });
      $('[data-res]', api.form).innerHTML = pairs.length ? pairs.map((p, k) => `<tr><td><input type="radio" name="pick" value="${k}" ${k ? '' : 'checked'} aria-label="Pair ${k + 1}"></td><td style="font-family:var(--font-mono)">${p.f.seq}</td><td class="num">${p.f.tm.toFixed(1)}</td><td style="font-family:var(--font-mono)">${p.r.seq}</td><td class="num">${p.r.tm.toFixed(1)}</td><td class="num">${fmt(p.product)} bp</td><td>${(() => { const w = [...Bio.primerWarnings(p.f.seq, p.r.seq), ...Bio.primerWarnings(p.r.seq)]; return w.length ? `<span style="color:var(--${w.some(x => x.level === 'bad') ? 'bad' : 'warn'})">${w.length} issue${w.length > 1 ? 's' : ''}</span>` : '<span style="color:var(--good)">clean</span>'; })()}</td></tr>`).join('') : '<tr><td colspan="6">No pairs found. Widen the product size or Tm range.</td></tr>';
    };
    $('[data-go]', api.form).onclick = go; go();
    function save(asAnn) {
      const k = +($('input[name=pick]:checked', api.form)?.value ?? -1); const p = pairs[k]; if (!p) { toast('Pick a primer pair first', true); return false; }
      Store.checkpoint('Primers');
      if (asAnn) { d.annotations = d.annotations || []; d.annotations.push({ name: `Forward primer (Tm ${p.f.tm.toFixed(1)})`, type: 'primer_bind', start: p.f.start, end: p.f.end, strand: 1, qualifiers: { note: p.f.seq } }, { name: `Reverse primer (Tm ${p.r.tm.toFixed(1)})`, type: 'primer_bind', start: p.r.start, end: p.r.end, strand: -1, qualifiers: { note: p.r.seq } }); Store.touch(d); Store.commit(); V()?.invalidate(); App.renderViewer(true); toast(`Added primer pair, product ${fmt(p.product)} bp`); }
      else { addDocs([rec2doc({ name: `${d.name} F primer`, seq: p.f.seq, description: `Tm ${p.f.tm.toFixed(1)} °C, binds ${p.f.start + 1}–${p.f.end}` }), rec2doc({ name: `${d.name} R primer`, seq: p.r.seq, description: `Tm ${p.r.tm.toFixed(1)} °C, binds ${p.r.start + 1}–${p.r.end} (reverse)` })], d.folderId, false); App.renderTree(); App.renderTable(); toast('Saved two primer documents'); }
    }
  }, { enabled: () => !!curSeqDoc() && curSeqDoc().molType !== 'Protein' });
  cmd('primerTm', 'Characterize Primers…', () => {
    const pre = dnaDocs().filter(d => d.seq.length <= 60).map(d => d.name.replace(/\s+/g, '_') + ' ' + d.seq).join('\n');
    const api = dialog({ title: 'Characterize Primers', wide: true, body: F.area('p', 'One primer per line (optionally “name sequence”)', pre || 'M13F GTAAAACGACGGCCAGT\nM13R CAGGAAACAGCTATGAC') + F.row(F.num('na', 'Na⁺ (mM)', 50), F.num('conc', 'Primer (nM)', 500)) + '<div class="result-box"><table class="grid"><thead><tr><th>Name</th><th>Length</th><th>Tm (°C)</th><th>GC</th><th>3′ GC clamp</th><th>MW (Da)</th><th>Structure</th></tr></thead><tbody data-r></tbody></table></div>' + F.note('Tm uses SantaLucia (1998) nearest-neighbour parameters; sequences shorter than 14 nt use the Wallace rule.'), buttons: [{ label: 'Close', primary: true }] });
    const upd = () => { const o = api.vals();
      const lines = o.p.split('\n').map(l => l.trim()).filter(Boolean);
      const all = lines.map(l => { const q = l.split(/\s+/); return Bio.clean(q.length > 1 ? q.slice(1).join('') : q[0]); }).filter(Boolean);
      $('[data-r]', api.form).innerHTML = lines.map((l, k) => { const parts = l.split(/\s+/); const seq = Bio.clean(parts.length > 1 ? parts.slice(1).join('') : parts[0]); const name = parts.length > 1 ? parts[0] : `Primer ${k + 1}`; if (!seq) return ''; const clamp = seq.slice(-5).replace(/[AT]/g, '').length; const w = Bio.primerWarnings(seq, all.find(x => x !== seq));
      const wtxt = w.length ? w.map(x => `<span style="color:var(--${x.level})">${esc(x.text)}</span>`).join('<br>') : '<span style="color:var(--good)">clean</span>';
      return `<tr><td>${esc(name)}</td><td class="num">${seq.length}</td><td class="num">${Bio.tm(seq, (o.na || 50) / 1000, (o.conc || 500) * 1e-9).toFixed(1)}</td><td class="num">${(Bio.gc(seq) * 100).toFixed(0)}%</td><td>${clamp}/5 ${clamp >= 1 && clamp <= 3 ? '✓' : '⚠'}</td><td class="num">${fmt(Math.round(Bio.molWeight(seq, 'DNA')))}</td><td>${wtxt}</td></tr>`; }).join(''); };
    api.form.addEventListener('input', upd); upd();
  });

  // ============ Cloning ============
  cmd('digest', 'Restriction Digest…', () => {
    const ds = dnaDocs(); const seqs = ds.map(d => d.seq);
    const api = dialog({ title: `Restriction Digest (${ds.length} sequence${ds.length > 1 ? 's' : ''})`, wide: true,
      body: `<p>Numbers in brackets are cut counts in ${ds.length === 1 ? esc(ds[0].name) : 'the first sequence'}.</p>` + enzymeGrid(seqs.slice(0, 1), ds[0].topology === 'circular', e => ['EcoRI', 'HindIII'].includes(e.name)) + '<div data-gel style="overflow-x:auto"></div>',
      buttons: [{ label: 'Cancel' }, { label: 'Create gel document', primary: true, action: a => { const en = a.vals().enz || []; if (!en.length) { toast('Pick at least one enzyme', true); return false; } Store.checkpoint('Digest'); addDocs([{ type: 'gel', name: `${en.join(' + ')} digest`, enzymes: en, description: `Virtual digest of ${ds.length} sequence${ds.length > 1 ? 's' : ''}`, lanes: lanes(en) }]); } }] });
    const lanes = en => ds.map(d => ({ name: d.name, sizes: Bio.digest(d.seq, d.topology === 'circular', en).fragments.map(f => f.length) }));
    const upd = () => { const en = api.vals().enz || []; $('[data-gel]', api.form).innerHTML = Views.gelSVG(lanes(en)); };
    api.form.addEventListener('change', upd); upd();
  }, { enabled: () => dnaDocs().length > 0 });
  cmd('findSites', 'Find Restriction Sites…', () => {
    const d = dnaDocs()[0], circ = d.topology === 'circular';
    dialog({ title: `Annotate Restriction Sites — ${d.name}`, wide: true, body: '<p>Unique cutters are pre-selected.</p>' + enzymeGrid([d.seq], circ, (e, n) => n === 1),
      buttons: [{ label: 'Cancel' }, { label: 'Annotate', primary: true, action: api => {
        const en = api.vals().enz || []; const sites = Bio.findSites(d.seq, circ, Bio.ENZYMES.filter(e => en.includes(e.name)));
        Store.checkpoint('Annotate sites'); d.annotations = (d.annotations || []).filter(a => !(a.type === 'restriction_site' && en.includes(a.name)));
        sites.forEach(s => d.annotations.push({ name: s.enzyme, type: 'restriction_site', start: s.pos, end: Math.min(d.seq.length, s.pos + s.site.length), strand: 0, qualifiers: { note: `cuts after ${s.cut}` } }));
        Store.touch(d); Store.commit(); V()?.invalidate(); App.renderViewer(true); toast(`Added ${sites.length} restriction site${sites.length === 1 ? '' : 's'}`);
      } }] });
  }, { enabled: () => dnaDocs().length > 0 });

  // ============ Similarity search ============
  cmd('simSearch', 'Search Local Database…', () => {
    const i = vsel(); const d = curDoc(); let query, qname;
    if (i && i.ungapped >= 20) { query = i.text; qname = `${i.row.name} ${i.u0 + 1}–${i.u1}`; } else { const r = seqRecords()[0]; if (r) { query = r.seq; qname = r.name; } }
    const api = dialog({ title: 'Search Local Database', wide: true,
      body: F.area('q', 'Query (nucleotide)', query ? Bio.wrap(query.slice(0, 20000), 80) : '', 'Paste a sequence, or select a region before opening this dialog') + F.row(F.select('scope', 'Database', [['all', 'All documents'], ['folder', `Current folder (${esc(Store.folder(S.folderId).name)})`]], 'all'), F.num('minId', 'Minimum identity (%)', 70, { min: 30, max: 100 }), F.check('self', 'Exclude the query document', true)) + F.note('Seeds with 11-mers on both strands, then extends with a Smith-Waterman local alignment around the best diagonal of each document.'),
      buttons: [{ label: 'Cancel' }, { label: 'Search', primary: true, action: a => busy('Searching', () => {
        const o = a.vals(); const q = Bio.clean(o.q); if (q.length < 15) throw new Error('Enter a query of at least 15 bases.');
        const pool = Store.db.docs.filter(x => x.folderId !== 'trash' && (o.scope === 'all' || x.folderId === S.folderId) && !(o.self && d && x.id === d.id));
        const targets = []; for (const x of pool) { if (x.type === 'sequence' && x.molType !== 'Protein') targets.push({ docId: x.id, rowIndex: 0, name: x.name, seq: x.seq }); else if (x.type === 'alignment' && x.molType !== 'Protein') x.rows.forEach((r, k) => targets.push({ docId: x.id, rowIndex: k, name: `${x.name} › ${r.name}`, seq: r.seq })); }
        const hits = Bio.similaritySearch(q, targets).filter(h => h.identity * 100 >= o.minId).slice(0, 200);
        Store.checkpoint('Search'); addDocs([{ type: 'search', name: `Search: ${qname || 'query'}`, description: `${hits.length} hit${hits.length === 1 ? '' : 's'} for ${fmt(q.length)} bp query in ${fmt(targets.length)} sequences · ${now()}`, hits: hits.map(h => ({ ...h, alA: h.alA.slice(0, 3000), alB: h.alB.slice(0, 3000) })), molType: 'DNA', query: q.slice(0, 5000) }]);
        toast(`${hits.length} hit${hits.length === 1 ? '' : 's'}`);
      }) }] });
  });

  // ============ other tools ============
  cmd('extractAnnotations', 'Extract Annotations…', () => {
    const ds = selDocs().filter(d => d.type === 'sequence'); const types = [...new Set(ds.flatMap(d => (d.annotations || []).map(a => a.type)))];
    if (!types.length) return toast('The selected sequences have no annotations', true);
    dialog({ title: 'Extract Annotations', body: F.select('type', 'Annotation type', [['*', 'All types'], ...types], types.includes('CDS') ? 'CDS' : '*') + F.text('q', 'Name contains (optional)', '') + F.check('rc', 'Reverse complement features on the reverse strand', true),
      buttons: [{ label: 'Cancel' }, { label: 'Extract', primary: true, action: api => { const o = api.vals(); const out = [];
        ds.forEach(d => (d.annotations || []).filter(a => (o.type === '*' || a.type === o.type) && (!o.q || a.name.toLowerCase().includes(o.q.toLowerCase()))).forEach(a => { let s = d.seq.slice(a.start, a.end), anns = inRegion(d.annotations, a.start, a.end); if (o.rc && a.strand < 0 && d.molType !== 'Protein') { s = Bio.revcomp(s); anns = mirror(anns, s.length); } out.push(rec2doc({ name: `${d.name} – ${a.name}`, seq: s, molType: d.molType, annotations: anns, description: `${a.type} ${a.start + 1}–${a.end} of ${d.name}` })); }));
        if (!out.length) { toast('No annotations match', true); return false; } Store.checkpoint('Extract annotations'); addDocs(out); toast(`Extracted ${out.length} feature${out.length > 1 ? 's' : ''}`); } }] });
  }, { enabled: () => seqDocs().length > 0 });
  cmd('maskAlignment', 'Mask Alignment…', () => {
    const a = alnDoc();
    dialog({ title: 'Mask Alignment', body: F.num('gap', 'Remove columns where gaps (or no coverage) exceed this % of sequences', 50, { min: 0, max: 100 }) + F.check('ambig', 'Also remove columns containing N or ambiguity codes', false),
      buttons: [{ label: 'Cancel' }, { label: 'Mask', primary: true, action: api => { const o = api.vals(); const rows = a.rows.map(r => (' '.repeat(r.start) + r.seq).padEnd(a.ncols, ' ')); const keep = [];
        for (let c = 0; c < a.ncols; c++) { let g = 0, amb = false; for (const r of rows) { const ch = r[c]; if (ch === '-' || ch === ' ') g++; else if (!/[ACGTU]/i.test(ch) && a.molType !== 'Protein') amb = true; } if (g / rows.length * 100 <= o.gap && !(o.ambig && amb)) keep.push(c); }
        const nr = a.rows.map((r, k) => { const s = keep.map(c => rows[k][c]).join(''); const st = s.search(/[^ ]/); return { ...r, start: Math.max(0, st), seq: s.trim() === '' ? '' : s.slice(Math.max(0, st)).replace(/ +$/, ''), annotations: [] }; });
        Store.checkpoint('Mask alignment'); addDocs([{ ...a, id: undefined, name: a.name + ' (masked)', rows: nr, ncols: keep.length, description: `${a.ncols - keep.length} of ${a.ncols} columns removed` }]); toast(`Removed ${fmt(a.ncols - keep.length)} columns`); } }] });
  }, { enabled: () => !!alnDoc() });
  cmd('concatenate', 'Concatenate Sequences…', () => {
    const ds = seqDocs();
    dialog({ title: 'Concatenate Sequences', body: `<p>Joins ${ds.length} sequences in the order shown in the document table: ${ds.map(d => esc(d.name)).join(' + ')}.</p>` + F.text('name', 'Name', 'Concatenated sequence') + F.check('circ', 'Make the result circular', false), buttons: [{ label: 'Cancel' }, { label: 'Concatenate', primary: true, action: api => { const o = api.vals(); let seq = '', anns = []; ds.forEach(d => { const off = seq.length; seq += Bio.ungap(d.seq); anns.push({ name: d.name, type: 'misc_feature', start: off, end: seq.length, strand: 1 }, ...(d.annotations || []).map(a => ({ ...a, start: a.start + off, end: a.end + off }))); }); Store.checkpoint('Concatenate'); addDocs([rec2doc({ name: o.name, seq, molType: ds[0].molType, topology: o.circ ? 'circular' : 'linear', annotations: anns, description: `${ds.length} sequences joined` })]); } }] });
  }, { enabled: () => seqDocs().length >= 2 });
  cmd('consensusSeq', 'Generate Consensus Sequence…', () => {
    const a = alnDoc();
    dialog({ title: 'Generate Consensus', body: F.select('thr', 'Threshold', [['0', 'Majority (highest frequency)'], ['iupac', 'Ambiguity codes (IUPAC) for mixed columns'], ['0.5', '50% — otherwise N'], ['0.75', '75% — otherwise N'], ['0.9', '90% — otherwise N']], '0') + F.check('gaps', 'Remove gaps from the result', true) + F.check('trim', 'Trim columns without coverage at the ends', true), buttons: [{ label: 'Cancel' }, { label: 'Create', primary: true, action: api => {
      const o = api.vals(); const sub = a.subtype === 'contig' ? a.rows.filter(r => !r.ref) : a.rows;
      let s = o.thr === 'iupac'
        ? Bio.iupacConsensus(sub, a.ncols, { noCoverage: '?' })
        : Bio.consensus(sub, a.ncols, { threshold: +o.thr, noCoverage: '?' }).seq;
      if (o.trim) s = s.replace(/^\?+|\?+$/g, ''); s = s.replace(/\?/g, 'N'); if (o.gaps) s = s.replace(/-/g, '');
      Store.checkpoint('Consensus'); addDocs([rec2doc({ name: a.name + ' consensus', seq: s, molType: a.molType || 'DNA', description: `Consensus of ${sub.length} sequences${o.thr === 'iupac' ? ', ambiguity coded' : ''}` })]);
    } }] });
  }, { enabled: () => !!alnDoc() });
  cmd('preferences', 'Preferences…', () => dialog({ title: 'Preferences',
    body: '<div class="section-h">Alignment scoring (nucleotide)</div>' + F.row(F.num('match', 'Match', S.align.match), F.num('mismatch', 'Mismatch', S.align.mismatch), F.num('gapOpen', 'Gap open', S.align.gapOpen), F.num('gapExtend', 'Gap extend', S.align.gapExtend)) +
      '<div class="section-h">Read mapping defaults</div>' + F.row(F.num('minIdentity', 'Minimum identity (%)', S.align.minIdentity), F.num('k', 'Seed word length', S.align.k)) +
      '<div class="section-h">Appearance</div>' + F.select('theme', 'Theme', [['system', 'Follow system'], ['light', 'Light'], ['dark', 'Dark']], S.theme),
    buttons: [{ label: 'Reset defaults', action: () => { S.align = { ...App.DEFAULT_ALIGN }; Object.assign(S.view, App.DEFAULT_VIEW); App.savePrefs(); App.renderViewer(); toast('Defaults restored'); } }, { label: 'Cancel' }, { label: 'Save', primary: true, action: api => { const o = api.vals(); ['match', 'mismatch', 'gapOpen', 'gapExtend', 'minIdentity', 'k'].forEach(k => { if (o[k] != null) S.align[k] = o[k]; }); App.savePrefs(); App.setTheme(o.theme); toast('Preferences saved'); } }] }), { key: 'Ctrl+Shift+P' });

  // ============ Annotate & Predict ============
  cmd('addAnnotation', 'Add Annotation…', () => {
    const v = V(), d = curDoc(); const i = vsel();
    const ri = i && i.r0 >= 0 ? i.r0 : Math.max(0, v.m.refIndex); const row = d.type === 'sequence' ? v.m.rows[0] : d.rows[ri];
    const len = Bio.ungap(row.seq).length; const s = i ? v.ungappedAt(row, i.c0) : 0, e = i ? Math.max(s + 1, v.ungappedAt(row, i.c1)) : len;
    App.editAnnotationDlg(row, { name: '', type: 'misc_feature', start: s, end: e, strand: 1 }, true);
  }, { enabled: () => !!V() && (curDoc()?.type === 'sequence' || curDoc()?.type === 'alignment') });
  cmd('editAnnotation', 'Edit Selected Annotation…', () => { const h = V().selAnn; App.editAnnotationDlg(h.row, h.a); }, { enabled: () => !!V()?.selAnn });
  cmd('deleteAnnotation', 'Delete Selected Annotation', () => { const v = V(), h = v.selAnn, d = curDoc(); Store.checkpoint('Delete annotation'); h.row.annotations.splice(h.row.annotations.indexOf(h.a), 1); if (d.type === 'sequence') d.annotations = h.row.annotations; v.selAnn = null; Store.touch(d); Store.commit(); v.invalidate(); App.renderViewer(true); toast(`Deleted ${h.a.name}`); }, { enabled: () => !!V()?.selAnn });
  cmd('findORFs', 'Find ORFs…', () => {
    const ds = dnaDocs();
    dialog({ title: 'Find ORFs', body: F.row(F.num('min', 'Minimum length (codons)', 100, { min: 10 }), F.select('start', 'Start codon', [['atg', 'ATG only'], ['any', 'Any (stop to stop)']], 'atg')) + F.check('nested', 'Skip ORFs that lie inside a larger ORF on the same strand', true) + F.check('replace', 'Replace ORF annotations from a previous run', true),
      buttons: [{ label: 'Cancel' }, { label: 'Find', primary: true, action: api => { const o = api.vals(); Store.checkpoint('Find ORFs'); let total = 0;
        ds.forEach(d => { let orfs = Bio.findORFs(d.seq, d.topology === 'circular', o.min, o.start === 'atg', d.geneticCode || 1); if (o.nested) orfs = orfs.filter(x => !orfs.some(y => y !== x && y.strand === x.strand && y.start <= x.start && y.end >= x.end && (y.end - y.start) > (x.end - x.start))); if (o.replace) d.annotations = (d.annotations || []).filter(a => a.type !== 'ORF'); d.annotations = d.annotations || []; orfs.forEach((x, k) => d.annotations.push({ name: `ORF ${k + 1} (${Math.round((x.end - x.start) / 3) - 1} aa)`, type: 'ORF', start: x.start, end: x.end, strand: x.strand })); total += orfs.length; Store.touch(d); });
        Store.commit(); V()?.invalidate(); App.renderViewer(true); App.renderTable(); toast(`Found ${total} ORF${total === 1 ? '' : 's'}`); } }] });
  }, { enabled: () => dnaDocs().length > 0 });
  cmd('findMotif', 'Find Motifs…', () => {
    const ds = seqDocs(); const prot = ds.every(d => d.molType === 'Protein');
    dialog({ title: 'Find Motifs', body: F.row(F.text('m', 'Motif (IUPAC)', prot ? 'N*[ST]' : 'TATAAT'), F.text('name', 'Annotation name', 'motif')) + F.row(F.num('mm', 'Mismatches', 0, { min: 0, max: 5 }), F.select('type', 'Annotation type', ['motif', 'misc_feature', 'primer_bind', 'regulatory'], 'motif')) + (prot ? '' : F.check('both', 'Both strands', true)),
      buttons: [{ label: 'Cancel' }, { label: 'Annotate', primary: true, action: api => { const o = api.vals(); if (!o.m.trim()) return false; Store.checkpoint('Find motifs'); let n = 0;
        ds.forEach(d => { const hits = Bio.findMotif(Bio.ungap(d.seq), o.m.replace(/[^A-Za-z*]/g, ''), { bothStrands: o.both, mismatches: o.mm, protein: d.molType === 'Protein' }); d.annotations = d.annotations || []; hits.forEach(h => d.annotations.push({ name: o.name || o.m, type: o.type, start: h.start, end: h.end, strand: h.strand })); n += hits.length; if (hits.length) Store.touch(d); });
        Store.commit(); V()?.invalidate(); App.renderViewer(true); toast(`${n} match${n === 1 ? '' : 'es'} annotated`); } }] });
  }, { enabled: () => seqDocs().length > 0 });
  cmd('transferAnnotations', 'Annotate from Reference…', () => {
    const targets = dnaDocs(); const sources = Store.db.docs.filter(d => d.type === 'sequence' && d.molType !== 'Protein' && (d.annotations || []).length && d.folderId !== 'trash' && !S.sel.includes(d.id));
    if (!sources.length) return toast('No other annotated sequences found in the database', true);
    dialog({ title: 'Annotate from Reference', body: F.select('src', 'Copy annotations from', sources.map(d => [d.id, `${d.name} (${d.annotations.length} annotations)`]), sources[0].id) + F.num('id', 'Minimum identity (%)', 90, { min: 60, max: 100 }) + F.note(`Each annotation of the reference (≥ 15 bp) is searched in ${targets.length} target sequence${targets.length > 1 ? 's' : ''}; matches covering ≥ 90% of the feature are copied.`),
      buttons: [{ label: 'Cancel' }, { label: 'Annotate', primary: true, action: api => busy('Transferring annotations', () => { const o = api.vals(); const src = Store.doc(o.src); let n = 0; Store.checkpoint('Transfer annotations');
        targets.forEach(t => { t.annotations = t.annotations || []; for (const a of src.annotations) { if (a.end - a.start < 15) continue; const q = src.seq.slice(a.start, a.end); const [h] = Bio.similaritySearch(q, [{ docId: t.id, rowIndex: 0, name: t.name, seq: t.seq }]); if (!h || h.identity * 100 < o.id || h.coverage < 0.9) continue; if (t.annotations.some(x => x.name === a.name && x.start === h.tStart)) continue; t.annotations.push({ ...a, start: h.tStart, end: h.tEnd, strand: (a.strand || 1) * h.strand, qualifiers: { ...(a.qualifiers || {}), note: `transferred from ${src.name}, ${(h.identity * 100).toFixed(1)}% identity` } }); n++; } Store.touch(t); });
        Store.commit(); V()?.invalidate(); App.renderViewer(true); toast(`Transferred ${n} annotation${n === 1 ? '' : 's'}`); }) }] });
  }, { enabled: () => dnaDocs().length > 0 });
  cmd('clearAnnotations', 'Remove Annotations…', () => {
    const ds = seqDocs(); const types = [...new Set(ds.flatMap(d => (d.annotations || []).map(a => a.type)))]; if (!types.length) return toast('No annotations to remove', true);
    dialog({ title: 'Remove Annotations', body: F.select('t', 'Type', [['*', 'All annotations'], ...types], types.includes('ORF') ? 'ORF' : '*'), buttons: [{ label: 'Cancel' }, { label: 'Remove', danger: true, action: api => { const t = api.vals().t; Store.checkpoint('Remove annotations'); ds.forEach(d => { d.annotations = t === '*' ? [] : (d.annotations || []).filter(a => a.type !== t); Store.touch(d); }); Store.commit(); V()?.invalidate(); App.renderViewer(true); } }] });
  }, { enabled: () => seqDocs().length > 0 });

  function enzymeGrid(seqs, circular, checked) {
    return `<div class="enz-grid">${Bio.ENZYMES.map(e => { const n = seqs.length === 1 ? Bio.findSites(seqs[0], circular, [e]).length : null; return `<label><input type="checkbox" name="enz" value="${e.name}" ${checked(e, n) ? 'checked' : ''}>${e.name}${n != null ? ` <small>(${n})</small>` : ''}</label>`; }).join('')}</div>`;
  }

  // ============ comparison, PCR and assembly ============
  cmd('dotPlot', 'Dot Plot…', () => {
    const recs = seqRecords();
    const others = Store.db.docs.filter(x => x.type === 'sequence' && x.folderId !== 'trash').slice(0, 200).map(x => [`doc:${x.id}`, `${x.name} (${fmt(Bio.ungap(x.seq).length)})`]);
    const choices = [...recs.map((r, i) => [`sel:${i}`, `${r.name} (${fmt(r.seq.length)}, selected)`]), ...others];
    dialog({
      title: 'Dot Plot',
      body: F.row(F.select('a', 'Horizontal sequence', choices, 'sel:0'), F.select('b', 'Vertical sequence', choices, recs.length > 1 ? 'sel:1' : 'sel:0'))
        + F.row(F.num('word', 'Word size', 10, { min: 4, max: 40 }), F.select('both', 'Strands', [['1', 'Both strands'], ['0', 'Forward only']], '1'))
        + F.note('A diagonal run of dots is a shared stretch; a line crossing the other way is an inversion, and a gap in the diagonal is an indel.'),
      buttons: [{ label: 'Cancel' }, { label: 'Plot', primary: true, action: api => {
        const o = api.vals();
        const get = v => { if (v.startsWith('sel:')) { const r = recs[+v.slice(4)]; return { name: r.name, seq: r.seq }; } const x = Store.doc(v.slice(4)); return { name: x.name, seq: Bio.ungap(x.seq) }; };
        const a = get(o.a), b = get(o.b);
        if (!a.seq.length || !b.seq.length) { toast('Both sequences need bases.', true); return false; }
        Store.checkpoint('Dot plot');
        addDocs([{ type: 'dotplot', name: `${a.name} vs ${b.name}`, a, b, params: { word: o.word || 10, bothStrands: o.both === '1' }, description: `Dot plot, word size ${o.word || 10}`, molType: 'DNA' }]);
      } }],
    });
  }, { enabled: () => seqRecords().length >= 1 });

  cmd('simulatePCR', 'Simulate PCR…', () => {
    const d = curSeqDoc();
    const shortSeqs = Store.db.docs.filter(x => x.type === 'sequence' && x.molType !== 'Protein' && x.folderId !== 'trash' && Bio.ungap(x.seq).length <= 60);
    const guessF = shortSeqs.find(x => /\bF\b|forward|fwd/i.test(x.name)), guessR = shortSeqs.find(x => /\bR\b|reverse|rev/i.test(x.name));
    const api = dialog({
      title: `Simulate PCR — ${d.name}`, wide: true,
      body: F.row(F.text('f', 'Forward primer (5′→3′)', guessF ? Bio.ungap(guessF.seq) : ''), F.text('r', 'Reverse primer (5′→3′)', guessR ? Bio.ungap(guessR.seq) : ''))
        + F.row(F.num('mm', 'Mismatches allowed', 0, { min: 0, max: 4 }), F.num('max', 'Largest product (bp)', 10000, { min: 100 }))
        + `<div class="grid-tools"><button class="btn" type="button" data-go>Find products</button><span class="note" data-msg>The last five bases at each 3′ end must match exactly, as a polymerase will not extend from a mismatched terminus.</span></div>`
        + `<div class="result-box"><table class="grid"><thead><tr><th></th><th>Product</th><th>Binds</th><th>Fwd Tm</th><th>Rev Tm</th><th>Mismatches</th></tr></thead><tbody data-res><tr><td colspan="6" class="note">Enter both primers, then press “Find products”.</td></tr></tbody></table></div>`,
      buttons: [{ label: 'Close' }, { label: 'Save selected product', primary: true, action: () => save() }],
    });
    let products = [];
    const go = () => {
      const o = api.vals(), f = Bio.clean(o.f), r = Bio.clean(o.r);
      if (f.length < 10 || r.length < 10) { $('[data-msg]', api.form).textContent = 'Both primers need at least 10 bases.'; return; }
      const res = Bio.simulatePCR(d.seq, f, r, { circular: d.topology === 'circular', mismatches: o.mm || 0, maxLength: o.max || 10000 });
      products = res.products;
      $('[data-msg]', api.form).textContent = `${res.forwardSites} forward and ${res.reverseSites} reverse binding sites.`;
      $('[data-res]', api.form).innerHTML = products.length
        ? products.map((p, k) => `<tr><td><input type="radio" name="prod" value="${k}" ${k ? '' : 'checked'} aria-label="Product ${k + 1}"></td><td class="num">${fmt(p.length)} bp</td><td>${fmt(p.start + 1)}–${fmt(p.end)}</td><td class="num">${Bio.tm(Bio.clean(o.f)).toFixed(1)}</td><td class="num">${Bio.tm(Bio.clean(o.r)).toFixed(1)}</td><td class="num">${p.fwdSite.mismatches + p.revSite.mismatches}</td></tr>`).join('')
        : '<tr><td colspan="6">No product. Check the primer orientation, or allow a mismatch.</td></tr>';
    };
    $('[data-go]', api.form).onclick = go;
    if (guessF && guessR) go();
    function save() {
      const k = +($('input[name=prod]:checked', api.form)?.value ?? -1), p = products[k];
      if (!p) { toast('Find and pick a product first.', true); return false; }
      Store.checkpoint('PCR product');
      const anns = (d.annotations || []).filter(a => a.start >= p.start && a.end <= p.start + p.length).map(a => ({ ...a, start: a.start - p.start, end: a.end - p.start }));
      anns.push({ name: 'Forward primer', type: 'primer_bind', start: 0, end: Bio.clean(api.vals().f).length, strand: 1 });
      anns.push({ name: 'Reverse primer', type: 'primer_bind', start: p.length - Bio.clean(api.vals().r).length, end: p.length, strand: -1 });
      addDocs([rec2doc({ name: `${d.name} PCR product (${fmt(p.length)} bp)`, seq: p.seq, molType: 'DNA', annotations: anns, description: `Amplified from ${d.name}, ${fmt(p.start + 1)}–${fmt(p.end)}` })], d.folderId);
    }
  }, { enabled: () => !!curSeqDoc() && curSeqDoc().molType !== 'Protein' });

  cmd('assembleFrags', 'Assemble Fragments…', () => {
    const ds = dnaDocs();
    dialog({
      title: 'Assemble Fragments',
      body: `<p>Joins ${ds.length} fragments wherever one ends with the same bases another begins with, trying both orientations — the overlap-directed join used by Gibson and In-Fusion cloning.</p>`
        + F.row(F.num('min', 'Minimum overlap (bp)', 20, { min: 8 }), F.num('max', 'Largest overlap to test (bp)', 120, { min: 20 }))
        + F.check('circ', 'Circularise when the ends overlap', true) + F.text('name', 'Name', 'Assembled construct'),
      buttons: [{ label: 'Cancel' }, { label: 'Assemble', primary: true, action: api => busy('Assembling', () => {
        const o = api.vals();
        const res = Bio.assembleFragments(ds.map(x => ({ name: x.name, seq: x.seq })), { minOverlap: o.min, maxOverlap: o.max, circular: o.circ });
        if (res.order.length < 2) throw new Error(`No fragment overlapped ${ds[0].name} by ${o.min} bp or more. Lower the minimum overlap, or check that the fragments really share ends.`);
        Store.checkpoint('Assemble fragments');
        const anns = res.order.map(x => ({ name: x.name, type: 'misc_feature', start: x.start, end: Math.min(x.end, res.seq.length), strand: 1 }));
        addDocs([rec2doc({ name: o.name, seq: res.seq, molType: 'DNA', topology: res.circular ? 'circular' : 'linear', annotations: anns, description: `${res.order.length} fragments joined${res.circular ? ', circularised' : ''}` })]);
        toast(res.missing.length ? `Joined ${res.order.length} fragments; ${res.missing.length} did not overlap: ${res.missing.join(', ')}` : `Joined all ${res.order.length} fragments into ${fmt(res.seq.length)} bp${res.circular ? ' (circular)' : ''}`, res.missing.length > 0);
      }) }],
    });
  }, { enabled: () => dnaDocs().length >= 2 });

  cmd('trimQuality', 'Trim by Quality…', () => {
    const ds = selDocs().filter(x => x.trace || x.quality);
    dialog({
      title: 'Trim by Quality',
      body: `<p>Walks in from each end until a window of bases clears the threshold, which removes the noisy run-in and the decaying tail of a read.</p>`
        + F.row(F.num('q', 'Phred threshold', 20, { min: 5, max: 60 }), F.num('win', 'Window (bases)', 10, { min: 3, max: 50 }))
        + F.select('mode', 'Result', [['mark', 'Mark the trimmed region in the chromatogram'], ['copy', 'Also save the trimmed sequence as a new document']], 'mark'),
      buttons: [{ label: 'Cancel' }, { label: 'Trim', primary: true, action: api => {
        const o = api.vals(); Store.checkpoint('Trim by quality'); const made = [];
        let kept = 0, total = 0;
        for (const x of ds) {
          const q = (x.trace || x).quality; if (!q || !q.length) continue;
          const t = Bio.trimByQuality(q, o.q, o.win);
          x.traceTrim = t; Store.touch(x);
          total += q.length; kept += t.end - t.start;
          if (o.mode === 'copy' && t.end > t.start) made.push(rec2doc({ name: `${x.name} trimmed`, seq: Bio.ungap(x.seq).slice(t.start, t.end), molType: x.molType || 'DNA', description: `Quality-trimmed ${fmt(t.start + 1)}–${fmt(t.end)} of ${x.name}` }));
        }
        if (made.length) addDocs(made, ds[0].folderId); else { Store.commit(); afterChange(); }
        toast(`Kept ${fmt(kept)} of ${fmt(total)} bases (${Math.round((kept / Math.max(1, total)) * 100)}%) across ${ds.length} read${ds.length > 1 ? 's' : ''}`);
      } }],
    });
  }, { enabled: () => selDocs().some(x => x.trace || x.quality) });

  cmd('setCode', 'Set Genetic Code…', () => {
    const ds = dnaDocs();
    dialog({
      title: 'Set Genetic Code',
      body: F.select('code', `Translation table for ${ds.length} sequence${ds.length > 1 ? 's' : ''}`, Bio.codeList(), ds[0].geneticCode || 1)
        + F.note('The table is stored with the document and used by Translate, Find ORFs, the translation track and codon usage.'),
      buttons: [{ label: 'Cancel' }, { label: 'Apply', primary: true, action: api => {
        const c = +api.vals().code; Store.checkpoint('Set genetic code');
        ds.forEach(x => { x.geneticCode = c; Store.touch(x); });
        Store.commit(); App.renderTable(); App.renderViewer(true); toast(`Using the ${Bio.codeName(c)} table`);
      } }],
    });
  }, { enabled: () => dnaDocs().length > 0 });

  cmd('bootstrap', 'Bootstrap Support…', () => {
    const a = alnDoc();
    dialog({
      title: 'Bootstrap Support',
      body: `<p>Resamples the ${fmt(a.ncols)} alignment columns with replacement, rebuilds the tree each time, and scores every clade of the original tree by how often it comes back.</p>`
        + F.row(F.num('reps', 'Replicates', 100, { min: 10, max: 1000 }), F.select('method', 'Method', [['nj', 'Neighbor-Joining'], ['upgma', 'UPGMA']], 'nj'), F.select('model', 'Distance', [['JC69', 'Jukes-Cantor'], ['p', 'p-distance']], 'JC69'))
        + F.text('name', 'Name', `${a.name.replace(/ alignment$/, '')} tree`),
      buttons: [{ label: 'Cancel' }, { label: 'Build', primary: true, action: api => busy('Resampling', () => {
        const o = api.vals();
        const rows = a.rows.filter(r => !(a.subtype === 'contig' && r.ref)).map(r => ({ name: r.name, seq: (' '.repeat(r.start) + r.seq).padEnd(a.ncols, ' ') }));
        const res = Bio.bootstrapTree(rows, { replicates: o.reps, method: o.method, model: o.model });
        Store.checkpoint('Bootstrap tree');
        addDocs([{ type: 'tree', name: o.name, newick: Bio.toNewick(res.tree), method: `${o.method === 'nj' ? 'Neighbor-Joining' : 'UPGMA'}, ${o.model === 'p' ? 'p-distance' : 'Jukes-Cantor'}, ${res.replicates} bootstrap replicates`, description: `${rows.length} taxa, ${res.replicates} replicates` }]);
        toast(`Built from ${res.replicates} replicates — values below about 70 are weak support`);
      }) }],
    });
  }, { enabled: () => !!alnDoc() && alnDoc().rows.length >= 4 });

  cmd('restrictionClone', 'Restriction Cloning…', () => {
    const dna = Store.db.docs.filter(x => x.type === 'sequence' && x.molType !== 'Protein' && x.folderId !== 'trash');
    const sel = dnaDocs();
    const opts = dna.map(x => [x.id, `${x.name} (${fmt(Bio.ungap(x.seq).length)} bp, ${x.topology || 'linear'})`]);
    const vecId = (sel.find(x => x.topology === 'circular') || sel[0] || dna[0]).id;
    const insId = (sel.find(x => x.id !== vecId) || dna.find(x => x.id !== vecId) || dna[0]).id;
    const api = dialog({
      title: 'Restriction Cloning', wide: true,
      body: F.row(F.select('vec', 'Vector', opts, vecId), F.select('ins', 'Insert', opts, insId))
        + `<div class="fld"><span>Enzymes — pick the ones you would cut both molecules with</span>${enzymeGrid([], false, e => ['EcoRI', 'BamHI'].includes(e.name))}</div>`
        + `<div class="grid-tools"><button class="btn" type="button" data-go>Cut and ligate</button><span class="note" data-msg>Fragments are joined only where the overhangs actually anneal, so an incompatible pair simply will not appear.</span></div>`
        + `<div class="result-box"><table class="grid"><thead><tr><th></th><th>Vector backbone</th><th>Insert</th><th>Orientation</th><th>Product</th></tr></thead><tbody data-res></tbody></table></div>`,
      buttons: [{ label: 'Cancel' }, { label: 'Create construct', primary: true, action: () => save() }],
    });
    let combos = [];
    const go = () => {
      const o = api.vals(), enz = o.enz || [];
      if (enz.length < 1) { $('[data-msg]', api.form).textContent = 'Pick at least one enzyme.'; return; }
      const v = Store.doc(o.vec), ins = Store.doc(o.ins);
      const vd = Bio.digestEnds(v.seq, v.topology === 'circular', enz);
      const id = Bio.digestEnds(ins.seq, ins.topology === 'circular', enz);
      combos = [];
      for (const vf of vd.fragments) for (const inf of id.fragments) {
        if (vf.length < 200) continue;
        const prod = Bio.ligate(vf, inf);
        if (prod) combos.push({ vf, inf, prod, v, ins });
      }
      combos.sort((a, b) => b.vf.length - a.vf.length || a.prod.seq.length - b.prod.seq.length);
      combos = combos.slice(0, 12);
      $('[data-msg]', api.form).textContent = `${v.name}: ${vd.fragments.length} fragment${vd.fragments.length === 1 ? '' : 's'} · ${ins.name}: ${id.fragments.length}`;
      $('[data-res]', api.form).innerHTML = combos.length
        ? combos.map((c, k) => `<tr><td><input type="radio" name="combo" value="${k}" ${k ? '' : 'checked'} aria-label="Construct ${k + 1}"></td><td class="num">${fmt(c.vf.length)} bp <span class="note">${esc(c.vf.leftEnzyme || 'end')}…${esc(c.vf.rightEnzyme || 'end')}</span></td><td class="num">${fmt(c.inf.length)} bp</td><td>${c.prod.flipped ? 'reverse' : 'forward'}</td><td class="num">${fmt(c.prod.seq.length)} bp circular</td></tr>`).join('')
        : '<tr><td colspan="5">No pair of fragments has annealing ends. Check that both molecules carry the sites, and that the overhangs match.</td></tr>';
    };
    $('[data-go]', api.form).onclick = go; go();
    function save() {
      const k = +($('input[name=combo]:checked', api.form)?.value ?? -1), c = combos[k];
      if (!c) { toast('Cut first, then pick a construct.', true); return false; }
      Store.checkpoint('Restriction cloning');
      const anns = [];
      const shift = (list, from, to, delta, flip, len) => (list || []).forEach(a => {
        if (a.start < from || a.end > to) return;
        const s0 = flip ? len - (a.end - from) : a.start - from, e0 = flip ? len - (a.start - from) : a.end - from;
        anns.push({ ...a, start: s0 + delta, end: e0 + delta, strand: flip ? -(a.strand || 1) : a.strand });
      });
      shift(c.v.annotations, c.vf.start, c.vf.start + c.vf.length, 0, false, c.vf.length);
      shift(c.ins.annotations, c.inf.start, c.inf.start + c.inf.length, c.prod.insertStart, c.prod.flipped, c.inf.length);
      anns.push({ name: `${c.ins.name} insert`, type: 'misc_feature', start: c.prod.insertStart, end: c.prod.insertStart + c.prod.insertLength, strand: c.prod.flipped ? -1 : 1, color: '#4fb0bf' });
      addDocs([rec2doc({
        name: `${c.v.name} + ${c.ins.name}`, seq: c.prod.seq, molType: 'DNA', topology: 'circular', annotations: anns,
        description: `${fmt(c.vf.length)} bp backbone ligated to a ${fmt(c.inf.length)} bp insert, ${c.prod.flipped ? 'reverse' : 'forward'} orientation`,
      })], c.v.folderId);
    }
  }, { enabled: () => Store.db.docs.filter(x => x.type === 'sequence' && x.molType !== 'Protein' && x.folderId !== 'trash').length >= 2 });

  cmd('exportAlignment', 'Export Alignment…', () => {
    const a = alnDoc() || selDocs().find(x => x.type === 'list');
    const rows = Bio.alignmentRows(a);
    let fmtName = 'Clustal';
    const build = () => fmtName === 'Clustal' ? Bio.toClustal(rows) : fmtName === 'PHYLIP' ? Bio.toPhylip(rows) : fmtName === 'NEXUS' ? Bio.toNexus(rows, a.molType) : rows.map(r => Bio.toFasta(r.name, r.seq)).join('');
    const ext = () => ({ Clustal: '.aln', PHYLIP: '.phy', NEXUS: '.nex', 'FASTA (aligned)': '.fasta' }[fmtName]);
    const api = dialog({
      title: `Export ${a.name}`, wide: true,
      body: `<div class="grid-tools">${['Clustal', 'PHYLIP', 'NEXUS', 'FASTA (aligned)'].map(f => `<button class="btn${f === 'Clustal' ? ' primary' : ''}" type="button" data-f="${esc(f)}">${esc(f)}</button>`).join('')}</div><pre class="textview" style="max-height:48vh"></pre>`
        + F.note('PHYLIP truncates names to ten characters, as the format requires.'),
      buttons: [{ label: 'Copy', action: () => { App.copyText(build()); return false; } }, ...(App.embedded ? [] : [{ label: 'Download', action: () => { App.download(a.name.replace(/\W+/g, '_') + ext(), build()); return false; } }]), { label: 'Close', primary: true }],
    });
    const show = () => { $('.textview', api.form).textContent = build().slice(0, 300000); $$('[data-f]', api.form).forEach(b => b.classList.toggle('primary', b.dataset.f === fmtName)); };
    api.form.addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { fmtName = b.dataset.f; show(); } });
    show();
  }, { enabled: () => !!alnDoc() || selDocs().some(x => x.type === 'list') });

  cmd('exportFeatures', 'Export Annotations…', () => {
    const ds = seqDocs().filter(x => (x.annotations || []).length);
    let kind = 'GFF3';
    const build = () => ds.map(d => (kind === 'GFF3' ? Bio.toGFF3(d.name, Bio.ungap(d.seq).length, d.annotations) : Bio.toBED(d.name, d.annotations))).join('');
    const api = dialog({
      title: 'Export Annotations', wide: true,
      body: `<div class="grid-tools">${['GFF3', 'BED'].map(f => `<button class="btn${f === 'GFF3' ? ' primary' : ''}" type="button" data-f="${f}">${f}</button>`).join('')}<span class="note">${ds.length} sequence${ds.length === 1 ? '' : 's'}, ${fmt(ds.reduce((n, d) => n + d.annotations.length, 0))} features</span></div><pre class="textview" style="max-height:48vh"></pre>`,
      buttons: [{ label: 'Copy', action: () => { App.copyText(build()); return false; } }, ...(App.embedded ? [] : [{ label: 'Download', action: () => { App.download(ds[0].name.replace(/\W+/g, '_') + (kind === 'GFF3' ? '.gff3' : '.bed'), build()); return false; } }]), { label: 'Close', primary: true }],
    });
    const show = () => { $('.textview', api.form).textContent = build().slice(0, 300000); $$('[data-f]', api.form).forEach(b => b.classList.toggle('primary', b.dataset.f === kind)); };
    api.form.addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { kind = b.dataset.f; show(); } });
    show();
  }, { enabled: () => seqDocs().some(x => (x.annotations || []).length) });

  cmd('importFeatures', 'Annotations from GFF / BED…', () => {
    const d = curSeqDoc();
    dialog({
      title: `Add Annotations to ${d.name}`, wide: true,
      body: F.area('text', 'Paste GFF3 or BED', '', '##gff-version 3\nchr1\t.\tCDS\t101\t400\t.\t+\t.\tName=myGene')
        + F.check('replace', 'Remove the existing annotations first', false)
        + F.note(`Coordinates are read onto this sequence as it stands (${fmt(Bio.ungap(d.seq).length)} bp); the sequence name in the file is ignored. GFF is 1-based inclusive, BED 0-based half-open, and each is read by its own rule.`),
      buttons: [{ label: 'Cancel' }, { label: 'Add', primary: true, action: api => {
        const o = api.vals(), text = o.text.trim();
        if (!text) return false;
        const feats = /^\s*(track|browser)/.test(text) || !/\t.*\t.*\t\d+\t\d+/.test(text) ? Bio.parseBED(text) : (text.includes('\t') && text.split('\n').some(l => l.split('\t').length >= 8) ? Bio.parseGFF(text) : Bio.parseBED(text));
        const L = Bio.ungap(d.seq).length;
        const keep = feats.filter(f => f.start >= 0 && f.end <= L && f.end > f.start);
        if (!keep.length) { toast(feats.length ? `All ${feats.length} features fall outside this ${fmt(L)} bp sequence.` : 'No features could be read from that text.', true); return false; }
        Store.checkpoint('Import annotations');
        if (o.replace) d.annotations = [];
        d.annotations = [...(d.annotations || []), ...keep.map(f => ({ name: f.name, type: f.type, start: f.start, end: f.end, strand: f.strand, qualifiers: f.qualifiers }))];
        Store.touch(d); Store.commit(); V()?.invalidate(); App.renderViewer(true);
        toast(`Added ${keep.length} feature${keep.length === 1 ? '' : 's'}${feats.length > keep.length ? `, skipped ${feats.length - keep.length} outside the sequence` : ''}`);
      } }],
    });
  }, { enabled: () => !!curSeqDoc() });

  cmd('detectFeatures', 'Detect Common Elements…', () => {
    const ds = dnaDocs();
    const preview = ds.map(d => ({ d, hits: Bio.detectFeatures(d.seq, d.topology === 'circular') }));
    const total = preview.reduce((n, x) => n + x.hits.length, 0);
    dialog({
      title: 'Detect Common Elements',
      body: `<p>Scans ${ds.length} sequence${ds.length > 1 ? 's' : ''} for ${Bio.FEATURE_LIBRARY.length} standard cloning elements — promoters, operators, ribosome binding sites, purification and epitope tags, protease sites, recombinase sites and sequencing primer sites — on both strands.</p>`
        + `<div class="result-box"><table class="grid"><thead><tr><th>Sequence</th><th>Element</th><th>Position</th><th>Strand</th><th>Mismatches</th></tr></thead><tbody>${
          preview.flatMap(x => x.hits.map(h => `<tr><td>${esc(x.d.name)}</td><td><span class="chip"><i style="background:${Views.annColor({ type: h.type })}"></i>${esc(h.name)}</span></td><td class="num">${fmt(h.start + 1)}–${fmt(h.end)}</td><td>${h.strand < 0 ? 'reverse' : 'forward'}</td><td class="num">${h.mismatches || '—'}</td></tr>`)).join('')
          || '<tr><td colspan="5" class="note">No standard element matched.</td></tr>'}</tbody></table></div>`
        + F.check('strict', 'Exact matches only', false)
        + F.check('replace', 'Remove elements found by an earlier scan', true),
      buttons: [{ label: 'Cancel' }, { label: total ? `Annotate ${total}` : 'Annotate', primary: true, action: api => {
        const o = api.vals(); Store.checkpoint('Detect elements'); let n = 0;
        ds.forEach(d => {
          const hits = Bio.detectFeatures(d.seq, d.topology === 'circular', { strict: o.strict });
          if (o.replace) d.annotations = (d.annotations || []).filter(a => !a.detected);
          d.annotations = d.annotations || [];
          hits.forEach(h => d.annotations.push({ name: h.name, type: h.type, start: h.start, end: h.end, strand: h.strand, detected: true, qualifiers: h.mismatches ? { note: `${h.mismatches} mismatch${h.mismatches > 1 ? 'es' : ''} to the reference element` } : {} }));
          n += hits.length; Store.touch(d);
        });
        Store.commit(); V()?.invalidate(); App.renderViewer(true);
        toast(n ? `Annotated ${n} element${n === 1 ? '' : 's'}` : 'No standard element matched', !n);
      } }],
    });
  }, { enabled: () => dnaDocs().length > 0 });

  cmd('codonAlign', 'Codon Align…', () => {
    const recs = seqRecords().filter(r => r.molType !== 'Protein');
    const frames = recs.map(r => Bio.bestCodingFrame(r.seq, (Store.doc(r.docId) || {}).geneticCode || 1));
    dialog({
      title: 'Codon Align',
      body: `<p>Translates each of the ${recs.length} sequences, aligns the proteins, then puts the codons back. Every gap lands on a codon boundary, so the alignment stays in frame where a nucleotide alignment would slip.</p>`
        + `<div class="result-box"><table class="grid"><thead><tr><th>Sequence</th><th>Length</th><th>Best frame</th><th>Internal stops</th></tr></thead><tbody>${
          recs.map((r, i) => { const aa = Bio.translate(r.seq.slice(frames[i]), 0, false, 1); const stops = (aa.slice(0, -1).match(/\*/g) || []).length;
            return `<tr><td>${esc(r.name)}</td><td class="num">${fmt(r.seq.length)}</td><td class="num">${frames[i] + 1}</td><td class="num" style="color:${stops ? 'var(--warn)' : 'inherit'}">${stops || '—'}</td></tr>`; }).join('')
        }</tbody></table></div>`
        + F.row(F.select('frame', 'Reading frame', [['auto', 'Detect per sequence'], ['0', 'Frame 1 for all']], 'auto'), F.select('code', 'Genetic code', Bio.codeList(), (Store.doc(recs[0].docId) || {}).geneticCode || 1))
        + F.check('thorough', 'Try every sequence as the pivot', recs.length <= 8)
        + F.text('name', 'Name', `${recs.length} sequences codon alignment`),
      buttons: [{ label: 'Cancel' }, { label: 'Align', primary: true, action: api => busy('Aligning codons', () => {
        const o = api.vals();
        const res = Bio.codonAlign(recs.map(r => ({ name: r.name, seq: r.seq })), { geneticCode: +o.code, detectFrame: o.frame === 'auto', thorough: o.thorough });
        Store.checkpoint('Codon align');
        addDocs([{ type: 'alignment', subtype: 'msa', name: o.name, rows: res.rows, ncols: res.ncols, molType: 'DNA', geneticCode: +o.code,
          description: `${recs.length} sequences aligned as codons with the ${Bio.codeName(+o.code)} table` }]);
        toast(`${fmt(res.ncols)} columns, ${fmt(res.ncols / 3)} codons${res.trimmed ? ` · ${res.trimmed} sequence(s) trimmed to a whole number of codons` : ''}`);
      }) }],
    });
  }, { enabled: () => seqRecords().filter(r => r.molType !== 'Protein').length >= 2 });

  cmd('tidyAlignment', 'Remove Empty Columns', () => {
    const a = alnDoc();
    const padded = a.rows.map(r => ('-'.repeat(r.start || 0) + r.seq).padEnd(a.ncols, '-'));
    const keep = [];
    for (let c = 0; c < a.ncols; c++) if (padded.some(p => p[c] !== '-' && p[c] !== ' ')) keep.push(c);
    const dropped = a.ncols - keep.length;
    if (!dropped) return toast('Every column holds at least one residue.');
    Store.checkpoint('Remove empty columns');
    a.rows.forEach((r, i) => {
      const compact = keep.map(c => padded[i][c]).join('');
      const first = compact.search(/[^-]/);
      r.start = first < 0 ? 0 : first;
      r.seq = first < 0 ? '' : compact.slice(first).replace(/-+$/, '');
      delete r._cm; delete r._lanes;
    });
    a.ncols = keep.length;
    Store.touch(a); Store.commit();
    V()?.invalidate(); App.renderViewer(true); App.renderTable();
    toast(`Removed ${fmt(dropped)} all-gap column${dropped === 1 ? '' : 's'}`);
  }, { enabled: () => !!alnDoc() });

  cmd('profileSearch', 'Search with a Profile…', () => {
    const a = alnDoc();
    const rows = a.subtype === 'contig' ? a.rows.filter(r => !r.ref) : a.rows;
    const protein = a.molType === 'Protein';
    let profile;
    try { profile = Bio.buildProfile(rows, a.ncols, { protein }); }
    catch (e) { return toast(e.message, true); }
    dialog({
      title: 'Search with a Profile',
      body: `<p>Scores every position of each target against this ${fmt(profile.length)}-column profile built from ${fmt(rows.length)} sequences. A column the family never varies counts for far more than one that drifts, which is what a plain motif search cannot do.</p>`
        + `<dl class="info-grid"><dt>Consensus</dt><dd style="font-family:var(--font-mono);overflow-wrap:anywhere">${esc(profile.consensus)}</dd><dt>Information</dt><dd>${profile.information.toFixed(1)} bits over ${fmt(profile.length)} columns</dd></dl>`
        + F.row(F.num('min', 'Minimum score (% of best possible)', 80, { min: 40, max: 100 }), F.select('scope', 'Search', [['all', 'All documents'], ['folder', `Current folder (${esc(Store.folder(S.folderId).name)})`]], 'all'))
        + (protein ? '' : F.check('both', 'Both strands', true))
        + F.text('name', 'Name', `Profile hits: ${a.name.replace(/ alignment$/, '')}`),
      buttons: [{ label: 'Cancel' }, { label: 'Search', primary: true, action: api => busy('Scanning', () => {
        const o = api.vals();
        const pool = Store.db.docs.filter(x => x.folderId !== 'trash' && (o.scope === 'all' || x.folderId === S.folderId) && x.type === 'sequence' && (x.molType === 'Protein') === protein);
        const hits = [];
        for (const x of pool) {
          for (const h of Bio.scanProfile(profile, x.seq, { minFraction: (o.min || 80) / 100, bothStrands: o.both })) {
            hits.push({ ...h, docId: x.id, name: x.name });
          }
        }
        hits.sort((p, q) => q.score - p.score);
        Store.checkpoint('Profile search');
        addDocs([{ type: 'profile', name: o.name, profile, hits: hits.slice(0, 500), molType: a.molType,
          description: `${hits.length} match${hits.length === 1 ? '' : 'es'} at ${o.min}% in ${fmt(pool.length)} sequences · profile of ${fmt(rows.length)} sequences, ${fmt(profile.length)} columns` }]);
        toast(hits.length ? `${hits.length} match${hits.length === 1 ? '' : 'es'} across ${new Set(hits.map(h => h.docId)).size} sequence(s)` : 'Nothing scored above the threshold', !hits.length);
      }) }],
    });
  }, { enabled: () => !!alnDoc() && alnDoc().rows.length >= 3 });

  cmd('enzymeChooser', 'Choose Cloning Enzymes…', () => {
    const dna = Store.db.docs.filter(x => x.type === 'sequence' && x.molType !== 'Protein' && x.folderId !== 'trash');
    const opts = dna.map(x => [x.id, `${x.name} (${fmt(Bio.ungap(x.seq).length)} bp)`]);
    const sel = dnaDocs();
    const api = dialog({
      title: 'Choose Cloning Enzymes', wide: true,
      body: F.row(F.select('vec', 'Should cut (vector)', opts, (sel[0] || dna[0]).id), F.select('ins', 'Should not cut (insert)', opts, (sel[1] || dna.find(x => x.id !== (sel[0] || dna[0]).id) || dna[0]).id))
        + F.row(F.num('minCuts', 'Fewest cuts in the vector', 1, { min: 1 }), F.num('maxCuts', 'Most cuts in the vector', 1, { min: 1 }))
        + `<div class="result-box"><table class="grid"><thead><tr><th>Enzyme</th><th>Site</th><th>Overhang</th><th>Cuts vector</th><th>Cuts insert</th><th>Positions in vector</th></tr></thead><tbody data-res></tbody></table></div>`
        + F.note('An enzyme that cuts the vector once and never cuts the insert gives a clean directional path. Two such enzymes with different overhangs stop the insert going in backwards.'),
      buttons: [{ label: 'Close', primary: true }],
    });
    const go = () => {
      const o = api.vals(), v = Store.doc(o.vec), ins = Store.doc(o.ins);
      const vSites = {}, iSites = {};
      Bio.findSites(v.seq, v.topology === 'circular').forEach(x => { vSites[x.enzyme] = (vSites[x.enzyme] || []).concat(x.cut); });
      Bio.findSites(ins.seq, ins.topology === 'circular').forEach(x => { iSites[x.enzyme] = (iSites[x.enzyme] || []).concat(x.cut); });
      const rows = Bio.ENZYMES
        .map(e => ({ e, v: (vSites[e.name] || []).length, i: (iSites[e.name] || []).length, pos: vSites[e.name] || [] }))
        .filter(r => r.v >= (o.minCuts || 1) && r.v <= (o.maxCuts || 1) && r.i === 0)
        .sort((a, b) => a.v - b.v || a.e.name.localeCompare(b.e.name));
      const over = e => (e.cut3 === e.cut ? 'blunt' : `${e.cut3 > e.cut ? "5'" : "3'"} ${Math.abs(e.cut3 - e.cut)} nt`);
      $('[data-res]', api.form).innerHTML = rows.length
        ? rows.map(r => `<tr><td>${esc(r.e.name)}${r.e.iis ? ' <span class="note">(Type IIS)</span>' : ''}</td><td style="font-family:var(--font-mono)">${esc(r.e.site)}</td><td>${over(r.e)}</td><td class="num">${r.v}</td><td class="num">${r.i}</td><td>${r.pos.slice(0, 8).map(fmt).join(', ')}${r.pos.length > 8 ? ' …' : ''}</td></tr>`).join('')
        : '<tr><td colspan="6">No enzyme in the table fits. Widen the cut range, or pick a different pair.</td></tr>';
    };
    api.form.addEventListener('change', go); go();
  }, { enabled: () => Store.db.docs.filter(x => x.type === 'sequence' && x.molType !== 'Protein' && x.folderId !== 'trash').length >= 2 });

  cmd('report', 'Document Report…', () => {
    const d = curDoc(), st = Store.stats(d);
    const esc2 = Views.esc;
    const row = (k, v) => `<tr><th>${esc2(k)}</th><td>${v}</td></tr>`;
    let body = `<table><tbody>
      ${row('Document', esc2(d.name))}
      ${row('Type', esc2(App.kindName(d)))}
      ${d.description ? row('Description', esc2(d.description)) : ''}
      ${d.organism ? row('Organism', esc2(d.organism)) : ''}
      ${row('Folder', esc2(Store.folderPath(d.folderId)))}
      ${st.length ? row('Length', `${fmt(st.length)} ${d.type === 'alignment' ? 'columns' : d.molType === 'Protein' ? 'aa' : 'bp'}`) : ''}
      ${st.gc != null ? row('GC content', (st.gc * 100).toFixed(1) + '%') : ''}
      ${d.type !== 'sequence' ? row('Sequences', fmt(st.n)) : ''}
      ${st.pairwise != null ? row('Pairwise identity', (st.pairwise * 100).toFixed(1) + '%') : ''}
      ${d.topology ? row('Topology', esc2(d.topology)) : ''}
      ${d.molType !== 'Protein' && d.type === 'sequence' ? row('Genetic code', esc2(Bio.codeName(d.geneticCode))) : ''}
      ${row('Modified', new Date(d.modified).toLocaleString())}
      ${d.notes ? row('Notes', esc2(d.notes).replace(/\n/g, '<br>')) : ''}
    </tbody></table>`;
    if (d.type === 'sequence' && (d.annotations || []).length) {
      body += `<h2>Annotations (${d.annotations.length})</h2><table><thead><tr><th>Name</th><th>Type</th><th>From</th><th>To</th><th>Length</th><th>Strand</th></tr></thead><tbody>${
        d.annotations.slice().sort((a, b) => a.start - b.start).map(a => `<tr><td>${esc2(a.name)}</td><td>${esc2(a.type)}</td><td class="n">${fmt(a.start + 1)}</td><td class="n">${fmt(a.end)}</td><td class="n">${fmt(a.end - a.start)}</td><td>${a.strand < 0 ? 'reverse' : a.strand > 0 ? 'forward' : '—'}</td></tr>`).join('')}</tbody></table>`;
    }
    if (d.type === 'sequence' && d.molType !== 'Protein') {
      const unique = Object.entries(Bio.findSites(d.seq, d.topology === 'circular').reduce((m, x) => { (m[x.enzyme] = m[x.enzyme] || []).push(x.cut); return m; }, {})).filter(([, v]) => v.length === 1);
      if (unique.length) body += `<h2>Unique cutters (${unique.length})</h2><p>${unique.map(([k, v]) => `${esc2(k)} (${fmt(v[0])})`).join(' · ')}</p>`;
    }
    if (d.type === 'sequence' && d.molType === 'Protein') {
      const p = Bio.proteinProps(d.seq);
      body += `<h2>Protein properties</h2><table><tbody>${row('Molecular weight', (p.weight / 1000).toFixed(2) + ' kDa')}${row('Isoelectric point', p.pI.toFixed(2))}${row('GRAVY', p.gravy.toFixed(3))}${row('Extinction at 280 nm', fmt(p.extinctionReduced) + ' M⁻¹cm⁻¹ (reduced)')}</tbody></table>`;
    }
    if (d.type === 'alignment') {
      body += `<h2>Sequences (${d.rows.length})</h2><table><thead><tr><th>Name</th><th>Ungapped length</th><th>Starts at column</th></tr></thead><tbody>${
        d.rows.map(r => `<tr><td>${esc2(r.name)}${r.ref ? ' (reference)' : ''}</td><td class="n">${fmt(Bio.ungap(r.seq).length)}</td><td class="n">${fmt((r.start || 0) + 1)}</td></tr>`).join('')}</tbody></table>`;
    }
    const html = `<!doctype html><meta charset="utf-8"><title>${esc2(d.name)} — report</title>
<style>
 body{font:14px/1.5 "IBM Plex Sans",system-ui,sans-serif;color:#11161d;max-width:860px;margin:36px auto;padding:0 20px}
 h1{font-size:21px;margin:0 0 4px} h2{font-size:15px;margin:26px 0 8px;border-bottom:1px solid #e4e7ec;padding-bottom:4px}
 table{border-collapse:collapse;width:100%;margin:6px 0} th,td{border-bottom:1px solid #e9ecf1;padding:5px 8px;text-align:left;font-size:13px}
 thead th{background:#f4f6f9;font-weight:600} tbody th{width:180px;color:#5b6673;font-weight:500}
 td.n{text-align:right;font-variant-numeric:tabular-nums} .foot{margin-top:30px;color:#8a94a0;font-size:11.5px}
 @media print{body{margin:0;max-width:none} h2{break-after:avoid} tr{break-inside:avoid}}
</style>
<h1>${esc2(d.name)}</h1><p style="color:#5b6673;margin:0 0 18px">${esc2(App.kindName(d))} · generated ${new Date().toLocaleString()}</p>
${body}
<p class="foot">Helix Workbench</p>`;
    App.showText(`Report — ${d.name}`, html, d.name.replace(/\W+/g, '_') + '_report.html');
  }, { enabled: () => !!curDoc() });

  // ============ public databases ============
  function offlineNote(e) {
    if (!e || !e.offline) return false;
    dialog({ title: 'No way out to the network', body: `<p>${esc(e.message)}</p>`, buttons: [{ label: 'Close', primary: true }] });
    return true;
  }
  const runOnline = async fn => { try { return await fn(); } catch (e) { if (!offlineNote(e)) toast(e.message, true); return null; } };
  const blastEmail = () => { try { return localStorage.getItem('helix-contact') || ''; } catch (_) { return ''; } };
  const rememberEmail = v => { try { localStorage.setItem('helix-contact', v); } catch (_) { /* storage blocked */ } };

  cmd('fetchAccession', 'Fetch by Accession…', () => {
    dialog({
      title: 'Fetch by Accession',
      body: F.row(F.text('ids', 'Accessions, separated by spaces or commas', '', 'L09137.2 M62653.1'), F.select('db', 'Database', Online.ENTREZ_DBS, 'nuccore'))
        + F.note('Records come from the NCBI Entrez databases. Nucleotide records arrive as GenBank, with their feature tables; everything else arrives as FASTA.'),
      buttons: [{ label: 'Cancel' }, { label: 'Fetch', primary: true, action: api => busy('Fetching from NCBI', async () => {
        const o = api.vals();
        const text = await runOnline(() => Online.ncbiFetch(o.ids, o.db));
        if (text == null) return false;
        const n = App.importText(text, 'NCBI record');
        if (!n) return false;
      }) }],
    });
  });

  cmd('searchNCBI', 'Search NCBI…', () => {
    let found = [];
    const api = dialog({
      title: 'Search NCBI', wide: true,
      body: F.row(F.text('term', 'Search', '', 'green fluorescent protein AND Aequorea[Organism]'), F.select('db', 'Database', Online.ENTREZ_DBS, 'nuccore'), F.num('limit', 'Results', 25, { min: 5, max: 100 }))
        + `<div class="grid-tools"><button class="btn" type="button" data-go>Search</button><span class="note" data-msg>Entrez query syntax works here: field tags such as <b>[Organism]</b> or <b>[Title]</b>, and AND / OR / NOT.</span></div>`
        + `<div class="result-box"><table class="grid"><thead><tr><th></th><th>Accession</th><th>Title</th><th>Organism</th><th>Length</th></tr></thead><tbody data-res></tbody></table></div>`,
      buttons: [{ label: 'Close' }, { label: 'Import ticked', primary: true, action: () => grab() }],
    });
    const go = () => busy('Searching NCBI', async () => {
      const o = api.vals();
      const res = await runOnline(() => Online.ncbiSearch(o.term, o.db, o.limit));
      if (!res) return;
      found = res.records;
      $('[data-msg]', api.form).textContent = `${fmt(res.total)} record${res.total === 1 ? '' : 's'} match; showing ${found.length}.`;
      $('[data-res]', api.form).innerHTML = found.length
        ? found.map((r, i) => `<tr><td><input type="checkbox" name="pick" value="${i}" ${i < 5 ? 'checked' : ''} aria-label="${esc(r.accession)}"></td><td>${esc(r.accession)}</td><td title="${esc(r.title)}">${esc(r.title.length > 72 ? r.title.slice(0, 71) + '…' : r.title)}</td><td>${esc(r.organism)}</td><td class="num">${r.length ? fmt(r.length) : '—'}</td></tr>`).join('')
        : '<tr><td colspan="5">Nothing matched.</td></tr>';
    });
    $('[data-go]', api.form).onclick = go;
    function grab() {
      const picks = $$('input[name=pick]:checked', api.form).map(x => found[+x.value]).filter(Boolean);
      if (!picks.length) { toast('Tick at least one record.', true); return false; }
      const db = api.vals().db;
      busy(`Fetching ${picks.length} record${picks.length === 1 ? '' : 's'}`, async () => {
        const text = await runOnline(() => Online.ncbiFetch(picks.map(p => p.accession), db));
        if (text != null) App.importText(text, 'NCBI record');
      });
    }
  });

  cmd('uniprotLookup', 'UniProt…', () => {
    let found = [];
    const api = dialog({
      title: 'UniProt', wide: true,
      body: F.row(F.text('q', 'Search', '', 'green fluorescent protein AND reviewed:true'), F.num('limit', 'Results', 25, { min: 5, max: 100 }))
        + `<div class="grid-tools"><button class="btn" type="button" data-go>Search</button><span class="note" data-msg>Add <b>reviewed:true</b> to see only the manually curated Swiss-Prot entries.</span></div>`
        + `<div class="result-box"><table class="grid"><thead><tr><th></th><th>Accession</th><th>Name</th><th>Gene</th><th>Organism</th><th>Length</th><th>Curated</th></tr></thead><tbody data-res></tbody></table></div>`,
      buttons: [{ label: 'Close' }, { label: 'Import ticked', primary: true, action: () => grab() }],
    });
    const go = () => busy('Searching UniProt', async () => {
      const o = api.vals();
      const res = await runOnline(() => Online.uniprotSearch(o.q, o.limit));
      if (!res) return;
      found = res;
      $('[data-msg]', api.form).textContent = `${found.length} entr${found.length === 1 ? 'y' : 'ies'}.`;
      $('[data-res]', api.form).innerHTML = found.length
        ? found.map((r, i) => `<tr><td><input type="checkbox" name="pick" value="${i}" ${i < 3 ? 'checked' : ''} aria-label="${esc(r.accession)}"></td><td>${esc(r.accession)}</td><td>${esc(r.name)}</td><td>${esc(r.gene)}</td><td><i>${esc(r.organism)}</i></td><td class="num">${r.length ? fmt(r.length) : '—'}</td><td>${r.reviewed ? '<span style="color:var(--good)">Swiss-Prot</span>' : '<span class="note">TrEMBL</span>'}</td></tr>`).join('')
        : '<tr><td colspan="7">Nothing matched.</td></tr>';
    });
    $('[data-go]', api.form).onclick = go;
    function grab() {
      const picks = $$('input[name=pick]:checked', api.form).map(x => found[+x.value]).filter(Boolean);
      if (!picks.length) { toast('Tick at least one entry.', true); return false; }
      busy(`Fetching ${picks.length} entr${picks.length === 1 ? 'y' : 'ies'}`, async () => {
        const docs = [];
        for (const p of picks) {
          const e = await runOnline(() => Online.uniprotEntry(p.accession));
          if (!e || !e.sequence) continue;
          docs.push({
            type: 'sequence', name: `${e.id || e.accession}`, seq: e.sequence, molType: 'Protein', topology: 'linear',
            annotations: e.features, organism: e.organism,
            uniprot: e.accession,
            description: `${e.name}${e.gene ? ` (${e.gene})` : ''} · UniProt ${e.accession}`,
            notes: [e.function, e.pdb.length ? `Structures in the PDB: ${e.pdb.slice(0, 20).map(x => x.id).join(', ')}${e.pdb.length > 20 ? ` and ${e.pdb.length - 20} more` : ''}.` : ''].filter(Boolean).join('\n\n'),
            pdb: e.pdb.slice(0, 40),
          });
        }
        if (!docs.length) return;
        Store.checkpoint('Import from UniProt');
        addDocs(docs);
        toast(`Imported ${docs.length} protein${docs.length === 1 ? '' : 's'} with their annotated features`);
      });
    }
  });

  cmd('pdbLookup', 'Structures for this Protein…', () => {
    const d = curDoc();
    const listed = (d && d.pdb) || [];
    const api = dialog({
      title: `Structures — ${d.name}`, wide: true,
      body: listed.length
        ? `<p>UniProt lists ${fmt(listed.length)} structure${listed.length === 1 ? '' : 's'} for this entry. Pick one to look it up in the Protein Data Bank.</p>`
          + `<div class="result-box"><table class="grid"><thead><tr><th></th><th>PDB</th><th>Method</th><th>Resolution</th><th>Chains</th></tr></thead><tbody>${
            listed.map((x, i) => `<tr><td><input type="radio" name="pdb" value="${esc(x.id)}" ${i ? '' : 'checked'} aria-label="${esc(x.id)}"></td><td>${esc(x.id)}</td><td>${esc(x.method)}</td><td>${esc(x.resolution)}</td><td>${esc(x.chains)}</td></tr>`).join('')}</tbody></table></div>`
          + '<div data-detail></div>'
        : F.text('id', 'PDB identifier', '', '1EMA') + '<div data-detail></div>',
      buttons: [{ label: 'Close' }, { label: 'Look up', primary: true, action: () => { show(); return false; } }],
    });
    function show() {
      const id = listed.length ? $('input[name=pdb]:checked', api.form)?.value : api.vals().id;
      if (!id) { toast('Give a PDB identifier.', true); return; }
      busy(`Looking up ${id}`, async () => {
        const e = await runOnline(() => Online.pdbEntry(id.trim().toUpperCase()));
        if (!e) return;
        $('[data-detail]', api.form).innerHTML = `<div class="section-h">${esc(e.id)}</div><dl class="info-grid">
          <dt>Title</dt><dd>${esc(e.title)}</dd>
          <dt>Method</dt><dd>${esc(e.method)}</dd>
          ${e.resolution != null ? `<dt>Resolution</dt><dd>${e.resolution} Å</dd>` : ''}
          ${e.weight != null ? `<dt>Mass</dt><dd>${Math.round(e.weight)} kDa</dd>` : ''}
          <dt>Deposited</dt><dd>${esc(e.deposited)}</dd>
          ${e.citation ? `<dt>Primary citation</dt><dd>${esc(e.citation)}${e.doi ? ` · <a href="https://doi.org/${esc(e.doi)}" target="_blank" rel="noopener">doi:${esc(e.doi)}</a>` : ''}</dd>` : ''}
          <dt>At the PDB</dt><dd><a href="https://www.rcsb.org/structure/${esc(e.id)}" target="_blank" rel="noopener">rcsb.org/structure/${esc(e.id)}</a></dd>
        </dl>`;
      });
    }
    if (listed.length) show();
  }, { enabled: () => !!curDoc() && (curDoc().molType === 'Protein' || (curDoc().pdb || []).length) });

  cmd('blastSearch', 'BLAST…', () => {
    const recs = seqRecords();
    const sel = App.viewer?.selectionInfo?.();
    const first = recs[0];
    const seq = sel && sel.ungapped >= 20 ? sel.text : first ? first.seq : '';
    const protein = first ? first.molType === 'Protein' : false;
    const api = dialog({
      title: 'BLAST', wide: true,
      body: F.area('seq', 'Query sequence', seq ? Bio.wrap(seq.slice(0, 20000), 70) : '')
        + F.row(F.select('stype', 'Query is', [['dna', 'Nucleotide'], ['protein', 'Protein']], protein ? 'protein' : 'dna'),
                F.select('program', 'Program', [['', 'loading…']], ''),
                F.select('database', 'Database', [['', 'loading…']], ''))
        + F.row(F.select('exp', 'E-value cutoff', ['1e-50', '1e-20', '1e-10', '1e-5', '0.001', '0.01', '1', '10'], '1e-5'), F.num('hits', 'Most hits', 50, { min: 5, max: 500 }),
                F.text('email', 'Your email address', blastEmail()))
        + F.note('The search runs at the EBI Job Dispatcher, which hosts NCBI BLAST. EBI asks every caller for a contact address so they can get in touch about heavy use — it goes to EBI with the job and is kept in this browser, nowhere else. Leave it blank and the search will not run.')
        + `<div data-progress></div>`,
      buttons: [{ label: 'Cancel' }, { label: 'Search', primary: true, action: api2 => start(api2) }],
    });
    let params = null;
    const fill = () => {
      if (!params) return;
      const stype = api.vals().stype;
      const progs = params.programs.filter(p => p.contexts.some(c => (stype === 'dna' ? c === 'nucleotide' || c === 'vectors' : c === 'protein')));
      const dbs = params.databases.filter(p => p.contexts.some(c => (stype === 'dna' ? c === 'nucleotide' || c === 'vectors' || c === 'enanucleotide' : c === 'protein')));
      const prefProg = stype === 'dna' ? 'blastn' : 'blastp';
      const prefDb = stype === 'dna' ? ['em_rel_std', 'em_all', 'em_std'] : ['uniprotkb_swissprot', 'uniprotkb'];
      const set = (name, list, preferred) => {
        const el = $(`[name=${name}]`, api.form);
        el.innerHTML = list.map(x => `<option value="${esc(x.value)}">${esc(x.label.length > 58 ? x.label.slice(0, 57) + '…' : x.label)}</option>`).join('');
        const want = [].concat(preferred).find(v => list.some(x => x.value === v));
        if (want) el.value = want;
      };
      set('program', progs, prefProg);
      set('database', dbs, prefDb);
    };
    busy('Asking EBI which databases it offers', async () => {
      params = await runOnline(() => Online.blastParameters());
      if (!params) { $('[name=program]', api.form).innerHTML = '<option>unavailable</option>'; $('[name=database]', api.form).innerHTML = '<option>unavailable</option>'; return; }
      fill();
    });
    $('[name=stype]', api.form).addEventListener('change', fill);

    function start(api2) {
      const o = api2.vals();
      const query = Bio.clean(o.seq.replace(/^>.*$/gm, ''), o.stype === 'protein');
      if (query.length < 20) { toast('The query needs at least twenty residues.', true); return false; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((o.email || '').trim())) { toast('EBI requires a contact address before it will accept a job.', true); return false; }
      if (!o.program || !o.database) { toast('Pick a program and a database.', true); return false; }
      rememberEmail(o.email.trim());
      const prog = $('[data-progress]', api.form);
      const cancel = { aborted: false };
      prog.innerHTML = `<div class="section-h">Running</div><div class="progress"><i style="width:8%"></i></div><p class="note" data-state>Submitting the job…</p>`;
      (async () => {
        try {
          const id = await Online.blastSubmit({
            email: o.email.trim(), sequence: query, program: o.program, database: o.database,
            stype: o.stype, exp: o.exp, hits: o.hits, title: (recs[0] && recs[0].name) || 'Helix Workbench',
          });
          $('[data-state]', prog).textContent = `Job ${id} accepted; waiting for EBI.`;
          await Online.blastWait(id, {
            signal: cancel,
            onTick: (secs, state) => {
              const bar = $('.progress i', prog);
              if (bar) bar.style.width = Math.min(92, 8 + secs * 1.6) + '%';
              $('[data-state]', prog).textContent = `${state === 'RUNNING' ? 'Running' : state} at EBI — ${secs} s elapsed. You can leave this open.`;
            },
          });
          $('.progress i', prog).style.width = '100%';
          $('[data-state]', prog).textContent = 'Collecting the report…';
          const [jsonText, plain] = await Promise.all([
            Online.blastResult(id, 'json').catch(() => ''),
            Online.blastResult(id, 'out').catch(() => ''),
          ]);
          const hits = Online.parseBlastJSON(jsonText);
          Store.checkpoint('BLAST');
          addDocs([{
            type: 'blast', name: `BLAST: ${(recs[0] && recs[0].name) || 'query'}`,
            description: `${hits ? hits.length : 0} hits · ${o.program} against ${o.database} · E ≤ ${o.exp} · job ${id}`,
            hits: hits || [], report: plain.slice(0, 400000), jobId: id,
            program: o.program, database: o.database, query, molType: o.stype === 'protein' ? 'Protein' : 'DNA',
          }]);
          api.close();
          toast(hits ? `${hits.length} hit${hits.length === 1 ? '' : 's'} from ${o.database}` : 'BLAST finished; the structured result could not be read, so the plain report is in the document.', !hits);
        } catch (e) {
          if (!offlineNote(e)) { $('[data-state]', prog).innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`; }
        }
      })();
      return false;
    }
  }, { enabled: () => seqRecords().length > 0 || !!App.viewer });

  // Documents brought in from UniProt remember their accession; anything else is asked for.
  const uniprotOf = d => (d && (d.uniprot || (String(d.description || '').match(/UniProt\s+([A-Z0-9]{6,10})/) || [])[1])) || '';
  function askAccession(title, current, run) {
    if (current) return run(current);
    dialog({
      title, body: F.text('acc', 'UniProt accession', '', 'P42212'),
      buttons: [{ label: 'Cancel' }, { label: 'Look up', primary: true, action: api => { const v = (api.vals().acc || '').trim().toUpperCase(); if (!v) return false; run(v); } }],
    });
  }

  cmd('interproDomains', 'Protein Domains (InterPro)…', () => {
    const d = curDoc();
    askAccession('Protein Domains', uniprotOf(d), acc => busy(`Asking InterPro about ${acc}`, async () => {
      const list = await runOnline(() => Online.interproFor(acc));
      if (!list) return;
      if (!list.length) return toast(`InterPro has no entries for ${acc}.`, true);
      const core = list.filter(x => x.database === 'interpro');
      const api = dialog({
        title: `InterPro — ${acc}`, wide: true,
        body: `<p>${fmt(list.length)} signatures, ${fmt(core.length)} of them InterPro entries that consolidate the rest. Ticking rows and applying adds them to <b>${esc(d ? d.name : acc)}</b> as annotations.</p>`
          + `<div class="result-box"><table class="grid"><thead><tr><th></th><th>Source</th><th>Accession</th><th>Type</th><th>Name</th><th>Positions</th></tr></thead><tbody>${
            list.map((x, i) => `<tr><td><input type="checkbox" name="pick" value="${i}" ${x.database === 'interpro' && x.spans.length ? 'checked' : ''} ${x.spans.length ? '' : 'disabled'} aria-label="${esc(x.accession)}"></td><td>${esc(x.database)}</td><td>${esc(x.accession)}</td><td>${esc(x.type)}</td><td>${esc(x.name.length > 46 ? x.name.slice(0, 45) + '…' : x.name)}</td><td>${x.spans.length ? x.spans.slice(0, 3).map(([a, b]) => `${fmt(a)}–${fmt(b)}`).join(', ') : '<span class="note">no position given</span>'}</td></tr>`).join('')}</tbody></table></div>`,
        buttons: [{ label: 'Close' }, ...(d && d.molType === 'Protein' ? [{ label: 'Annotate the protein', primary: true, action: () => {
          const picks = $$('input[name=pick]:checked', api.form).map(x => list[+x.value]).filter(x => x && x.spans.length);
          if (!picks.length) { toast('Tick at least one entry with a position.', true); return false; }
          Store.checkpoint('InterPro domains');
          d.annotations = (d.annotations || []).filter(a => a.type !== 'Domain' || !a.interpro);
          picks.forEach(x => x.spans.forEach(([a, b]) => d.annotations.push({
            name: x.name, type: /family/i.test(x.type) ? 'misc_feature' : 'Domain',
            start: a - 1, end: b, strand: 0, interpro: true, color: '#4fb0bf',
            qualifiers: { db_xref: `${x.database}:${x.accession}`, note: x.type },
          })));
          Store.touch(d); Store.commit(); V()?.invalidate(); App.renderViewer(true);
          toast(`Added ${picks.reduce((n, x) => n + x.spans.length, 0)} domain annotations`);
        } }] : [])],
      });
    }));
  }, { enabled: () => !!curDoc() });

  cmd('alphafoldModel', 'Predicted Structure (AlphaFold)…', () => {
    const d = curDoc();
    askAccession('Predicted Structure', uniprotOf(d), acc => busy(`Asking AlphaFold about ${acc}`, async () => {
      const m = await runOnline(() => Online.alphafoldFor(acc));
      if (!m) return;
      const band = (label, v, colour) => `<tr><td>${label}</td><td class="num">${v == null ? '—' : (v * 100).toFixed(1) + '%'}</td><td><span class="bar" style="width:${Math.max(2, (v || 0) * 200)}px;background:${colour}"></span></td></tr>`;
      dialog({
        title: `AlphaFold — ${m.entryId}`, wide: true,
        body: `<dl class="info-grid">
            <dt>Protein</dt><dd>${esc(m.description)}${m.gene ? ` (${esc(m.gene)})` : ''}</dd>
            <dt>Organism</dt><dd><i>${esc(m.organism)}</i></dd>
            <dt>Length</dt><dd>${fmt(m.length)} residues</dd>
            <dt>Model</dt><dd>${esc(m.tool)}, version ${m.version}, built ${esc(m.created)}</dd>
            <dt>Mean pLDDT</dt><dd><b style="color:${m.meanPlddt > 90 ? 'var(--good)' : m.meanPlddt > 70 ? 'var(--warn)' : 'var(--bad)'}">${m.meanPlddt == null ? '—' : m.meanPlddt.toFixed(1)}</b> — the model's own confidence in itself, not a measurement</dd>
          </dl>
          <div class="section-h">Confidence by band</div>
          <div style="overflow-x:auto"><table class="grid"><tbody>
            ${band('Very high (pLDDT > 90)', m.bands.veryHigh, 'var(--good)')}
            ${band('Confident (70–90)', m.bands.confident, 'var(--cov)')}
            ${band('Low (50–70)', m.bands.low, 'var(--warn)')}
            ${band('Very low (< 50)', m.bands.veryLow, 'var(--bad)')}
          </tbody></table></div>
          <p class="note">AlphaFold refuses direct requests for its model files from another page, so the structure itself cannot be drawn here. These links open at AlphaFold.</p>
          <p><a href="${esc(m.pageUrl)}" target="_blank" rel="noopener">Open the entry</a>${m.modelUrl ? ` · <a href="${esc(m.modelUrl)}" target="_blank" rel="noopener">model (PDB)</a>` : ''}${m.paeUrl ? ` · <a href="${esc(m.paeUrl)}" target="_blank" rel="noopener">predicted aligned error</a>` : ''}</p>`,
        buttons: [{ label: 'Close' }, ...(m.sequence ? [{ label: 'Import the modelled sequence', primary: true, action: () => {
          Store.checkpoint('Import AlphaFold sequence');
          addDocs([rec2doc({ name: `${m.uniprot} (modelled)`, seq: m.sequence, molType: 'Protein', description: `${m.description} · AlphaFold ${m.entryId}`, organism: m.organism })]);
        } }] : [])],
      });
    }));
  }, { enabled: () => !!curDoc() });

  cmd('literatureSearch', 'Literature (Europe PMC)…', () => {
    const d = curDoc();
    const guess = d ? (d.organism ? `${d.name} AND "${d.organism}"` : d.name) : '';
    let papers = [];
    const api = dialog({
      title: 'Literature', wide: true,
      body: F.row(F.text('q', 'Search', guess), F.num('limit', 'Results', 25, { min: 5, max: 100 }))
        + `<div class="grid-tools"><button class="btn" type="button" data-go>Search</button><span class="note" data-msg>Europe PMC covers PubMed, PubMed Central, preprints and patents. Try <b>AUTH:"Shimomura O"</b> or <b>OPEN_ACCESS:y</b>.</span></div>`
        + `<div class="result-box"><table class="grid"><thead><tr><th>Title</th><th>Authors</th><th>Journal</th><th>Year</th><th>Cited</th><th></th></tr></thead><tbody data-res></tbody></table></div><div data-abs></div>`,
      buttons: [{ label: 'Close', primary: true }],
    });
    const go = () => busy('Searching Europe PMC', async () => {
      const o = api.vals();
      const r = await runOnline(() => Online.literature(o.q, o.limit));
      if (!r) return;
      papers = r.papers;
      $('[data-msg]', api.form).textContent = `${fmt(r.total)} match${r.total === 1 ? '' : 'es'}; showing ${papers.length}.`;
      $('[data-res]', api.form).innerHTML = papers.length
        ? papers.map((x, i) => `<tr data-i="${i}"><td title="${esc(x.title)}">${esc(x.title.length > 64 ? x.title.slice(0, 63) + '…' : x.title)}</td><td>${esc((x.authors || '').split(',').slice(0, 2).join(',') + ((x.authors || '').split(',').length > 2 ? ' et al.' : ''))}</td><td>${esc(x.journal.slice(0, 24))}</td><td class="num">${esc(x.year)}</td><td class="num">${fmt(x.cited)}</td><td>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">open</a>` : ''}${x.open ? ' <span style="color:var(--good)">OA</span>' : ''}</td></tr>`).join('')
        : '<tr><td colspan="6">Nothing matched.</td></tr>';
      $('[data-res]', api.form).onclick = e => {
        const tr = e.target.closest('tr[data-i]'); if (!tr || e.target.tagName === 'A') return;
        const x = papers[+tr.dataset.i];
        $('[data-abs]', api.form).innerHTML = `<div class="section-h">${esc(x.title)}</div><p class="note">${esc(x.authors)} · ${esc(x.journal)} ${esc(x.year)}${x.doi ? ` · doi:${esc(x.doi)}` : ''}</p><p>${esc(x.abstract.slice(0, 1800)) || '<span class="note">No abstract in the record.</span>'}</p>`;
      };
    });
    $('[data-go]', api.form).onclick = go;
    if (guess) go();
  });

  cmd('ensemblLookup', 'Gene Lookup (Ensembl)…', () => {
    let gene = null;
    const api = dialog({
      title: 'Gene Lookup', wide: true,
      body: F.row(F.text('symbol', 'Gene symbol', '', 'BRCA2'), F.select('species', 'Species', Online.ENSEMBL_SPECIES.map(s => [s, s.replace(/_/g, ' ')]), 'homo_sapiens'))
        + `<div class="grid-tools"><button class="btn" type="button" data-go>Look up</button><span class="note" data-msg>Ensembl resolves the symbol to a gene, then its transcripts. Pick one and choose what to bring in.</span></div>`
        + `<div data-detail></div>`,
      buttons: [{ label: 'Close' }, { label: 'Import the picked transcript', primary: true, action: () => grab() }],
    });
    const go = () => busy('Asking Ensembl', async () => {
      const o = api.vals();
      gene = await runOnline(() => Online.ensemblGene(o.symbol, o.species));
      if (!gene) return;
      $('[data-msg]', api.form).textContent = `${gene.id} on chromosome ${gene.chromosome} (${gene.assembly})`;
      $('[data-detail]', api.form).innerHTML = `<dl class="info-grid">
          <dt>Gene</dt><dd>${esc(gene.name)} — ${esc(gene.description)}</dd>
          <dt>Location</dt><dd>${esc(gene.chromosome)}:${fmt(gene.start)}–${fmt(gene.end)} (${gene.strand > 0 ? 'forward' : 'reverse'} strand), ${fmt(gene.end - gene.start + 1)} bp</dd>
          <dt>Biotype</dt><dd>${esc(gene.biotype)}</dd>
        </dl>
        <div class="section-h">Transcripts (${gene.transcripts.length})</div>
        <div class="result-box"><table class="grid"><thead><tr><th></th><th>Transcript</th><th>Biotype</th><th>Span</th><th>Protein</th></tr></thead><tbody>${
          gene.transcripts.map((t, i) => `<tr><td><input type="radio" name="tr" value="${i}" ${t.canonical || (!gene.transcripts.some(x => x.canonical) && i === 0) ? 'checked' : ''} aria-label="${esc(t.id)}"></td><td>${esc(t.name)}${t.canonical ? ' <span style="color:var(--good)">canonical</span>' : ''}</td><td>${esc(t.biotype)}</td><td class="num">${fmt(t.length)}</td><td>${esc(t.protein || '—')}</td></tr>`).join('')}</tbody></table></div>
        <div class="fld" style="margin-top:10px"><span>Bring in</span><select name="what"><option value="cdna">cDNA (spliced transcript)</option><option value="cds">Coding sequence</option><option value="protein">Protein</option><option value="genomic">Genomic span, with introns</option></select></div>`;
    });
    $('[data-go]', api.form).onclick = go;
    function grab() {
      if (!gene) { toast('Look a gene up first.', true); return false; }
      const t = gene.transcripts[+($('input[name=tr]:checked', api.form)?.value ?? 0)];
      const what = $('[name=what]', api.form).value;
      if (!t) { toast('Pick a transcript.', true); return false; }
      busy(`Fetching ${t.id}`, async () => {
        const fasta = await runOnline(() => Online.ensemblSequence(what === 'protein' && t.protein ? t.protein : t.id, what === 'protein' ? 'protein' : what));
        if (!fasta) return;
        const n = App.importText(fasta, `${gene.name} ${what}`);
        if (n) toast(`${gene.name} ${what} imported from Ensembl`);
      });
    }
  });

  cmd('stringPartners', 'Interaction Partners (STRING)…', () => {
    const d = curDoc();
    const SPECIES = [[9606, 'Homo sapiens'], [10090, 'Mus musculus'], [10116, 'Rattus norvegicus'], [7955, 'Danio rerio'],
      [7227, 'Drosophila melanogaster'], [6239, 'Caenorhabditis elegans'], [4932, 'Saccharomyces cerevisiae'], [3702, 'Arabidopsis thaliana'], [511145, 'Escherichia coli K-12']];
    const api = dialog({
      title: 'Interaction Partners', wide: true,
      body: F.row(F.text('id', 'Gene or protein name', d ? String(d.name).split(/[\s_]/)[0] : ''), F.select('species', 'Species', SPECIES, 9606), F.num('limit', 'Partners', 25, { min: 5, max: 100 }))
        + `<div class="grid-tools"><button class="btn" type="button" data-go>Look up</button><span class="note" data-msg>STRING scores are confidence, not strength. Above 0.7 is high confidence; 0.9 and up is very high.</span></div>`
        + `<div class="result-box"><table class="grid"><thead><tr><th>Partner</th><th>Combined</th><th></th><th>Experiments</th><th>Databases</th><th>Co-expression</th><th>Text mining</th></tr></thead><tbody data-res></tbody></table></div>`,
      buttons: [{ label: 'Close', primary: true }],
    });
    $('[data-go]', api.form).onclick = () => busy('Asking STRING', async () => {
      const o = api.vals();
      const list = await runOnline(() => Online.stringPartners(o.id, o.species, o.limit));
      if (!list) return;
      $('[data-msg]', api.form).textContent = `${list.length} partner${list.length === 1 ? '' : 's'}.`;
      const cell = v => `<td class="num">${v ? v.toFixed(3) : '—'}</td>`;
      $('[data-res]', api.form).innerHTML = list.map(r => `<tr><td>${esc(r.partner)}</td><td class="num"><b style="color:${r.score > 0.9 ? 'var(--good)' : r.score > 0.7 ? 'var(--warn)' : 'inherit'}">${r.score.toFixed(3)}</b></td><td><span class="bar" style="width:${Math.max(2, r.score * 110)}px"></span></td>${cell(r.experimental)}${cell(r.database)}${cell(r.coexpression)}${cell(r.textmining)}</tr>`).join('');
    });
  });

  cmd('ebiAlign', 'Align at EBI…', () => {
    const recs = seqRecords();
    const protein = recs.every(r => r.molType === 'Protein');
    const api = dialog({
      title: 'Align at EBI', wide: true,
      body: `<p>Sends ${fmt(recs.length)} sequences to the EBI Job Dispatcher. These are the alignment programs most people reach for, and they handle large or awkward sets better than the centre-star alignment built into this app.</p>`
        + F.row(F.select('tool', 'Program', Online.ALIGN_TOOLS, 'clustalo'), F.select('stype', 'Sequences are', [['dna', 'Nucleotide'], ['protein', 'Protein']], protein ? 'protein' : 'dna'), F.text('email', 'Your email address', blastEmail()))
        + F.text('name', 'Name', `${recs.length} sequences, aligned at EBI`)
        + F.note('EBI asks every caller for a contact address so they can get in touch about heavy use. It goes to EBI with the job and is kept in this browser.')
        + '<div data-progress></div>',
      buttons: [{ label: 'Cancel' }, { label: 'Align', primary: true, action: a => start(a) }],
    });
    function start(a) {
      const o = a.vals();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((o.email || '').trim())) { toast('EBI requires a contact address.', true); return false; }
      rememberEmail(o.email.trim());
      const fasta = recs.map(r => Bio.toFasta(r.name, r.seq)).join('');
      const prog = $('[data-progress]', api.form);
      prog.innerHTML = `<div class="section-h">Running</div><div class="progress"><i style="width:8%"></i></div><p class="note" data-state>Submitting…</p>`;
      (async () => {
        try {
          const id = await Online.alignSubmit(o.tool, { email: o.email.trim(), sequence: fasta, stype: o.stype, title: o.name });
          $('[data-state]', prog).textContent = `Job ${id} accepted.`;
          await Online.jobWait(o.tool, id, { onTick: (s, st) => {
            const bar = $('.progress i', prog); if (bar) bar.style.width = Math.min(92, 8 + s * 1.6) + '%';
            $('[data-state]', prog).textContent = `${st === 'RUNNING' ? 'Running' : st} at EBI — ${s} s elapsed.`;
          } });
          const text = await Online.jobResult(o.tool, id, o.tool === 'clustalo' ? 'fa' : 'aln-fasta').catch(() => Online.jobResult(o.tool, id, 'aln-clustal_num'));
          const recsOut = Bio.parseFasta(text);
          if (recsOut.length < 2) throw new Error('EBI returned a result this app could not read as an alignment. The raw text is on the clipboard.');
          const ncols = Math.max(...recsOut.map(r => r.seq.length));
          Store.checkpoint('Align at EBI');
          addDocs([{ type: 'alignment', subtype: 'msa', name: o.name, molType: o.stype === 'protein' ? 'Protein' : 'DNA', ncols,
            rows: recsOut.map(r => ({ name: r.name, start: 0, seq: r.seq.padEnd(ncols, '-'), strand: 1 })),
            description: `${recsOut.length} sequences aligned with ${(Online.ALIGN_TOOLS.find(t => t[0] === o.tool) || [])[1] || o.tool} at EBI · job ${id}` }]);
          api.close();
          toast(`${recsOut.length} sequences, ${fmt(ncols)} columns`);
        } catch (e) {
          if (!offlineNote(e)) $('[data-state]', prog).innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`;
        }
      })();
      return false;
    }
  }, { enabled: () => seqRecords().length >= 2 });

  cmd('onlineStatus', 'Service Status…', () => {
    const rows = [
      ['NCBI Entrez', 'fetching records and searching', () => Online.ncbiSearch('pUC19', 'nuccore', 1)],
      ['UniProt', 'protein entries and their features', () => Online.uniprotSearch('gfp', 1)],
      ['RCSB PDB', 'structure metadata', () => Online.pdbEntry('1EMA')],
      ['EBI Job Dispatcher', 'runs NCBI BLAST and the alignment programs', () => Online.blastParameters()],
      ['InterPro', 'protein domains and families', () => Online.interproFor('P42212')],
      ['AlphaFold', 'predicted structure summaries', () => Online.alphafoldFor('P42212')],
      ['Europe PMC', 'literature', () => Online.literature('lysozyme', 1)],
      ['Ensembl', 'genes and transcripts', () => Online.ensemblGene('BRCA2', 'homo_sapiens')],
      ['STRING', 'interaction partners', () => Online.stringPartners('TP53', 9606, 1)],
    ];
    const api = dialog({
      title: 'Service Status', wide: true,
      body: `<p>These are the public services this app talks to. Each one has to send the browser permission to be called from another page, which is why NCBI's own BLAST endpoint is not among them — it sends none, so the search goes through EBI, which runs the same NCBI BLAST.</p>`
        + `<div class="result-box"><table class="grid"><thead><tr><th>Service</th><th>Used for</th><th>Reachable</th></tr></thead><tbody>${
          rows.map((r, i) => `<tr><td>${esc(r[0])}</td><td class="note">${esc(r[1])}</td><td data-s="${i}">checking…</td></tr>`).join('')}</tbody></table></div>`,
      buttons: [{ label: 'Close', primary: true }],
    });
    rows.forEach(async (r, i) => {
      const cell = $(`[data-s="${i}"]`, api.form);
      try { await r[2](); cell.innerHTML = '<span style="color:var(--good)">yes</span>'; }
      catch (e) { cell.innerHTML = `<span style="color:var(--bad)">no</span> <span class="note">${esc(e.offline ? 'blocked by this page' : e.message.slice(0, 90))}</span>`; }
    });
  });

  // ============ Help ============
  cmd('shortcuts', 'Keyboard Shortcuts', () => dialog({ title: 'Keyboard Shortcuts', wide: true, body: `<div class="shortcut-grid">${[
    ['Ctrl O', 'Import files'], ['Ctrl V', 'Paste sequences / FASTA / GenBank from the clipboard'], ['Ctrl Alt N', 'New sequence'], ['Ctrl Shift N', 'New folder'], ['Ctrl S', 'Save'], ['Ctrl Z / Ctrl Y', 'Undo / redo'],
    ['Delete', 'Move selected documents to Deleted Items'], ['F2', 'Rename document or folder'], ['Ctrl F, F3, Shift F3', 'Find in document, next, previous'], ['Ctrl G', 'Go to base'], ['Ctrl D', 'Next annotation'],
    ['Ctrl + / Ctrl − / Ctrl 0', 'Zoom in / out / fit'], ['Ctrl + mouse wheel', 'Zoom around the pointer'], ['Shift + mouse wheel', 'Scroll sideways'], ['Alt ← / Alt →', 'Back / forward'], ['Ctrl Shift L', 'Toggle dark mode'],
    ['Ctrl R / Ctrl U', 'Mark read / unread'], ['Ctrl A', 'Select all (documents or columns)'], ['Ctrl C', 'Copy selection or documents (FASTA)'], ['Drag rows → folder', 'Move documents'], ['Shift-drag in viewer', 'Extend the selection']].map(([k, v]) => `<span><span class="kbd">${k}</span></span><span>${v}</span>`).join('')}</div>` }));
  cmd('guide', 'Quick Tour', () => dialog({ title: 'Quick Tour', wide: true, body: `
    <p><b>Sources</b> (left) holds your folders. Drag documents onto a folder to move them; right-click for more.</p>
    <p><b>Documents</b> (top) lists the selected folder. Click to view, Ctrl/Shift-click to select several. Columns are sortable and resizable.</p>
    <p><b>Viewer</b> (bottom) has tabs per document type: Map and Sequence View for plasmids, Contig View with coverage for assemblies, Tree View, Virtual Gel and more. Drag across bases to select; the status bar reports columns and ungapped positions.</p>
    <p><b>Typical workflow</b>: import your Sanger reads and a reference → select them → Align/Assemble → Map to Reference → inspect disagreements (coloured ticks) → Generate Consensus → Find ORFs → Translate.</p>
    <p>Your workspace is stored in this browser. Use <b>File → Back Up Data</b> regularly to keep a copy.</p>` }));
  cmd('about', 'About Helix Workbench', () => dialog({ title: 'About Helix Workbench', body: `<p>A desktop-style molecular biology workbench that runs entirely in your browser: sequence viewing and editing, annotations, plasmid maps, read mapping, de novo and multiple alignment, NJ/UPGMA trees, primer design, restriction digests with virtual gels and local similarity search.</p><p>No data leaves this browser. ${Store.persistent ? 'Workspace saved in browser storage.' : 'Browser storage is unavailable here, so changes last only for this session — use Back Up Data.'}</p><p class="note">Version 1.0 · ${fmt(Store.db.docs.length)} documents in workspace</p>` }));

  // ============ Workflows ============
  App.WORKFLOWS.push(
    { name: 'Map reads to the longest selected sequence', run: () => run('mapToRef') },
    { name: 'Align selected sequences and build a NJ tree', run: () => run('tree') },
    { name: 'Find ORFs ≥ 100 codons, then extract them', run: () => { const ds = dnaDocs(); if (!ds.length) return toast('Select nucleotide sequences', true); Store.checkpoint('Workflow: ORFs'); const out = []; ds.forEach(d => Bio.findORFs(d.seq, d.topology === 'circular', 100).forEach((x, k) => { let s = d.seq.slice(x.start, x.end); if (x.strand < 0) s = Bio.revcomp(s); out.push(rec2doc({ name: `${d.name} ORF ${k + 1}`, seq: s, description: `${x.start + 1}–${x.end} ${x.strand < 0 ? 'reverse' : 'forward'}` })); })); if (!out.length) return toast('No ORFs of 100+ codons found'); addDocs(out); toast(`Extracted ${out.length} ORFs`); } },
    { name: 'Translate every CDS annotation', run: () => { const ds = dnaDocs(); Store.checkpoint('Workflow: translate CDS'); const out = []; ds.forEach(d => (d.annotations || []).filter(a => a.type === 'CDS').forEach(a => { let s = d.seq.slice(a.start, a.end); if (a.strand < 0) s = Bio.revcomp(s); out.push(rec2doc({ name: a.name.replace(/ CDS$/, ''), seq: Bio.translate(s).replace(/\*$/, ''), molType: 'Protein', description: `from ${d.name}` })); })); if (!out.length) return toast('No CDS annotations in the selection', true); addDocs(out); toast(`Translated ${out.length} CDS`); } },
    { name: 'Digest with EcoRI + HindIII → virtual gel', run: () => { const ds = dnaDocs(); if (!ds.length) return toast('Select nucleotide sequences', true); Store.checkpoint('Workflow: digest'); const en = ['EcoRI', 'HindIII']; addDocs([{ type: 'gel', name: 'EcoRI + HindIII digest', enzymes: en, description: `Virtual digest of ${ds.length} sequences`, lanes: ds.map(d => ({ name: d.name, sizes: Bio.digest(d.seq, d.topology === 'circular', en).fragments.map(f => f.length) })) }]); } },
  );

  App.init();
})();
