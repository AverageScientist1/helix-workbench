/* Helix Workbench — application shell */
'use strict';
const App = (() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = Views.esc, fmt = Views.fmt;
  const embedded = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } } };

  const DEFAULT_VIEW = { colors: 'standard', graphs: true, annotations: true, consensus: true, highlight: 'consensus', complement: false, translation: false, frames: '0', wrap: false, numbers: false, editing: false };
  const DEFAULT_ALIGN = { match: 5, mismatch: -4, gapOpen: -12, gapExtend: -2, minIdentity: 80, k: 12 };
  const S = {
    folderId: 'local', sel: [], anchor: null, sort: ls.get('helix-sort', { key: 'name', dir: 1 }), filter: '',
    tabs: ls.get('helix-tabs', {}), view: { ...DEFAULT_VIEW, ...ls.get('helix-view', {}) }, align: { ...DEFAULT_ALIGN, ...ls.get('helix-align', {}) },
    widths: ls.get('helix-widths', {}), layout: ls.get('helix-layout', {}), cols: ls.get('helix-cols', null), theme: ls.get('helix-theme', 'system'),
    history: [], hpos: -1, findQuery: '', clipboardDocs: null,
  };
  const cmds = {};
  let viewer = null, mapView = null, auxView = null, currentTab = null, viewKey = '';
  const savePrefs = () => { ls.set('helix-view', { ...S.view, editing: false }); ls.set('helix-align', S.align); ls.set('helix-tabs', S.tabs); ls.set('helix-sort', S.sort); ls.set('helix-widths', S.widths); ls.set('helix-layout', S.layout); ls.set('helix-cols', S.cols); };

  // ================= feedback =================
  function dismiss(el, cls, fallback = 240) {
    if (!el || el._going) return; el._going = true;
    el.classList.add(cls);
    let done = false;
    const go = () => { if (done) return; done = true; el.remove(); };
    el.addEventListener('animationend', go, { once: true });
    setTimeout(go, fallback);
  }
  function toast(msg, err) {
    const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg;
    $('#toasts').append(t);
    setTimeout(() => dismiss(t, 'out'), err ? 6000 : 3200);
  }
  function status(msg) { $('#statusText').textContent = msg; }
  async function busy(label, fn) {
    const b = document.createElement('div'); b.className = 'busy';
    b.innerHTML = `<div><span class="spinner" aria-hidden="true"></span><span>${esc(label)}…</span></div>`;
    document.body.append(b);
    await new Promise(r => setTimeout(r, 30));
    try { return await fn(); } catch (e) { console.error(e); toast(e.message || String(e), true); return null; } finally { b.remove(); }
  }

  // ================= dialogs =================
  const F = {
    text: (n, l, v = '', ph = '') => `<label class="fld"><span>${l}</span><input type="text" name="${n}" value="${esc(v)}" placeholder="${esc(ph)}"></label>`,
    num: (n, l, v, a = {}) => `<label class="fld"><span>${l}</span><input type="number" name="${n}" value="${v}" ${a.min != null ? `min="${a.min}"` : ''} ${a.max != null ? `max="${a.max}"` : ''} step="${a.step ?? 1}"></label>`,
    select: (n, l, opts, v) => `<label class="fld"><span>${l}</span><select name="${n}">${opts.map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select></label>`,
    check: (n, l, c) => `<label class="fld check"><input type="checkbox" name="${n}" ${c ? 'checked' : ''}><span>${l}</span></label>`,
    area: (n, l, v = '', ph = '') => `<label class="fld"><span>${l}</span><textarea name="${n}" placeholder="${esc(ph)}" spellcheck="false">${esc(v)}</textarea></label>`,
    row: (...f) => `<div class="fld-row">${f.join('')}</div>`,
    note: t => `<p class="note">${t}</p>`,
  };
  function vals(root) {
    const o = {};
    $$('[name]', root).forEach(el => { if (el.type === 'checkbox') { if (el.closest('.enz-grid')) { (o[el.name] = o[el.name] || []); if (el.checked) o[el.name].push(el.value); } else o[el.name] = el.checked; } else if (el.type === 'number') o[el.name] = el.value === '' ? null : Number(el.value); else o[el.name] = el.value; });
    return o;
  }
  function dialog({ title, body, wide, buttons = [{ label: 'Close', primary: true }], onOpen }) {
    const bd = document.createElement('div'); bd.className = 'backdrop';
    bd.innerHTML = `<div class="dlg${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><h2>${esc(title)}</h2><button class="x" type="button" aria-label="Close">×</button></header><form class="body" onsubmit="return false"></form><footer></footer></div>`;
    const form = $('.body', bd); if (typeof body === 'string') form.innerHTML = body; else if (body) form.append(body);
    const close = () => { dismiss(bd, 'closing', 220); document.removeEventListener('keydown', key, true); };
    const api = { el: bd, form, close, vals: () => vals(form) };
    buttons.forEach(b => {
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''); btn.textContent = b.label;
      btn.onclick = async () => { if (!b.action) return close(); const r = await b.action(api); if (r !== false) close(); };
      $('footer', bd).append(btn); if (b.primary) api.primary = btn;
    });
    if (!buttons.length) $('footer', bd).remove();
    $('.x', bd).onclick = close;
    bd.addEventListener('mousedown', e => { if (e.target === bd) close(); });
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON' && api.primary) { e.preventDefault(); e.stopPropagation(); api.primary.click(); } };
    document.addEventListener('keydown', key, true);
    $('#modalRoot').append(bd);
    setTimeout(() => { const f = $('input:not([type=checkbox]),textarea,select', form); (f || api.primary)?.focus(); if (f?.select) f.select(); }, 20);
    onOpen?.(api);
    return api;
  }
  function confirmDlg(title, msg, okLabel = 'OK', danger) { return new Promise(res => dialog({ title, body: `<p>${msg}</p>`, buttons: [{ label: 'Cancel', action: () => res(false) }, { label: okLabel, primary: !danger, danger, action: () => res(true) }] })); }
  function showText(title, text, filename) {
    const canDownload = !embedded;
    dialog({
      title, wide: true,
      body: `<pre class="textview" style="max-height:52vh">${esc(text)}</pre>${canDownload ? '' : F.note('Copy the text into a file, or run Helix Workbench locally (open index.html) to save files directly.')}`,
      buttons: [{ label: 'Copy', action: () => { copyText(text); return false; } }, ...(canDownload ? [{ label: 'Download', action: () => { download(filename, text); return false; } }] : []), { label: 'Close', primary: true }],
    });
  }
  function copyText(t) {
    const fallback = () => { const ta = document.createElement('textarea'); ta.value = t; document.body.append(ta); ta.select(); try { document.execCommand('copy'); toast('Copied to clipboard'); } catch (e) { toast('Select the text and copy it manually', true); } ta.remove(); };
    try { navigator.clipboard.writeText(t).then(() => toast(`Copied ${t.length.toLocaleString()} characters`), fallback); } catch (e) { fallback(); }
  }
  function download(name, text, type = 'text/plain') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }

  // ================= menus =================
  let openMenu = null;
  function closeMenus() { $('#menuLayer').innerHTML = ''; $$('.menu-btn.open').forEach(b => b.classList.remove('open')); openMenu = null; }
  function itemEnabled(it) { if (it.cmd) { const c = cmds[it.cmd]; return c && (!c.enabled || c.enabled()); } return it.enabled ? it.enabled() : true; }
  function renderMenu(items, x, y, level = 0) {
    const m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu');
    for (const it of items) {
      if (it === '-') { m.insertAdjacentHTML('beforeend', '<div class="msep"></div>'); continue; }
      const c = it.cmd ? cmds[it.cmd] : null; const label = it.label || c?.label || it.cmd; const en = itemEnabled(it);
      const check = it.checked ? (it.checked() ? '✓' : '') : (c?.checked ? (c.checked() ? '✓' : '') : '');
      const row = document.createElement('div'); row.className = 'mi' + (en ? '' : ' dis'); row.setAttribute('role', 'menuitem');
      row.innerHTML = `<span class="ic">${check}</span><span>${esc(typeof label === 'function' ? label() : label)}</span><span class="sc">${esc(c?.key || it.key || '')}</span><span class="ar">${it.sub ? '▶' : ''}</span>`;
      if (it.sub) row.addEventListener('mouseenter', () => { $$('.menu', $('#menuLayer')).slice(level + 1).forEach(x => x.remove()); $$('.mi.hot', m).forEach(x => x.classList.remove('hot')); row.classList.add('hot'); const r = row.getBoundingClientRect(); renderMenu(typeof it.sub === 'function' ? it.sub() : it.sub, r.right - 2, r.top - 4, level + 1); });
      else {
        row.addEventListener('mouseenter', () => { $$('.menu', $('#menuLayer')).slice(level + 1).forEach(x => x.remove()); $$('.mi.hot', m).forEach(x => x.classList.remove('hot')); });
        row.addEventListener('click', () => { if (!en) return; closeMenus(); if (it.cmd) run(it.cmd); else it.run?.(); });
      }
      m.append(row);
    }
    $('#menuLayer').append(m);
    const r = m.getBoundingClientRect();
    const mx = Math.max(4, Math.min(x, innerWidth - r.width - 4)), my = Math.max(4, Math.min(y, innerHeight - r.height - 4));
    m.style.left = mx + 'px'; m.style.top = my + 'px';
    m.style.setProperty('--mo', `${mx < x ? 'right' : 'left'} ${my < y ? 'bottom' : 'top'}`);
    return m;
  }
  function contextMenu(ev, items) { ev.preventDefault(); closeMenus(); renderMenu(items, ev.clientX, ev.clientY); openMenu = 'ctx'; }
  document.addEventListener('mousedown', e => { if (openMenu && !e.target.closest('.menu') && !e.target.closest('.menu-btn') && !e.target.closest('[data-menu-anchor]')) closeMenus(); });
  function dropdown(anchor, items) { closeMenus(); const r = anchor.getBoundingClientRect(); renderMenu(items, r.left, r.bottom + 2); openMenu = 'drop'; }

  const MENUS = () => ({
    File: [{ label: 'New', sub: [{ cmd: 'newFolder' }, { cmd: 'newSequence' }, { cmd: 'groupList', label: 'Sequence List from Selection' }] }, { cmd: 'renameFolder' }, { cmd: 'folderColor' }, { cmd: 'moveFolder' }, '-',
      { cmd: 'deleteDocs' }, { cmd: 'eraseDocs' }, { cmd: 'restoreDocs' }, { cmd: 'emptyTrash' }, '-', { cmd: 'save' }, { cmd: 'saveAs' }, '-', { cmd: 'backup' }, { cmd: 'restoreBackup' }, '-',
      { label: 'Import', sub: [{ cmd: 'importFile' }, { cmd: 'importPaste' }, { cmd: 'importFeatures' }, '-', { cmd: 'resetDemo' }] }, { label: 'Export', sub: [{ cmd: 'exportFasta' }, { cmd: 'exportGenBank' }, { cmd: 'exportAlignment' }, { cmd: 'exportNewick' }, { cmd: 'exportFeatures' }, { cmd: 'exportCsv' }, '-', { cmd: 'report' }] }, '-', { cmd: 'saveImage' }],
    Edit: [{ cmd: 'undo' }, { cmd: 'redo' }, '-', { cmd: 'cut' }, { cmd: 'copy' }, { cmd: 'paste' }, { cmd: 'pasteRC' }, { cmd: 'deleteSel' }, { cmd: 'selectAll' }, '-', { cmd: 'markRead' }, { cmd: 'markUnread' }, { cmd: 'docColor' }, '-',
      { cmd: 'find' }, { cmd: 'findPrev' }, { cmd: 'findNext' }, '-', { cmd: 'findDuplicates' }, { cmd: 'batchRename' }, { cmd: 'nextAnnotation' }, { cmd: 'gotoBase' }],
    View: [{ label: 'Theme', sub: [{ label: 'System', run: () => setTheme('system'), checked: () => S.theme === 'system' }, { label: 'Light', run: () => setTheme('light'), checked: () => S.theme === 'light' }, { label: 'Dark', run: () => setTheme('dark'), checked: () => S.theme === 'dark' }] }, { cmd: 'toggleDark' }, '-',
      { cmd: 'toggleSources' }, { cmd: 'toggleOptions' }, '-', { cmd: 'zoomIn' }, { cmd: 'zoomOut' }, { cmd: 'zoomFit' }, { cmd: 'zoomBases' }, '-', { cmd: 'toggleWrap' }, { cmd: 'toggleEdit' }, '-', { cmd: 'back' }, { cmd: 'forward' }],
    Online: [{ cmd: 'blastSearch' }, { cmd: 'ebiAlign' }, '-',
      { cmd: 'fetchAccession' }, { cmd: 'searchNCBI' }, { cmd: 'uniprotLookup' }, { cmd: 'ensemblLookup' }, '-',
      { cmd: 'interproDomains' }, { cmd: 'alphafoldModel' }, { cmd: 'pdbLookup' }, { cmd: 'stringPartners' }, '-',
      { cmd: 'literatureSearch' }, '-', { cmd: 'onlineStatus' }],
    Tools: [{ label: 'Align/Assemble', sub: [{ cmd: 'mapToRef' }, { cmd: 'deNovo' }, '-', { cmd: 'msa' }, { cmd: 'codonAlign' }, { cmd: 'pairwise' }] }, { cmd: 'tree' }, { cmd: 'bootstrap' }, '-', { label: 'Primers', sub: [{ cmd: 'designPrimers' }, { cmd: 'primerTm' }] },
      { label: 'Cloning', sub: [{ cmd: 'digest' }, { cmd: 'findSites' }, '-', { cmd: 'simulatePCR' }, { cmd: 'assembleFrags' }, { cmd: 'restrictionClone' }, '-', { cmd: 'enzymeChooser' }] }, '-', { cmd: 'simSearch' }, { cmd: 'profileSearch' }, { cmd: 'dotPlot' }, '-', { cmd: 'extractAnnotations' }, { cmd: 'maskAlignment' }, { cmd: 'tidyAlignment' }, { cmd: 'concatenate' }, { cmd: 'consensusSeq' },
      { label: 'Workflows', sub: () => WORKFLOWS.map(w => ({ label: w.name, run: () => runWorkflow(w), enabled: () => selDocs().length > 0 })) }, '-', { cmd: 'preferences' }],
    Sequence: [{ cmd: 'newSequence' }, '-', { cmd: 'extractRegion' }, { cmd: 'revcomp' }, { cmd: 'translate' }, { cmd: 'backTranslate' }, '-', { cmd: 'toggleCircular' }, { cmd: 'convertRNA' }, { cmd: 'setCode' }, '-', { cmd: 'setReadDir' }, { cmd: 'trimQuality' }, { cmd: 'removeDupReads' }, '-', { cmd: 'groupList' }, { cmd: 'extractList' }],
    'Annotate & Predict': [{ cmd: 'addAnnotation' }, { cmd: 'editAnnotation' }, { cmd: 'deleteAnnotation' }, '-', { cmd: 'findORFs' }, { cmd: 'findMotif' }, { cmd: 'findSites' }, { cmd: 'detectFeatures' }, '-', { cmd: 'transferAnnotations' }, { cmd: 'clearAnnotations' }],
    Help: [{ cmd: 'shortcuts' }, { cmd: 'guide' }, '-', { cmd: 'about' }],
  });
  function buildMenubar() {
    const nav = $('#menus'); nav.innerHTML = '';
    for (const name of Object.keys(MENUS())) {
      const b = document.createElement('button'); b.className = 'menu-btn'; b.type = 'button'; b.textContent = name;
      const open = () => { closeMenus(); b.classList.add('open'); const r = b.getBoundingClientRect(); renderMenu(MENUS()[name], r.left, r.bottom + 1); openMenu = name; };
      b.addEventListener('mousedown', e => { e.preventDefault(); if (openMenu === name) closeMenus(); else open(); });
      b.addEventListener('mouseenter', () => { if (openMenu && openMenu !== name && openMenu !== 'ctx' && openMenu !== 'drop') open(); });
      nav.append(b);
    }
  }

  // ================= toolbar =================
  function buildToolbar() {
    const T = [['back', 'i-back', 'Back'], ['forward', 'i-fwd', 'Forward'], '|', ['importFile', 'i-import', 'Import'], ['simSearch', 'i-search', 'Search DB'], ['@workflows', 'i-flow', 'Workflows'], '|',
      ['@align', 'i-align', 'Align/Assemble'], ['tree', 'i-tree', 'Tree'], ['@primers', 'i-primer', 'Primers'], ['@cloning', 'i-clone', 'Cloning'], ['dotPlot', 'i-dotplot', 'Dot Plot'], '|', ['@online', 'i-online', 'Online'], '|', ['backup', 'i-backup', 'Back Up'], ['shortcuts', 'i-help', 'Help']];
    const tb = $('#toolbar'); tb.innerHTML = '';
    for (const t of T) {
      if (t === '|') { tb.insertAdjacentHTML('beforeend', '<div class="tb-sep"></div>'); continue; }
      const [id, icon, label] = t, b = document.createElement('button'); b.type = 'button'; b.className = 'tb-btn'; b.dataset.cmd = id; b.title = cmds[id]?.label || label;
      b.innerHTML = `<svg><use href="#${icon}"/></svg><span class="lbl">${label}${id.startsWith('@') ? ' <span class="caret">▼</span>' : ''}</span>`;
      if (id.startsWith('@')) { b.dataset.menuAnchor = '1'; b.onclick = () => dropdown(b, DROPS[id]()); } else b.onclick = () => run(id);
      tb.append(b);
    }
    tb.insertAdjacentHTML('beforeend', '<div class="tb-search"><input id="filterBox" type="search" placeholder="Filter documents" aria-label="Filter documents"></div>');
    $('#filterBox').addEventListener('input', e => { S.filter = e.target.value.trim().toLowerCase(); renderTable(); });
  }
  const DROPS = {
    '@workflows': () => WORKFLOWS.map(w => ({ label: w.name, run: () => runWorkflow(w), enabled: () => selDocs().length > 0 })),
    '@align': () => [{ cmd: 'mapToRef' }, { cmd: 'deNovo' }, '-', { cmd: 'msa' }, { cmd: 'codonAlign' }, { cmd: 'pairwise' }],
    '@primers': () => [{ cmd: 'designPrimers' }, { cmd: 'primerTm' }],
    '@online': () => [{ cmd: 'blastSearch' }, { cmd: 'ebiAlign' }, '-', { cmd: 'fetchAccession' }, { cmd: 'searchNCBI' }, { cmd: 'uniprotLookup' }, { cmd: 'ensemblLookup' }, '-', { cmd: 'interproDomains' }, { cmd: 'alphafoldModel' }, { cmd: 'pdbLookup' }, { cmd: 'stringPartners' }, '-', { cmd: 'literatureSearch' }],
    '@cloning': () => [{ cmd: 'digest' }, { cmd: 'findSites' }, '-', { cmd: 'simulatePCR' }, { cmd: 'assembleFrags' }, { cmd: 'restrictionClone' }, '-', { cmd: 'enzymeChooser' }],
  };
  function refreshToolbar() { $$('#toolbar [data-cmd]').forEach(b => { const c = cmds[b.dataset.cmd]; if (c) b.disabled = c.enabled ? !c.enabled() : false; }); }

  // ================= theme =================
  function setTheme(t) {
    S.theme = t; ls.set('helix-theme', t);
    const root = document.documentElement;
    if (t === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
    const icon = t === 'dark' ? 'i-moon' : t === 'light' ? 'i-sun' : 'i-auto';
    $('#themeBtn use').setAttribute('href', '#' + icon); $('#themeLabel').textContent = t[0].toUpperCase() + t.slice(1); $('#themeBtn').title = `Theme: ${t} (click to change)`;
    themeChanged();
  }
  function themeChanged() { requestAnimationFrame(() => { Views.refreshColors(); viewer?.resize(); mapView?.draw(); }); }
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', themeChanged);
  new MutationObserver(themeChanged).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });

  // ================= selection helpers =================
  const selDocs = () => S.sel.map(id => Store.doc(id)).filter(Boolean);
  const curDoc = () => (S.sel.length === 1 ? Store.doc(S.sel[0]) : null);
  const curSeqDoc = () => { const d = curDoc(); return d && d.type === 'sequence' ? d : null; };
  const targetFolder = () => (S.folderId === 'trash' || !Store.folder(S.folderId) ? 'local' : S.folderId);
  function seqRecords(docs = selDocs()) {
    const out = [];
    for (const d of docs) {
      if (d.type === 'sequence') out.push({ name: d.name, seq: Bio.ungap(d.seq), molType: d.molType, docId: d.id, annotations: d.annotations || [], topology: d.topology });
      else if (d.type === 'list') d.seqs.forEach((s, i) => out.push({ name: s.name, seq: Bio.ungap(s.seq), molType: s.molType || 'DNA', docId: d.id, rowIndex: i, annotations: s.annotations || [] }));
      else if (d.type === 'alignment') d.rows.forEach((r, i) => out.push({ name: r.name, seq: Bio.ungap(r.seq), molType: d.molType || 'DNA', docId: d.id, rowIndex: i, annotations: r.annotations || [] }));
    }
    return out;
  }
  function select(ids, opts = {}) {
    S.sel = ids.filter(id => Store.doc(id)); if (!opts.keepAnchor) S.anchor = S.sel[0] || null;
    if (!opts.noHistory) pushHistory();
    renderTable(); renderViewer(); refreshToolbar();
  }
  function openFolder(fid, opts = {}) {
    if (!Store.folder(fid)) fid = 'local';
    S.folderId = fid; if (!opts.keepSel) S.sel = []; renderTree(); renderTable(); renderViewer(); refreshToolbar(); if (!opts.noHistory) pushHistory();
    document.body.classList.remove('show-sources');
  }
  function pushHistory() {
    const h = { f: S.folderId, s: [...S.sel] }, last = S.history[S.hpos];
    if (last && last.f === h.f && last.s.join() === h.s.join()) return;
    S.history = S.history.slice(0, S.hpos + 1); S.history.push(h); if (S.history.length > 100) S.history.shift(); S.hpos = S.history.length - 1; refreshToolbar();
  }
  function goHistory(d) { const h = S.history[S.hpos + d]; if (!h) return; S.hpos += d; S.folderId = Store.folder(h.f) ? h.f : 'local'; S.sel = h.s.filter(id => Store.doc(id)); renderTree(); renderTable(); renderViewer(); refreshToolbar(); }
  function afterChange(newSel) { if (newSel) S.sel = newSel; S.sel = S.sel.filter(id => Store.doc(id)); renderTree(); renderTable(); renderViewer(); refreshToolbar(); updateDbInfo(); }
  function addDocs(list, folderId = targetFolder(), selectNew = true) { const ds = list.map(d => Store.addDoc(d, folderId)); Store.commit(); if (selectNew) { if (S.folderId !== folderId) S.folderId = folderId; afterChange(ds.map(d => d.id)); pushHistory(); } return ds; }

  // ================= source tree =================
  function renderTree() {
    const el = $('#tree'); const rows = [];
    const node = (f, depth) => {
      const kids = Store.childFolders(f.id); const n = Store.countIn(f.id), u = Store.unreadIn(f.id);
      const icon = f.id === 'trash' ? 'i-trash' : f.id === 'local' ? 'i-db' : 'i-folder';
      rows.push(`<div class="tn${S.folderId === f.id ? ' sel' : ''}${u ? ' unread' : ''}" role="treeitem" aria-selected="${S.folderId === f.id}" data-fid="${f.id}" style="padding-left:${4 + depth * 14}px" draggable="${!f.system}">
        <span class="tw" data-toggle="${f.id}">${kids.length ? (f.expanded ? '▼' : '▶') : ''}</span><svg${f.color ? ` style="--folder-fill:${f.color}"` : ''}><use href="#${icon}"/></svg><span class="nm">${esc(f.name)}</span><span class="ct">(${n}${u ? `, ${u} unread` : ''})</span></div>`);
      if (f.expanded) kids.forEach(k => node(k, depth + 1));
    };
    node(Store.folder('local'), 0); node(Store.folder('trash'), 0);
    el.innerHTML = rows.join('');
  }
  function bindTree() {
    const el = $('#tree');
    el.addEventListener('click', e => {
      const tg = e.target.closest('[data-toggle]'); if (tg && tg.textContent) { const f = Store.folder(tg.dataset.toggle); f.expanded = !f.expanded; Store.save(); renderTree(); return; }
      const n = e.target.closest('.tn'); if (n) openFolder(n.dataset.fid);
    });
    el.addEventListener('dblclick', e => { const n = e.target.closest('.tn'); if (n && !Store.folder(n.dataset.fid).system) renameFolderInline(n.dataset.fid); });
    el.addEventListener('contextmenu', e => {
      const n = e.target.closest('.tn'); if (!n) return; const fid = n.dataset.fid; if (S.folderId !== fid) openFolder(fid);
      if (fid === 'trash') return contextMenu(e, [{ cmd: 'restoreDocs' }, { cmd: 'emptyTrash' }]);
      contextMenu(e, [{ cmd: 'newFolder', label: 'New Subfolder…' }, { cmd: 'newSequence' }, { cmd: 'importFile' }, '-', { cmd: 'renameFolder' }, { cmd: 'folderColor' }, { cmd: 'moveFolder' }, '-', { label: 'Delete Folder…', enabled: () => fid !== 'local', run: () => deleteFolder(fid) }]);
    });
    el.addEventListener('keydown', e => {
      const vis = $$('.tn', el), i = vis.findIndex(n => n.dataset.fid === S.folderId);
      if (e.key === 'ArrowDown' && vis[i + 1]) { e.preventDefault(); openFolder(vis[i + 1].dataset.fid); }
      else if (e.key === 'ArrowUp' && vis[i - 1]) { e.preventDefault(); openFolder(vis[i - 1].dataset.fid); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const f = Store.folder(S.folderId); f.expanded = e.key === 'ArrowRight'; renderTree(); }
      else if (e.key === 'F2') { e.preventDefault(); renameFolderInline(S.folderId); }
    });
    // drag & drop: documents and folders onto folders
    el.addEventListener('dragstart', e => { const n = e.target.closest('.tn'); if (n) e.dataTransfer.setData('text/x-helix-folder', n.dataset.fid); });
    el.addEventListener('dragover', e => { const n = e.target.closest('.tn'); if (!n) return; const t = e.dataTransfer.types; if (t.includes('text/x-helix-docs') || t.includes('text/x-helix-folder')) { e.preventDefault(); $$('.tn.drop', el).forEach(x => x.classList.remove('drop')); n.classList.add('drop'); } });
    el.addEventListener('dragleave', e => { e.target.closest?.('.tn')?.classList.remove('drop'); });
    el.addEventListener('drop', e => {
      const n = e.target.closest('.tn'); $$('.tn.drop', el).forEach(x => x.classList.remove('drop')); if (!n) return; e.preventDefault(); e.stopPropagation();
      const fid = n.dataset.fid, docs = e.dataTransfer.getData('text/x-helix-docs'), fold = e.dataTransfer.getData('text/x-helix-folder');
      if (docs) { const ids = JSON.parse(docs); Store.checkpoint('Move documents'); ids.forEach(id => { const d = Store.doc(id); if (d) { if (fid === 'trash') { d.prevFolder = d.folderId; } d.folderId = fid; } }); Store.commit(); toast(`Moved ${ids.length} document${ids.length > 1 ? 's' : ''} to ${Store.folder(fid).name}`); afterChange(); }
      else if (fold && fold !== fid && fid !== 'trash' && !Store.descendantIds(fold).includes(fid)) { Store.checkpoint('Move folder'); Store.folder(fold).parentId = fid; Store.commit(); renderTree(); }
    });
  }
  function renameFolderInline(fid) {
    const f = Store.folder(fid); if (!f || f.system) return;
    const n = $(`.tn[data-fid="${fid}"] .nm`); if (!n) return;
    n.innerHTML = `<input class="rename" value="${esc(f.name)}">`; const inp = $('input', n); inp.focus(); inp.select();
    const done = ok => { if (ok && inp.value.trim() && inp.value.trim() !== f.name) { Store.checkpoint('Rename folder'); f.name = inp.value.trim(); Store.commit(); } renderTree(); renderTable(); };
    inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); };
    inp.onblur = () => done(true);
  }
  async function deleteFolder(fid) {
    const f = Store.folder(fid); const n = Store.countIn(fid, true);
    if (!(await confirmDlg('Delete folder', `Delete <b>${esc(f.name)}</b> and its subfolders? ${n ? `${n} document${n > 1 ? 's' : ''} will move to Deleted Items.` : ''}`, 'Delete', true))) return;
    Store.checkpoint('Delete folder'); Store.removeFolder(fid); Store.commit(); openFolder(f.parentId || 'local');
  }

  // ================= document table =================
  const pct = v => (v == null ? '–' : (v * 100).toFixed(1) + '%');
  const COLS = [
    { k: 'icon', l: '', w: 28, v: () => 0, r: d => `<svg><use href="#${docIcon(d)}"/></svg>`, nosort: true },
    { k: 'name', l: 'Name', w: 250, v: d => d.name.toLowerCase(), r: d => `${d.color ? `<span class="swatch" style="background:${esc(d.color)}"></span>` : ''}${esc(d.name)}` },
    { k: 'description', l: 'Description', w: 230, v: d => (d.description || '').toLowerCase(), r: d => esc(d.description || '–') },
    { k: 'modified', l: 'Modified', w: 140, v: d => d.modified, r: d => esc(new Date(d.modified).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })) },
    { k: 'organism', l: 'Organism', w: 110, v: d => d.organism || '', r: d => esc(d.organism || '–') },
    { k: 'length', l: 'Sequence Length', w: 105, num: true, v: d => Store.stats(d).length, r: d => { const s = Store.stats(d); return s.length ? fmt(s.length) : '–'; } },
    { k: 'gc', l: '%GC', w: 60, num: true, v: d => Store.stats(d).gc ?? -1, r: d => pct(Store.stats(d).gc) },
    { k: 'topology', l: 'Topology', w: 72, v: d => d.topology || '', r: d => esc(d.type === 'sequence' && d.molType !== 'Protein' ? d.topology || 'linear' : '–') },
    { k: 'nseq', l: '# Sequences', w: 86, num: true, v: d => Store.stats(d).n, r: d => (d.type === 'sequence' ? '–' : fmt(Store.stats(d).n)) },
    { k: 'mol', l: 'Molecule Type', w: 94, v: d => Store.stats(d).mol, r: d => esc(Store.stats(d).mol) },
    { k: 'pairwise', l: '% Pairwise Identity', w: 120, num: true, v: d => Store.stats(d).pairwise ?? -1, r: d => pct(Store.stats(d).pairwise) },
    { k: 'identical', l: '% Identical Sites', w: 112, num: true, v: d => Store.stats(d).identical ?? -1, r: d => pct(Store.stats(d).identical) },
    { k: 'max', l: 'Max Seq Length', w: 98, num: true, v: d => Store.stats(d).max ?? -1, r: d => (Store.stats(d).max == null ? '–' : fmt(Store.stats(d).max)) },
    { k: 'min', l: 'Min Seq Length', w: 98, num: true, v: d => Store.stats(d).min ?? -1, r: d => (Store.stats(d).min == null ? '–' : fmt(Store.stats(d).min)) },
    { k: 'code', l: 'Genetic Code', w: 150, v: d => d.geneticCode || 1, r: d => (d.molType === 'Protein' || d.type === 'tree' || d.type === 'gel' || d.type === 'dotplot' ? '–' : Bio.codeName(d.geneticCode)) },
    { k: 'kind', l: 'Document Type', w: 110, v: d => kindName(d), r: d => esc(kindName(d)) },
  ];
  function kindName(d) { return d.type === 'sequence' ? (d.trace ? 'Chromatogram' : d.molType === 'Protein' ? 'Protein sequence' : d.readDirection ? 'Sequencing read' : 'Nucleotide sequence') : d.type === 'alignment' ? (d.subtype === 'contig' ? 'Contig' : 'Alignment') : d.type === 'list' ? 'Sequence list' : d.type === 'tree' ? 'Tree' : d.type === 'gel' ? 'Virtual gel' : d.type === 'search' ? 'Search results' : d.type === 'profile' ? 'Profile matches' : d.type === 'blast' ? 'BLAST results' : d.type; }
  function docIcon(d) { if (d.type === 'sequence') return d.trace ? 'd-trace' : d.molType === 'Protein' ? 'd-protein' : d.topology === 'circular' ? 'd-circular' : 'd-linear'; return { alignment: d.subtype === 'contig' ? 'd-contig' : 'd-msa', list: 'd-list', tree: 'd-tree', gel: 'd-gel', search: 'd-search', dotplot: 'd-dotplot', profile: 'd-msa', blast: 'd-search' }[d.type] || 'd-linear'; }
  const DEFAULT_COLS = ['icon', 'name', 'description', 'length', 'gc', 'nseq', 'modified', 'kind'];
  const visibleCols = () => { const on = new Set(S.cols || DEFAULT_COLS); return COLS.filter(c => on.has(c.k) || c.k === 'icon'); };
  function columnMenu(ev) {
    const on = new Set(S.cols || DEFAULT_COLS);
    contextMenu(ev, [
      ...COLS.filter(c => c.k !== 'icon').map(c => ({
        label: c.l, checked: () => on.has(c.k),
        run: () => { on.has(c.k) ? on.delete(c.k) : on.add(c.k); S.cols = [...on]; savePrefs(); renderTable(); },
      })),
      '-',
      { label: 'Show every column', run: () => { S.cols = COLS.map(c => c.k); savePrefs(); renderTable(); } },
      { label: 'Back to the usual columns', run: () => { S.cols = [...DEFAULT_COLS]; savePrefs(); renderTable(); } },
    ]);
  }
  function tableDocs() {
    let docs = Store.docsIn(S.folderId);
    if (S.filter) docs = docs.filter(d => (d.name + ' ' + (d.description || '') + ' ' + (d.organism || '')).toLowerCase().includes(S.filter));
    const col = COLS.find(c => c.k === S.sort.key) || COLS[1];
    return docs.slice().sort((a, b) => { const x = col.v(a), y = col.v(b); return (x < y ? -1 : x > y ? 1 : a.name.localeCompare(b.name, undefined, { numeric: true })) * S.sort.dir; });
  }
  function renderTable() {
    const el = $('#docTable'), docs = tableDocs(); const sel = new Set(S.sel);
    const f = Store.folder(S.folderId);
    const shown = visibleCols();
    const head = shown.map(c => `<th data-k="${c.k}" style="width:${S.widths[c.k] || c.w}px" class="${S.sort.key === c.k ? 'sorted' : ''}" data-dir="${S.sort.dir > 0 ? '▲' : '▼'}" title="${esc(c.l)} — right-click for columns">${esc(c.l)}<span class="rs" data-rs="${c.k}"></span></th>`).join('');
    let body = docs.map(d => `<tr data-id="${d.id}" class="${sel.has(d.id) ? 'sel' : ''}${d.unread ? ' unread' : ''}" draggable="true" aria-selected="${sel.has(d.id)}">${shown.map(c => `<td class="c-${c.k}${c.num ? ' num' : ''}">${c.r(d)}</td>`).join('')}</tr>`).join('');
    const emptyMsg = !Store.docsIn(S.folderId).length ? (S.folderId === 'trash' ? 'Deleted Items is empty.' : `<b>${esc(f?.name)}</b> has no documents yet.<br>Import FASTA, GenBank or FASTQ files (<span class="kbd">Ctrl O</span>), paste a sequence (<span class="kbd">Ctrl V</span>), drag files here, or create a <a href="#" data-act="newSequence">new sequence</a>.`) : 'No documents match the filter.';
    el.innerHTML = `<div class="dt-bar"><span class="path">${esc(Store.folderPath(S.folderId))}</span><span class="grow"></span><span class="count">${S.sel.length} of ${fmt(docs.length)} selected</span></div><div class="dt-scroll">${docs.length ? `<table class="dt"><colgroup>${shown.map(c => `<col style="width:${S.widths[c.k] || c.w}px">`).join('')}</colgroup><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>` : `<div class="dt-empty">${emptyMsg}</div>`}</div>`;
    const selRow = $('tr.sel', el); if (selRow && renderTable.scrollToSel) { selRow.scrollIntoView({ block: 'nearest' }); renderTable.scrollToSel = false; }
  }
  function bindTable() {
    const el = $('#docTable');
    el.addEventListener('mousedown', e => {
      const rs = e.target.closest('[data-rs]');
      if (rs) {
        e.preventDefault(); e.stopPropagation(); const k = rs.dataset.rs, th = rs.parentElement, x0 = e.clientX, w0 = th.offsetWidth;
        const mv = ev => { S.widths[k] = Math.max(24, w0 + ev.clientX - x0); const i = COLS.findIndex(c => c.k === k); $$('col', el)[i].style.width = S.widths[k] + 'px'; th.style.width = S.widths[k] + 'px'; };
        const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); savePrefs(); el._skipSort = true; setTimeout(() => { el._skipSort = false; }, 50); };
        window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up); return;
      }
    });
    el.addEventListener('click', e => {
      const a = e.target.closest('[data-act]'); if (a) { e.preventDefault(); run(a.dataset.act); return; }
      const th = e.target.closest('th'); if (th) { if (el._skipSort) return; const k = th.dataset.k; if (COLS.find(c => c.k === k)?.nosort) return; S.sort = { key: k, dir: S.sort.key === k ? -S.sort.dir : 1 }; savePrefs(); renderTable(); return; }
      const tr = e.target.closest('tr[data-id]'); if (!tr) { if (e.target.closest('.dt-scroll') && !e.target.closest('table')) select([]); return; }
      const id = tr.dataset.id, docs = tableDocs().map(d => d.id);
      if (e.shiftKey && S.anchor) { const a = docs.indexOf(S.anchor), b = docs.indexOf(id); select(docs.slice(Math.min(a, b), Math.max(a, b) + 1), { keepAnchor: true }); }
      else if (e.ctrlKey || e.metaKey) { const s = new Set(S.sel); s.has(id) ? s.delete(id) : s.add(id); S.anchor = id; select(docs.filter(x => s.has(x)), { keepAnchor: true }); }
      else { S.anchor = id; select([id], { keepAnchor: true }); }
    });
    el.addEventListener('dblclick', e => { const td = e.target.closest('td.c-name'); if (td) renameDocInline(td.parentElement.dataset.id); });
    el.addEventListener('contextmenu', e => {
      if (e.target.closest('thead')) return columnMenu(e);
      const tr = e.target.closest('tr[data-id]'); if (tr && !S.sel.includes(tr.dataset.id)) { S.anchor = tr.dataset.id; select([tr.dataset.id]); }
      const moveTo = () => { const out = []; const walk = (fid, depth) => { const f = Store.folder(fid); out.push({ label: ' '.repeat(depth) + f.name, run: () => moveDocsTo(fid), enabled: () => fid !== S.folderId }); Store.childFolders(fid).forEach(c => walk(c.id, depth + 1)); }; walk('local', 0); return out; };
      contextMenu(e, S.folderId === 'trash' ? [{ cmd: 'restoreDocs' }, { cmd: 'eraseDocs' }, { cmd: 'emptyTrash' }] : [{ label: 'Rename', key: 'F2', enabled: () => S.sel.length === 1, run: () => renameDocInline(S.sel[0]) }, { cmd: 'saveAs', label: 'Duplicate' }, { label: 'Move to', sub: moveTo, enabled: () => S.sel.length > 0 }, '-', { cmd: 'markRead' }, { cmd: 'markUnread' }, { cmd: 'docColor' }, '-', { cmd: 'exportFasta' }, { cmd: 'exportGenBank' }, '-', { cmd: 'mapToRef' }, { cmd: 'msa' }, { cmd: 'groupList' }, '-', { cmd: 'deleteDocs' }]);
    });
    el.addEventListener('dragstart', e => { const tr = e.target.closest('tr[data-id]'); if (!tr) return; const ids = S.sel.includes(tr.dataset.id) ? S.sel : [tr.dataset.id]; e.dataTransfer.setData('text/x-helix-docs', JSON.stringify(ids)); e.dataTransfer.effectAllowed = 'move'; });
    el.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      const docs = tableDocs().map(d => d.id); let i = docs.indexOf(S.sel[S.sel.length - 1]);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); i = Math.max(0, Math.min(docs.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
        if (e.shiftKey && S.anchor) { const a = docs.indexOf(S.anchor); select(docs.slice(Math.min(a, i), Math.max(a, i) + 1), { keepAnchor: true }); } else { S.anchor = docs[i]; select([docs[i]], { keepAnchor: true }); }
        renderTable.scrollToSel = true; renderTable();
      } else if (e.key === 'Enter') { viewer?.sc.focus(); }
      else if (e.key === 'F2') { e.preventDefault(); if (S.sel.length === 1) renameDocInline(S.sel[0]); }
    });
  }
  function renameDocInline(id) {
    const d = Store.doc(id); const td = $(`#docTable tr[data-id="${id}"] td.c-name`); if (!d || !td) return;
    td.innerHTML = `<input class="rename" value="${esc(d.name)}">`; const inp = $('input', td); inp.focus(); inp.select();
    let finished = false;
    const done = ok => { if (finished) return; finished = true; if (ok && inp.value.trim() && inp.value.trim() !== d.name) { Store.checkpoint('Rename document'); d.name = inp.value.trim(); Store.touch(d); Store.commit(); } renderTable(); renderViewer(true); };
    inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); };
    inp.onblur = () => done(true);
  }
  function moveDocsTo(fid) { Store.checkpoint('Move documents'); selDocs().forEach(d => { d.folderId = fid; }); Store.commit(); toast(`Moved to ${Store.folder(fid).name}`); afterChange([]); }

  // ================= viewer =================
  function tabsFor(d) {
    if (!d) return [];
    if (d.type === 'sequence') {
      const trace = d.trace ? ['Chromatogram'] : [];
      if (d.molType === 'Protein') return [...trace, 'Sequence View', 'Annotations', 'Properties', 'Structure', 'Composition', 'Text View', 'Info'];
      return [...trace, ...(d.topology === 'circular' ? ['Map'] : []), 'Sequence View', 'Linear Map', 'Annotations', 'Restriction Sites', 'Fold', 'Repeats', 'Composition', 'Text View', 'Info'];
    }
    if (d.type === 'dotplot') return ['Dot Plot', 'Info'];
    if (d.type === 'profile') return ['Matches', 'Profile', 'Info'];
    if (d.type === 'blast') return ['Hits', 'Info'];
    if (d.type === 'alignment') return [d.subtype === 'contig' ? 'Contig View' : 'Alignment View', ...(d.subtype === 'contig' ? ['Variants'] : []), 'Annotations', 'Sequence Logo', 'Similarity', ...(d.molType === 'Protein' ? [] : ['Selection']), 'Lengths Graph', 'Distances', 'Text View', 'Info'];
    if (d.type === 'list') return ['Sequence View', 'Lengths Graph', 'Text View', 'Info'];
    if (d.type === 'tree') return ['Tree View', 'Text View', 'Info'];
    if (d.type === 'gel') return ['Virtual Gel', 'Info'];
    if (d.type === 'search') return ['Hits', 'Info'];
    return ['Info'];
  }
  // The tab bar stays one row deep: whatever does not fit moves into a menu, and if the
  // open tab is among them it trades places with the last one that fits, so the tab you
  // are looking at is always on the bar.
  function layoutTabs(tabs, active) {
    const el = $('#viewTabs');
    el.innerHTML = tabs.map(t => `<button class="vtab${t === active ? ' on' : ''}" role="tab" aria-selected="${t === active}" data-tab="${esc(t)}" type="button">${esc(t)}</button>`).join('')
      + '<button class="vtab more" type="button" data-more hidden>More<span class="caret">▾</span></button>';
    const more = $('[data-more]', el), all = $$('.vtab:not(.more)', el);
    all.forEach(b => { b.hidden = false; });
    more.hidden = true;
    requestAnimationFrame(() => {
      const cs = getComputedStyle(el);
      const inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const total = all.reduce((n, b) => n + b.offsetWidth, 0);
      if (total <= inner) { el._hidden = []; return; }
      more.hidden = false;
      const room = inner - more.offsetWidth - 4;
      let used = 0;
      const hidden = [];
      for (const b of all) {
        used += b.offsetWidth;
        if (used > room) { b.hidden = true; hidden.push(b.dataset.tab); }
      }
      const activeBtn = all.find(b => b.dataset.tab === active);
      if (activeBtn && activeBtn.hidden) {
        const lastVisible = all.filter(b => !b.hidden).pop();
        if (lastVisible) { lastVisible.hidden = true; hidden[hidden.indexOf(active)] = lastVisible.dataset.tab; activeBtn.hidden = false; }
      }
      el._hidden = hidden;
      more.classList.toggle('on', hidden.includes(active));
    });
  }
  const typeKey = d => d.type + (d.type === 'sequence' ? (d.molType === 'Protein' ? '-p' : d.topology === 'circular' ? '-c' : '') : '');
  let readTimer = null;
  function renderViewer(keep) {
    const docs = selDocs(), d = docs.length === 1 ? docs[0] : null;
    const tabs = d ? tabsFor(d) : docs.length > 1 ? ['Lengths Graph', 'Virtual Gel', 'Summary'] : [];
    let tab = d ? S.tabs[typeKey(d)] : S.tabs.multi; if (!tabs.includes(tab)) tab = tabs[0];
    const key = (d ? d.id : docs.map(x => x.id).join(',')) + '|' + tab;
    layoutTabs(tabs, tab);
    clearTimeout(readTimer); if (d?.unread) readTimer = setTimeout(() => { d.unread = false; Store.save(); renderTree(); const tr = $(`#docTable tr[data-id="${d.id}"]`); tr?.classList.remove('unread'); }, 900);
    if (keep && key === viewKey && viewer && (tab === 'Sequence View' || tab === 'Contig View' || tab === 'Alignment View')) { viewer.setDoc(d, true); renderViewToolbar(d, tab); renderOptions(d, tab); return; }
    if (keep && key === viewKey && mapView && tab === 'Map') { mapView.setDoc(d); return; }
    viewKey = key; currentTab = tab;
    viewer?.destroy(); viewer = null; mapView?.destroy(); mapView = null; auxView?.destroy(); auxView = null;
    const main = $('#viewMain'); main.innerHTML = '';
    main.classList.remove('swap'); void main.offsetWidth; main.classList.add('swap');
    renderViewToolbar(d, tab); renderOptions(d, tab);
    if (!docs.length) {
      main.innerHTML = `<div class="empty-view"><div><h3>${Store.docsIn(S.folderId).length ? 'No document selected' : 'Nothing here yet'}</h3>Select a document above to view it. Ctrl-click or Shift-click to select several,<br>then use Align/Assemble, Tree, Cloning or Workflows on them.<div class="kbd-row"><span><span class="kbd">Ctrl O</span> import</span><span><span class="kbd">Ctrl V</span> paste sequence</span><span><span class="kbd">Ctrl F</span> find</span><span><span class="kbd">?</span> shortcuts</span></div></div></div>`;
      status(`${fmt(Store.docsIn(S.folderId).length)} documents in ${Store.folder(S.folderId)?.name}`); return;
    }
    if (!d) return renderMulti(docs, tab, main);
    status(`${d.name} — ${kindName(d)}${Store.stats(d).length ? ', ' + fmt(Store.stats(d).length) + (d.molType === 'Protein' ? ' aa' : d.type === 'alignment' ? ' columns' : ' bp') : ''}`);
    if (tab === 'Sequence View' || tab === 'Contig View' || tab === 'Alignment View') {
      viewer = new Views.SeqViewer(main, {
        prefs: () => S.view,
        onSelect: info => selectionStatus(info),
        onZoom: p => { const z = $('#zoomPct'); if (z) z.textContent = p + '%'; },
        onHover: (col, t) => hoverStatus(col, t),
        onAnnotationEdit: (row, a) => editAnnotationDlg(row, a),
        onAnnotationSelect: (row, a) => status(`${a.name} (${a.type}) ${fmt(a.start + 1)}–${fmt(a.end)}, ${fmt(a.end - a.start)} bp${a.strand < 0 ? ', reverse' : ''}`),
        onContext: (ev, h) => viewerContext(ev, h),
      });
      viewer.setDoc(d);
      viewer.sc.addEventListener('keydown', viewerKey);
      renderViewToolbar(d, tab); renderOptions(d, tab);
    } else if (tab === 'Chromatogram') {
      auxView = new Views.TraceView(main, {
        onZoom: p => { const z = $('#zoomPct'); if (z) z.textContent = p + '%'; },
        onHover: i => { $('#hoverInfo').textContent = `Base ${fmt(i + 1)} · ${d.trace.seq[i]}${d.trace.quality[i] != null ? ' · Phred ' + d.trace.quality[i] : ''}`; },
        onPick: i => { S.traceBase = i; status(`${d.name} — base ${fmt(i + 1)} of ${fmt(d.trace.seq.length)}: ${d.trace.seq[i]}${d.trace.quality[i] != null ? ', Phred ' + d.trace.quality[i] : ''}`); },
      });
      auxView.setData({ ...d.trace, trim: d.traceTrim });
      renderViewToolbar(d, tab);
    } else if (tab === 'Dot Plot') {
      auxView = new Views.DotPlotView(main, {});
      auxView.setData(d.a, d.b, d.params || {});
      renderViewToolbar(d, tab);
    } else if (tab === 'Map') {
      mapView = new Views.MapView(main, { onAnnotationSelect: a => { S.tabs[typeKey(d)] = 'Sequence View'; renderViewer(); setTimeout(() => { const r = viewer?.m.rows[0]; if (r) { viewer.selAnn = { a, row: r }; viewer.selectRange(0, a.start, a.end); } }, 30); } });
      mapView.setDoc(d);
    } else {
      const pane = document.createElement('div'); pane.className = 'pane-scroll'; main.append(pane);
      VIEWS[tab]?.(d, pane);
    }
  }
  function renderMulti(docs, tab, main) {
    const pane = document.createElement('div'); pane.className = 'pane-scroll'; main.append(pane);
    status(`${docs.length} documents selected`);
    const recs = seqRecords(docs).filter(r => r.molType !== 'Protein');
    if (tab === 'Lengths Graph') pane.innerHTML = `<div class="section-h">Sequence lengths (${recs.length} sequences)</div><div style="overflow-x:auto">${Views.lengthsSVG(seqRecords(docs).map(r => ({ name: r.name, length: r.seq.length })))}</div>`;
    else if (tab === 'Virtual Gel') {
      pane.innerHTML = `<div class="section-h">Undigested DNA</div><p class="note">Linear molecules run at their length; circular plasmids are shown at their full length (supercoiling not modelled). Use Cloning → Restriction Digest to cut.</p><div style="overflow-x:auto">${Views.gelSVG(recs.slice(0, 14).map(r => ({ name: r.name, sizes: [r.seq.length] })))}</div>`;
    } else {
      const total = recs.reduce((s, r) => s + r.seq.length, 0);
      pane.innerHTML = `<div class="section-h">Selection summary</div><dl class="info-grid"><dt>Documents</dt><dd>${docs.length}</dd><dt>Sequences</dt><dd>${fmt(seqRecords(docs).length)}</dd><dt>Total residues</dt><dd>${fmt(total)}</dd><dt>Mean length</dt><dd>${recs.length ? fmt(Math.round(total / recs.length)) : '–'}</dd><dt>Combined GC</dt><dd>${recs.length ? pct(Bio.gc(recs.map(r => r.seq).join(''))) : '–'}</dd></dl>
      <div class="section-h">Suggested next steps</div><div class="grid-tools"><button class="btn" data-act="mapToRef" type="button">Map to Reference…</button><button class="btn" data-act="deNovo" type="button">De Novo Assemble…</button><button class="btn" data-act="msa" type="button">Multiple Align…</button><button class="btn" data-act="groupList" type="button">Group into List</button><button class="btn" data-act="concatenate" type="button">Concatenate</button></div>`;
      pane.addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a) run(a.dataset.act); });
    }
  }
  function selectionStatus(info) {
    if (!info) { const d = curDoc(); status(d ? d.name : 'Ready'); return; }
    if (info.cols === 0) { status(`Caret at column ${fmt(info.c0 + 1)}${info.row ? ` (base ${fmt(info.u0 + 1)} of ${info.row.name})` : ''}`); return; }
    const rowsTxt = info.r0 >= 0 && info.r1 > info.r0 ? ` in ${info.r1 - info.r0 + 1} sequences` : '';
    let msg = `Selected ${fmt(info.cols)} column${info.cols > 1 ? 's' : ''} from ${fmt(info.c0 + 1)} to ${fmt(info.c1)}${rowsTxt}`;
    if (info.row && (viewer?.m.kind !== 'single')) msg += ` (${fmt(info.ungapped)} ungapped bases from ${fmt(info.u0 + 1)} to ${fmt(info.u1)})`;
    if (info.text && info.text.length && info.row && viewer?.m.kind === 'single' && !viewer.m.protein) msg += ` · GC ${pct(Bio.gc(info.text))}${info.text.length >= 10 && info.text.length <= 60 ? ` · Tm ${Bio.tm(info.text).toFixed(1)} °C` : ''}`;
    status(msg);
  }
  function hoverStatus(col, t) {
    const m = viewer?.m; if (!m) return; let s = `Column ${fmt(col + 1)}`;
    if (m.cons) { s += ` · consensus ${m.cons.seq[col] || ''}`; if (m.kind === 'contig') s += ` · coverage ${m.cons.coverage[col] ?? 0}`; else s += ` · identity ${Math.round((m.cons.identity[col] ?? 0) * 100)}%`; }
    if (t?.row) { const r = t.row, k = col - r.start; if (k >= 0 && k < r.seq.length && r.seq[k] !== ' ') s += ` · ${r.name}: ${r.seq[k]}${r.seq[k] !== '-' ? ' @ ' + fmt(viewer.ungappedAt(r, col) + 1) : ''}`; }
    $('#hoverInfo').textContent = s;
  }
  function viewerContext(ev, h) {
    const items = [{ cmd: 'copy', label: 'Copy Selection' }, { cmd: 'extractRegion' }, { cmd: 'addAnnotation' }, '-', { cmd: 'revcomp' }, { cmd: 'translate' }, '-', { cmd: 'zoomIn' }, { cmd: 'zoomOut' }, { cmd: 'zoomFit' }];
    if (h.ann) { viewer.selectAnnotation(h.ann); items.unshift({ label: `Edit “${h.ann.a.name}”…`, run: () => editAnnotationDlg(h.ann.row, h.ann.a) }, { label: 'Delete Annotation', run: () => run('deleteAnnotation') }, '-'); }
    contextMenu(ev, items);
  }
  // inline sequence editing
  let lastEditTs = 0;
  // Hand-editing an alignment means moving gaps, never bases: a gap goes in at the caret or
  // comes out from under it, and the column count follows the longest row.
  function alignmentGap(d, rows, col, insert) {
    let changed = 0;
    for (const r of rows) {
      const k = col - r.start;
      if (insert) {
        if (k <= 0) { r.start++; changed++; }
        else if (k < r.seq.length) { r.seq = r.seq.slice(0, k) + '-' + r.seq.slice(k); changed++; }
      } else if (k < 0) {
        if (r.start > 0) { r.start--; changed++; }
      } else if (k < r.seq.length && r.seq[k] === '-') {
        r.seq = r.seq.slice(0, k) + r.seq.slice(k + 1); changed++;
      }
      delete r._cm; delete r._lanes;
    }
    d.ncols = Math.max(1, ...d.rows.map(r => r.start + r.seq.length));
    return changed;
  }
  function alignmentKey(e, d) {
    const v = viewer, sel = v.sel;
    const col = v.caret ?? (sel ? sel.c0 : null);
    if (col == null) return false;
    const rows = sel && sel.r0 >= 0 ? d.rows.slice(sel.r0, sel.r1 + 1) : [];
    if (!rows.length) { status('Click a sequence row first — gap edits apply to the rows you select.'); return true; }
    let moved = 0, caret = col;
    if (e.key === ' ' || e.key === '-') { moved = alignmentGap(d, rows, col, true); caret = col + 1; }
    else if (e.key === 'Backspace') { moved = alignmentGap(d, rows, col - 1, false); caret = Math.max(0, col - 1); }
    else if (e.key === 'Delete') { moved = alignmentGap(d, rows, col, false); }
    else return false;
    e.preventDefault();
    if (!moved) { status(e.key === ' ' || e.key === '-' ? 'Nothing to pad there.' : 'That column holds a residue, not a gap — only gaps can be removed.'); return true; }
    if (Date.now() - lastEditTs > 1500) Store.checkpoint('Edit alignment'); lastEditTs = Date.now();
    Store.touch(d); Store.commit('edit');
    v.invalidate(); v.setDoc(d, true);
    v.caret = caret; v.sel = { r0: sel.r0, r1: sel.r1, c0: caret, c1: caret };
    v.afterSel(); renderTable(); renderOptions(d, currentTab);
    return true;
  }
  function viewerKey(e) {
    const d = curDoc();
    if (S.view.editing && d && d.type === 'alignment' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (alignmentKey(e, d)) return;
    }
    if (!S.view.editing || !d || d.type !== 'sequence' || e.ctrlKey || e.metaKey || e.altKey) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { if (!viewer.wrap) { viewer.sc.scrollLeft += (e.key === 'ArrowRight' ? 1 : -1) * 120; e.preventDefault(); } }
      return;
    }
    const sel = viewer.sel; const caret = viewer.caret ?? (sel ? sel.c0 : null); if (caret == null && !sel) return;
    const allowed = d.molType === 'Protein' ? /^[A-Za-z*]$/ : /^[ACGTURYSWKMBDHVNacgturyswkmbdhvn\-]$/;
    let s0 = sel && sel.c1 > sel.c0 ? sel.c0 : caret, s1 = sel && sel.c1 > sel.c0 ? sel.c1 : caret, ins = '';
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const c = Math.max(0, Math.min(d.seq.length, (caret ?? s0) + (e.key === 'ArrowRight' ? 1 : -1))); viewer.caret = c; viewer.sel = { r0: 0, r1: 0, c0: c, c1: c }; viewer.afterSel(); return; }
    if (e.key === 'Backspace') { if (s0 === s1) s0 = Math.max(0, s0 - 1); }
    else if (e.key === 'Delete') { if (s0 === s1) s1 = Math.min(d.seq.length, s1 + 1); }
    else if (e.key.length === 1 && allowed.test(e.key)) ins = e.key.toUpperCase();
    else return;
    e.preventDefault(); if (s0 === s1 && !ins) return;
    if (Date.now() - lastEditTs > 1500) Store.checkpoint('Edit sequence'); lastEditTs = Date.now();
    editSequence(d, s0, s1, ins);
    viewer.caret = s0 + ins.length; viewer.sel = { r0: 0, r1: 0, c0: viewer.caret, c1: viewer.caret };
    viewer.invalidate(); viewer.setDoc(d, true); viewer.afterSel(); renderTable(); renderOptions(d, currentTab);
  }
  function editSequence(d, s0, s1, ins) {
    const delta = ins.length - (s1 - s0);
    d.seq = d.seq.slice(0, s0) + ins + d.seq.slice(s1);
    d.annotations = (d.annotations || []).filter(a => !(a.start >= s0 && a.end <= s1 && s1 > s0)).map(a => {
      if (a.end <= s0) return a; if (a.start >= s1) return { ...a, start: a.start + delta, end: a.end + delta };
      return { ...a, start: Math.min(a.start, s0), end: Math.max(s0 + ins.length, a.end + delta) };
    });
    Store.touch(d); Store.commit('edit');
  }
  function renderViewToolbar(d, tab) {
    const vt = $('#viewToolbar'); vt.innerHTML = '';
    if (!d) return;
    if (tab === 'Chromatogram') {
      const t = d.traceTrim;
      vt.innerHTML = `<button class="vt-btn" type="button" data-cmd="trimQuality">Trim by Quality…</button>`
        + `<button class="vt-btn${t ? ' on' : ''}" type="button" data-aux="clearTrim" ${t ? '' : 'disabled'}>${t ? `Trimmed ${fmt(t.start + 1)}–${fmt(t.end)}` : 'Not trimmed'}</button>`
        + `<span class="vt-sep"></span><button class="vt-btn" type="button" data-cmd="revcomp">R.C.</button><button class="vt-btn" type="button" data-aux="fastq">Export FASTQ…</button>`
        + `<span class="vt-right"><label class="op-row" style="gap:6px"><span class="note">Gain</span><input type="range" data-aux="gain" min="0.4" max="4" step="0.2" value="1" style="width:84px" aria-label="Trace gain"></label>`
        + `<button class="vt-btn" type="button" data-aux="zo" title="Zoom out">−</button><span class="zoom-pct" id="zoomPct">100%</span><button class="vt-btn" type="button" data-aux="zi" title="Zoom in">+</button></span>`;
      return;
    }
    if (tab === 'Dot Plot') {
      const o = d.params || {};
      vt.innerHTML = `<label class="op-row" style="gap:6px"><span class="note">Word size</span><select data-aux="word">${[6, 8, 10, 12, 16, 20, 25].map(w => `<option value="${w}" ${(o.word || 10) === w ? 'selected' : ''}>${w}</option>`).join('')}</select></label>`
        + `<label class="op-row" style="gap:6px;margin-left:10px"><input type="checkbox" data-aux="both" ${o.bothStrands !== false ? 'checked' : ''}><span class="note">Both strands</span></label>`
        + `<span class="vt-right"><span class="legend"><span><i style="background:var(--accent)"></i>forward</span><span><i style="background:var(--rev)"></i>reverse</span></span></span>`;
      return;
    }
    if (!['Sequence View', 'Contig View', 'Alignment View'].includes(tab)) return;
    const seq = d.type === 'sequence';
    const B = (cmd, label, extra = '') => { const c = cmds[cmd]; const en = !c?.enabled || c.enabled(); return `<button class="vt-btn${extra}" type="button" data-cmd="${cmd}" ${en ? '' : 'disabled'} title="${esc(c?.label || label)}${c?.key ? ' (' + c.key + ')' : ''}">${label}</button>`; };
    vt.innerHTML = B('extractRegion', 'Extract') + B('revcomp', 'R.C.') + B('translate', 'Translate') + B('addAnnotation', '<span class="dot" style="background:var(--ann-cds)"></span>Add Annotation') +
      ((seq || d.type === 'alignment') ? B('toggleEdit', '✎ Allow Editing', S.view.editing ? ' on' : '') : '') + `<button class="vt-btn" type="button" data-drop="annot" data-menu-anchor="1">Annotate &amp; Predict ▾</button>` + B('find', 'Find') +
      '<span class="vt-sep"></span>' + B('save', 'Save') +
      `<span class="vt-right"><button class="vt-btn" type="button" data-cmd="zoomOut" title="Zoom out (Ctrl −)">−</button><span class="zoom-pct" id="zoomPct">${viewer ? viewer.zoomPct() : ''}%</span><button class="vt-btn" type="button" data-cmd="zoomIn" title="Zoom in (Ctrl +)">+</button><button class="vt-btn" type="button" data-cmd="zoomFit" title="Zoom to fit (Ctrl 0)">Fit</button><button class="vt-btn" type="button" data-cmd="zoomBases" title="Zoom to bases">Bases</button><button class="vt-btn" type="button" data-cmd="toggleOptions" title="Show/hide options panel">⚙</button></span>`;
  }
  function renderOptions(d, tab) {
    const op = $('#optionsPanel'); op.innerHTML = '';
    if (!d || !['Sequence View', 'Contig View', 'Alignment View'].includes(tab)) return;
    const v = S.view, aln = d.type === 'alignment', prot = d.molType === 'Protein';
    const cb = (k, l, extra = '') => `<div class="op-row"><label><input type="checkbox" data-opt="${k}" ${v[k] ? 'checked' : ''}>${l}</label>${extra}</div>`;
    const sel = (k, opts) => `<select data-opt="${k}">${opts.map(([a, b]) => `<option value="${a}" ${v[k] === a ? 'selected' : ''}>${b}</option>`).join('')}</select>`;
    const legend = prot ? [['aa-hyd', 'Hydrophobic'], ['aa-pol', 'Polar'], ['aa-pos', 'Positive'], ['aa-neg', 'Negative'], ['aa-spec', 'G / P'], ['aa-stop', 'Stop']] : [['nt-a', 'A'], ['nt-c', 'C'], ['nt-g', 'G'], ['nt-t', 'T']];
    op.innerHTML = `<div class="op-sec"><h4>General</h4><div class="op-row"><span>Colours</span>${sel('colors', [['standard', prot ? 'Amino acid class' : 'Nucleotide'], ['mono', 'Monochrome']])}</div><div class="legend">${legend.map(([c, l]) => `<span><i style="background:var(--${c})"></i>${l}</span>`).join('')}</div></div>
      <div class="op-sec"><h4>Display</h4>
      ${cb('graphs', aln ? (d.subtype === 'contig' ? 'Coverage graph' : 'Identity graph') : 'GC graph')}
      ${cb('annotations', 'Annotations')}
      ${aln ? cb('consensus', 'Consensus') : ''}
      ${aln ? `<div class="op-row"><span>Highlight</span>${sel('highlight', [['consensus', 'vs consensus'], ['reference', 'vs reference'], ['none', 'Off']])}</div>` : ''}
      ${!aln && !prot ? cb('complement', 'Complement') : ''}
      ${!aln && !prot ? cb('translation', 'Translation', sel('frames', [['0', 'Frame 1'], ['1', 'Frame 2'], ['2', 'Frame 3'], ['all', 'All 3']])) : ''}
      ${!aln ? cb('wrap', 'Wrap') : ''}
      ${aln ? cb('numbers', 'Sequence numbers') : ''}
      </div>
      <div class="op-sec"><h4>Statistics</h4>${statsBlock(d)}</div>`;
  }
  function statsBlock(d) {
    const s = Store.stats(d); const rows = [];
    if (d.type === 'sequence') { rows.push(['Length', fmt(s.length) + (d.molType === 'Protein' ? ' aa' : ' bp')]); if (s.gc != null) rows.push(['GC', pct(s.gc)]); rows.push(['Mol. weight', (Bio.molWeight(d.seq, d.molType) / 1000).toFixed(1) + ' kDa']); rows.push(['Annotations', fmt((d.annotations || []).length)]); }
    else if (d.type === 'alignment') { rows.push(['Sequences', fmt(s.n)], ['Columns', fmt(s.length)], ['Pairwise id.', pct(s.pairwise)], ['Identical sites', pct(s.identical)]); if (d.subtype === 'contig' && viewer?.m.cons) { const c = viewer.m.cons.coverage; let sum = 0, mx = 0; for (const x of c) { sum += x; if (x > mx) mx = x; } rows.push(['Mean coverage', (sum / c.length).toFixed(1)], ['Max coverage', mx]); } }
    else if (d.type === 'list') rows.push(['Sequences', fmt(s.n)], ['Longest', fmt(s.max)], ['Shortest', fmt(s.min)]);
    return rows.map(([a, b]) => `<div class="op-row"><span style="color:var(--muted)">${a}</span><span>${b}</span></div>`).join('');
  }
  function bindViewerChrome() {
    $('#viewTabs').addEventListener('click', e => {
      const el = $('#viewTabs');
      if (e.target.closest('[data-more]')) {
        const d0 = curDoc(), key = d0 ? typeKey(d0) : 'multi';
        dropdown(e.target.closest('[data-more]'), (el._hidden || []).map(t => ({
          label: t, checked: () => S.tabs[key] === t,
          run: () => { S.tabs[key] = t; savePrefs(); renderViewer(); },
        })));
        return;
      }
      const b = e.target.closest('[data-tab]'); if (!b) return;
      const d = curDoc(); S.tabs[d ? typeKey(d) : 'multi'] = b.dataset.tab; savePrefs(); renderViewer();
    });
    new ResizeObserver(() => { const d = curDoc(); const tabs = d ? tabsFor(d) : selDocs().length > 1 ? ['Lengths Graph', 'Virtual Gel', 'Summary'] : []; if (tabs.length) layoutTabs(tabs, currentTab); }).observe($('#viewTabs'));
    $('#viewToolbar').addEventListener('click', e => {
      const dr = e.target.closest('[data-drop]'); if (dr) { dropdown(dr, MENUS()['Annotate & Predict']); return; }
      const ax = e.target.closest('button[data-aux]');
      if (ax && !ax.disabled) { auxAction(ax.dataset.aux); return; }
      const b = e.target.closest('[data-cmd]'); if (b && !b.disabled) run(b.dataset.cmd);
    });
    $('#viewToolbar').addEventListener('input', e => { const k = e.target.dataset.aux; if (k) auxAction(k, e.target); });
    $('#viewToolbar').addEventListener('change', e => { const k = e.target.dataset.aux; if (k) auxAction(k, e.target); });
    $('#optionsPanel').addEventListener('change', e => {
      const k = e.target.dataset.opt; if (!k) return;
      S.view[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; savePrefs();
      if (viewer) { if (k === 'wrap') { viewer.fitted = false; } viewer.resize(k === 'wrap'); }
    });
  }

  function auxAction(key, el) {
    const d = curDoc(); if (!d) return;
    if (key === 'zi') return auxView?.zoomIn();
    if (key === 'zo') return auxView?.zoomOut();
    if (key === 'gain') return auxView?.setGain(+el.value);
    if (key === 'clearTrim') { Store.checkpoint('Clear trim'); delete d.traceTrim; Store.touch(d); Store.commit(); renderViewer(); return; }
    if (key === 'fastq') { const t = d.trace, r = d.traceTrim || { start: 0, end: t.seq.length }; showText(`FASTQ — ${d.name}`, `@${d.name.replace(/\s+/g, '_')}\n${t.seq.slice(r.start, r.end)}\n+\n${Bio.phredToSanger(t.quality.slice(r.start, r.end))}\n`, d.name.replace(/\W+/g, '_') + '.fastq'); return; }
    if (key === 'word' || key === 'both') {
      d.params = { ...(d.params || {}), word: key === 'word' ? +el.value : (d.params?.word || 10), bothStrands: key === 'both' ? el.checked : d.params?.bothStrands !== false };
      Store.touch(d); Store.commit(); auxView?.setData(d.a, d.b, d.params);
    }
  }

  // ================= other views =================
  const VIEWS = {
    'Linear Map': (d, pane) => {
      const circ = d.topology === 'circular';
      const all = Bio.findSites(d.seq, circ);
      const byEnzyme = {};
      all.forEach(x => { (byEnzyme[x.enzyme] = byEnzyme[x.enzyme] || []).push(x); });
      const names = Object.keys(byEnzyme).sort();
      let mode = 'unique';
      const chosen = () => {
        if (mode === 'none') return [];
        if (mode === 'all') return all;
        const max = mode === 'unique' ? 1 : 3;
        return all.filter(x => byEnzyme[x.enzyme].length <= max);
      };
      const draw = () => {
        const sites = chosen();
        $('#lmOut', pane).innerHTML = Views.linearMapSVG(d, sites, { width: Math.max(560, Math.min(1500, pane.clientWidth - 40)) });
        $('#lmNote', pane).textContent = `${sites.length} cut site${sites.length === 1 ? '' : 's'} shown · ${(d.annotations || []).length} features`;
      };
      pane.innerHTML = `<div class="grid-tools">
          <label class="fld check"><span>Cut sites</span><select id="lmMode">
            <option value="unique" selected>Unique cutters</option><option value="rare">Cutting three times or fewer</option><option value="all">All sites</option><option value="none">None</option>
          </select></label>
          <span class="note" id="lmNote"></span><span style="flex:1"></span>
          ${circ ? '<span class="note">Shown cut open at position 1; the Map tab draws it as a circle.</span>' : ''}
        </div><div style="overflow-x:auto" id="lmOut"></div>`;
      $('#lmMode', pane).onchange = e => { mode = e.target.value; draw(); };
      draw();
    },
    'Similarity': (d, pane) => {
      const rows = d.subtype === 'contig' ? d.rows : d.rows;
      let refIndex = Math.max(0, rows.findIndex(r => r.ref));
      let window = Math.max(30, Math.min(400, Math.round(d.ncols / 25)));
      const draw = () => {
        const data = Bio.slidingIdentity(rows, d.ncols, { window, step: Math.max(1, Math.round(window / 5)), refIndex });
        $('#siOut', pane).innerHTML = Views.similaritySVG(data, { width: Math.max(560, Math.min(1400, pane.clientWidth - 40)) });
        const flat = data.series.filter(s => !s.self).flatMap(s => s.values.filter(v => v != null));
        const lo = flat.length ? Math.min(...flat) : 1;
        $('#siNote', pane).textContent = `${data.positions.length} windows · lowest identity ${Math.round(lo * 100)}%`;
      };
      pane.innerHTML = `<div class="grid-tools">
          <label class="fld check"><span>Reference</span><select id="siRef">${rows.map((r, i) => `<option value="${i}" ${i === refIndex ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
          <label class="fld check"><span>Window</span><input type="number" id="siWin" value="${window}" min="20" max="2000" step="10" style="width:90px"></label>
          <button class="btn" type="button" id="siGo">Redraw</button>
          <span class="note" id="siNote"></span><span style="flex:1"></span>
          <span class="note">A dip in one sequence only, with the others flat, is where to look for a recombinant stretch.</span>
        </div><div style="overflow-x:auto" id="siOut"></div>`;
      $('#siRef', pane).onchange = e => { refIndex = +e.target.value; draw(); };
      $('#siGo', pane).onclick = () => { window = Math.max(20, +$('#siWin', pane).value || window); draw(); };
      draw();
    },
    'Selection': (d, pane) => {
      const rows = (d.subtype === 'contig' ? d.rows.filter(r => !r.ref) : d.rows).slice(0, 12);
      const code = d.geneticCode || 1;
      const pad = rows.map(r => ('-'.repeat(r.start || 0) + r.seq).padEnd(d.ncols, '-'));
      const cell = [];
      for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) cell.push({ i, j, k: Bio.kaKs(pad[i], pad[j], code) });
      const colour = w => (w == null ? 'var(--muted)' : w > 1.2 ? 'var(--bad)' : w < 0.5 ? 'var(--good)' : 'var(--warn)');
      const mean = cell.filter(c => c.k.omega != null);
      pane.innerHTML = `<p class="note">Nei &amp; Gojobori counts, with a Jukes-Cantor correction and the ${esc(Bio.codeName(code))} table. ω below 1 means a protein being held in place, above 1 means change being favoured. The alignment must be in frame from its first column — use <b>Align/Assemble → Codon Align</b> if it is not.</p>
        <div class="stat-row">
          <div class="stat"><div class="k">Pairs compared</div><div class="v">${fmt(cell.length)}</div><div class="s">${fmt(cell[0] ? cell[0].k.codons : 0)} usable codons</div></div>
          <div class="stat"><div class="k">Mean ω</div><div class="v" style="color:${colour(mean.length ? mean.reduce((s, c) => s + c.k.omega, 0) / mean.length : null)}">${mean.length ? (mean.reduce((s, c) => s + c.k.omega, 0) / mean.length).toFixed(3) : '–'}</div><div class="s">${mean.length ? mean.filter(c => c.k.omega > 1).length + ' pair(s) above 1' : 'not estimable'}</div></div>
        </div>
        <div style="overflow-x:auto"><table class="grid"><thead><tr><th>Pair</th><th>dN</th><th>dS</th><th>ω = dN/dS</th><th>Synonymous sites</th><th>Nonsynonymous sites</th><th>Reading</th></tr></thead><tbody>
        ${cell.map(c => `<tr><td>${esc(rows[c.i].name)} vs ${esc(rows[c.j].name)}</td><td class="num">${c.k.dN != null ? c.k.dN.toFixed(4) : '–'}</td><td class="num">${c.k.dS != null ? c.k.dS.toFixed(4) : '–'}</td><td class="num" style="color:${colour(c.k.omega)}">${c.k.omega != null ? c.k.omega.toFixed(3) : '–'}</td><td class="num">${c.k.S.toFixed(1)}</td><td class="num">${c.k.N.toFixed(1)}</td><td>${esc(c.k.verdict)}</td></tr>`).join('') || '<tr><td colspan="7" class="note">Needs at least two sequences.</td></tr>'}
        </tbody></table></div>
        ${d.rows.length > 12 ? '<p class="note">Showing the first twelve sequences.</p>' : ''}`;
    },
    'Hits': (d, pane) => {
      if (d.type !== 'blast') return VIEWS._searchHits(d, pane);
      let picked = 0;
      const draw = () => {
        const h = d.hits[picked];
        $('#blAln', pane).innerHTML = h && h.querySeq
          ? `<div class="section-h">${esc(h.id)} ${esc(h.description.slice(0, 72))}</div>
             <dl class="info-grid" style="margin-bottom:10px">
               <dt>Score</dt><dd>${h.score != null ? h.score + ' bits' : '—'} · E value ${h.evalue != null ? Number(h.evalue).toExponential(1) : '—'}</dd>
               <dt>Identity</dt><dd>${h.identity != null ? (h.identity * 100).toFixed(1) + '%' : '—'} over ${h.alignLength ? fmt(h.alignLength) : '?'} positions${h.gaps ? `, ${h.gaps} gaps` : ''}</dd>
               <dt>Query range</dt><dd>${h.queryFrom != null ? `${fmt(h.queryFrom)}–${fmt(h.queryTo)}` : '—'}</dd>
               <dt>Subject range</dt><dd>${h.hitFrom != null ? `${fmt(h.hitFrom)}–${fmt(h.hitTo)}` : '—'}${h.strand ? ` (${esc(h.strand)})` : ''}</dd>
             </dl><pre class="textview">${esc(pairBlocks(h))}</pre>`
          : '<p class="note">Pick a hit to see its alignment.</p>';
        $$('#blTable tr', pane).forEach((tr, i) => tr.classList.toggle('sel', i === picked));
      };
      pane.innerHTML = `<div class="grid-tools"><span class="note">${esc(d.description)}</span><span style="flex:1"></span>
          <button class="btn" type="button" id="blImport">Import the picked subject</button>
          <button class="btn" type="button" id="blReport">Plain report</button></div>
        ${d.hits.length ? `<div style="overflow-x:auto"><table class="grid"><thead><tr><th>Accession</th><th>Description</th><th>Organism</th><th>Score</th><th>E value</th><th>Identity</th><th>Length</th></tr></thead><tbody id="blTable">
          ${d.hits.map((h, i) => `<tr data-i="${i}"><td>${esc(h.id)}</td><td title="${esc(h.description)}">${esc(h.description.length > 58 ? h.description.slice(0, 57) + '…' : h.description)}</td><td><i>${esc(h.organism)}</i></td><td class="num">${h.score ?? '—'}</td><td class="num">${h.evalue != null ? Number(h.evalue).toExponential(1) : '—'}</td><td class="num">${h.identity != null ? (h.identity * 100).toFixed(1) + '%' : '—'}</td><td class="num">${h.length ? fmt(h.length) : '—'}</td></tr>`).join('')}
        </tbody></table></div><div id="blAln" style="margin-top:14px"></div>`
          : `<p class="note">BLAST returned no structured hits. The plain report is below.</p><pre class="textview">${esc((d.report || '').slice(0, 120000))}</pre>`}`;
        if (d.hits.length) {
          $('#blTable', pane).addEventListener('click', e => { const tr = e.target.closest('tr[data-i]'); if (tr) { picked = +tr.dataset.i; draw(); } });
          draw();
        }
        $('#blReport', pane).onclick = () => App.showText(`BLAST report — ${d.name}`, d.report || '(no plain report was returned)', 'blast_report.txt');
        $('#blImport', pane).onclick = () => {
          const h = d.hits[picked];
          if (!h || !h.id) return toast('Pick a hit first.', true);
          App.importBlastHit(d, h);
        };
    },
    'Matches': (d, pane) => {
      pane.innerHTML = `<div class="section-h">${esc(d.description)}</div>
        <div style="overflow-x:auto"><table class="grid"><thead><tr><th>Sequence</th><th>Position</th><th>Strand</th><th>Match</th><th>Score</th><th>% of best</th><th></th></tr></thead><tbody>
        ${d.hits.map((h, i) => `<tr data-i="${i}"><td>${esc(h.name)}</td><td class="num">${fmt(h.start + 1)}–${fmt(h.end)}</td><td>${h.strand < 0 ? 'reverse' : 'forward'}</td><td style="font-family:var(--font-mono)">${esc(h.match)}</td><td class="num">${h.score.toFixed(1)}</td><td class="num">${(h.fraction * 100).toFixed(0)}%</td><td><span class="bar" style="width:${Math.max(2, h.fraction * 110)}px"></span></td></tr>`).join('') || '<tr><td colspan="7" class="note">No match above the threshold.</td></tr>'}
        </tbody></table></div><p class="note">Double-click a row to open that sequence with the match selected. Score is in bits above the background; 100% is the best any sequence could score against this profile.</p>
        <div class="grid-tools" style="margin-top:12px"><button class="btn" type="button" id="pfAnn">Annotate matches on their sequences</button></div>`;
      $('#pfAnn', pane).onclick = () => {
        Store.checkpoint('Annotate profile matches');
        let n = 0;
        for (const h of d.hits) {
          const t = Store.doc(h.docId); if (!t) continue;
          t.annotations = t.annotations || [];
          t.annotations.push({ name: `${d.name} ${Math.round(h.fraction * 100)}%`, type: 'misc_feature', start: h.start, end: h.end, strand: h.strand, color: '#9a7bf0' });
          Store.touch(t); n++;
        }
        Store.commit(); toast(n ? `Annotated ${n} match${n === 1 ? '' : 'es'}` : 'Those sequences are gone', !n);
      };
      pane.addEventListener('dblclick', e => {
        const tr = e.target.closest('tr[data-i]'); if (!tr) return;
        const h = d.hits[+tr.dataset.i], t = Store.doc(h.docId);
        if (!t) return toast('That document no longer exists', true);
        S.folderId = t.folderId; App.select([t.id]); App.renderTree();
        setTimeout(() => App.viewer?.selectRange(0, h.start, h.end), 60);
      });
    },
    'Profile': (d, pane) => {
      const p = d.profile, letters = Object.keys(p.columns[0].scores);
      const tile = (k, v, s2) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s2}</div></div>`;
      pane.innerHTML = `<div class="stat-row">
          ${tile('Columns', fmt(p.length), `from ${fmt(p.depth)} sequences`)}
          ${tile('Information', p.information.toFixed(1), 'bits in total')}
          ${tile('Best possible score', p.maxScore.toFixed(1), 'bits above background')}
        </div>
        <div class="section-h">Consensus</div><div class="dotbracket">${esc(p.consensus)}</div>
        <div class="section-h">Scores by column (bits above background)</div>
        <div style="overflow-x:auto"><table class="grid"><thead><tr><th>Column</th>${letters.map(l => `<th>${l}</th>`).join('')}<th>Best</th><th>Information</th></tr></thead><tbody>
        ${p.columns.map((c, i) => `<tr><td class="num">${i + 1}</td>${letters.map(l => `<td class="num" style="color:${c.scores[l] > 0.5 ? 'var(--good)' : c.scores[l] < -1 ? 'var(--faint)' : 'inherit'}">${c.scores[l].toFixed(2)}</td>`).join('')}<td><span class="chip"><i style="background:${Views.resColor(c.bestLetter, p.protein)}"></i>${c.bestLetter}</span></td><td class="num">${c.information.toFixed(2)}</td></tr>`).join('')}
        </tbody></table></div>`;
    },
    'Repeats': (d, pane) => {
      const seq = Bio.ungap(d.seq);
      let opts = { minUnit: 2, maxUnit: 40, minTotal: 16, minArm: 10, maxSpacer: 100, dispersedWord: 24 };
      const draw = () => {
        const r = Bio.findRepeats(seq, opts);
        const row = (cells) => `<tr>${cells.map(c => `<td${typeof c === 'number' ? ' class="num"' : ''}>${typeof c === 'number' ? fmt(c) : c}</td>`).join('')}</tr>`;
        const mono = t => `<span style="font-family:var(--font-mono)">${esc(t)}</span>`;
        const tile = (k, v, sub) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${sub}</div></div>`;
        $('#rpOut', pane).innerHTML = `<div class="stat-row">
            ${tile('Tandem arrays', fmt(r.tandem.length), 'can slip during replication')}
            ${tile('Inverted pairs', fmt(r.inverted.length), 'can fold into a hairpin')}
            ${tile('Dispersed copies', fmt(r.dispersed.length), 'make assembly ambiguous')}
          </div>
          <div class="section-h">Tandem arrays</div>
          <div style="overflow-x:auto"><table class="grid"><thead><tr><th>Position</th><th>Unit</th><th>Unit length</th><th>Copies</th><th>Total span</th></tr></thead><tbody>
            ${r.tandem.map(x => row([`${fmt(x.start + 1)}–${fmt(x.end)}`, mono(x.unit.length > 30 ? x.unit.slice(0, 29) + '…' : x.unit), x.unitLength, Math.round(x.copies * 10) / 10, x.end - x.start])).join('') || '<tr><td colspan="5" class="note">None at these settings.</td></tr>'}
          </tbody></table></div>
          <div class="section-h">Inverted pairs</div>
          <div style="overflow-x:auto"><table class="grid"><thead><tr><th>Position</th><th>Arm</th><th>Arm length</th><th>Spacer</th></tr></thead><tbody>
            ${r.inverted.map(x => row([`${fmt(x.start + 1)}–${fmt(x.end)}`, mono(x.arm.length > 30 ? x.arm.slice(0, 29) + '…' : x.arm), x.armLength, x.spacer])).join('') || '<tr><td colspan="4" class="note">None at these settings.</td></tr>'}
          </tbody></table></div>
          <div class="section-h">Dispersed copies</div>
          <div style="overflow-x:auto"><table class="grid"><thead><tr><th>First copy</th><th>Second copy</th><th>Length</th><th>Apart</th></tr></thead><tbody>
            ${r.dispersed.map(x => row([`${fmt(x.start + 1)}–${fmt(x.end)}`, `${fmt(x.copyStart + 1)}–${fmt(x.copyEnd)}`, x.length, x.copyStart - x.start])).join('') || '<tr><td colspan="4" class="note">None at these settings.</td></tr>'}
          </tbody></table></div>
          <div class="grid-tools" style="margin-top:14px"><button class="btn" type="button" id="rpAnn">Annotate all</button></div>`;
        $('#rpAnn', pane).onclick = () => {
          Store.checkpoint('Annotate repeats');
          d.annotations = (d.annotations || []).filter(a => a.type !== 'repeat_region');
          r.tandem.forEach(x => d.annotations.push({ name: `(${x.unit.length > 12 ? x.unit.slice(0, 11) + '…' : x.unit})×${Math.round(x.copies * 10) / 10}`, type: 'repeat_region', start: x.start, end: x.end, strand: 0, color: '#9a7bf0' }));
          r.inverted.forEach(x => d.annotations.push({ name: `inverted ${x.armLength} bp`, type: 'repeat_region', start: x.start, end: x.end, strand: 0, color: '#4fb0bf' }));
          r.dispersed.forEach((x, i) => { d.annotations.push({ name: `repeat ${i + 1}a`, type: 'repeat_region', start: x.start, end: x.end, strand: 0, color: '#ef9a4c' }); d.annotations.push({ name: `repeat ${i + 1}b`, type: 'repeat_region', start: x.copyStart, end: x.copyEnd, strand: 0, color: '#ef9a4c' }); });
          Store.touch(d); Store.commit(); App.viewer?.invalidate(); App.renderTable();
          toast(`Annotated ${r.tandem.length + r.inverted.length + r.dispersed.length * 2} repeat features`);
        };
      };
      pane.innerHTML = `<div class="grid-tools">
          <label class="fld check"><span>Shortest tandem span</span><input type="number" id="rpTotal" value="16" min="6" style="width:80px"></label>
          <label class="fld check"><span>Shortest inverted arm</span><input type="number" id="rpArm" value="10" min="6" style="width:80px"></label>
          <label class="fld check"><span>Dispersed word</span><input type="number" id="rpWord" value="24" min="12" style="width:80px"></label>
          <button class="btn" type="button" id="rpGo">Search</button>
        </div><div id="rpOut"></div>`;
      $('#rpGo', pane).onclick = () => {
        opts = { ...opts, minTotal: +$('#rpTotal', pane).value || 16, minArm: +$('#rpArm', pane).value || 10, dispersedWord: +$('#rpWord', pane).value || 24 };
        draw();
      };
      draw();
    },
    'Fold': (d, pane) => {
      const seq = Bio.ungap(d.seq), L = seq.length;
      const sel = App.viewer?.selectionInfo?.();
      let from = sel && sel.ungapped >= 6 ? sel.u0 : 0;
      let to = sel && sel.ungapped >= 6 ? sel.u1 : Math.min(L, 400);
      const draw = () => {
        const a = Math.max(0, Math.min(L - 6, (+$('#fdFrom', pane).value || 1) - 1));
        const b = Math.max(a + 6, Math.min(L, +$('#fdTo', pane).value || L));
        const method = $('#fdMethod', pane).value;
        let fold;
        try { fold = method === 'energy' ? Bio.foldEnergy(seq.slice(a, b)) : Bio.foldNucleic(seq.slice(a, b), { minLoop: +$('#fdLoop', pane).value }); }
        catch (e) { $('#fdOut', pane).innerHTML = `<p class="note" style="color:var(--bad)">${esc(e.message)}</p>`; return; }
        const tile = (k, v, s) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
        const longest = fold.hairpins.slice().sort((x, y) => (y.end - y.start) - (x.end - x.start))[0];
        $('#fdOut', pane).innerHTML = `<div class="stat-row">
            ${tile('Region', `${fmt(a + 1)}–${fmt(b)}`, `${fmt(b - a)} bases`)}
            ${tile('Base pairs', fmt(fold.pairCount), `${Math.round(fold.paired * 100)}% of bases paired`)}
            ${tile('Hairpins', fmt(fold.hairpins.length), longest ? `longest stem closes at ${fmt(a + longest.start + 1)}` : 'none')}
            ${fold.method === 'energy'
              ? tile('Free energy', fold.energy.toFixed(1), 'kcal/mol at 37 °C')
              : tile('Pairing score', fmt(fold.score), 'G·C 3, A·U 2, G·U 1')}
          </div>
          <div style="overflow-x:auto">${Views.arcSVG(fold, { width: Math.max(520, Math.min(1200, pane.clientWidth - 40)) })}</div>
          <div class="section-h">Dot-bracket</div><div class="dotbracket">${esc(fold.dotBracket)}</div>`;
      };
      pane.innerHTML = `<div class="grid-tools">
          <label class="fld check"><span>From</span><input type="number" id="fdFrom" value="${from + 1}" min="1" max="${L}" style="width:92px"></label>
          <label class="fld check"><span>To</span><input type="number" id="fdTo" value="${to}" min="1" max="${L}" style="width:92px"></label>
          <label class="fld check"><span>Method</span><select id="fdMethod"><option value="energy" selected>Free energy (≤ 420 nt)</option><option value="pairs">Maximum pairing (≤ 700 nt)</option></select></label>
          <label class="fld check"><span>Minimum loop</span><select id="fdLoop">${[3, 4, 5].map(v => `<option ${v === 3 ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <button class="btn primary" type="button" id="fdGo">Fold</button>
          <span class="note" id="fdNote"></span>
        </div><div id="fdOut"></div>`;
      const note = () => {
        const energy = $('#fdMethod', pane).value === 'energy';
        $('#fdLoop', pane).closest('label').hidden = energy;
        $('#fdNote', pane).textContent = energy
          ? 'Nearest-neighbour model: stacking, loop initiation, asymmetry and terminal penalties. Simplified against full Turner parameters, so treat the kcal/mol as an estimate.'
          : 'Maximum weighted pairing, not a free-energy minimum — read it as where the strand could fold back on itself.';
      };
      $('#fdMethod', pane).onchange = () => { note(); draw(); };
      $('#fdGo', pane).onclick = draw;
      note();
      if (to - from <= 420) draw(); else $('#fdOut', pane).innerHTML = '<p class="note">Narrow the region and press Fold.</p>';
    },
    'Structure': (d, pane) => {
      const cf = Bio.chouFasman(d.seq), n = cf.length;
      const pctOf = k => ((cf.counts[k] / n) * 100).toFixed(0) + '%';
      const tile = (k, v, s) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
      pane.innerHTML = `<div class="stat-row">
          ${tile('Helix', pctOf('H'), `${cf.counts.H} residues`)}
          ${tile('Strand', pctOf('E'), `${cf.counts.E} residues`)}
          ${tile('Turn', pctOf('T'), `${cf.counts.T} residues`)}
          ${tile('Coil', pctOf('C'), `${cf.counts.C} residues`)}
        </div>
        <div style="overflow-x:auto">${Views.ribbonSVG(cf, { width: Math.max(520, Math.min(1200, pane.clientWidth - 40)) })}</div>
        <div class="legend" style="margin:6px 0 2px"><span><i style="background:var(--bad)"></i>helix</span><span><i style="background:var(--cov)"></i>strand</span><span><i style="background:var(--good)"></i>turn</span></div>
        <div class="section-h">Propensity along the chain</div>
        <div class="grid-tools"><select id="scWhich"><option value="helix">Helix propensity</option><option value="strand">Strand propensity</option><option value="turn">Turn propensity</option></select><span class="note">Above 1.0 the residue favours that state. Chou &amp; Fasman is a propensity method from the 1970s: treat it as a first sketch, not a structure.</span></div>
        <div style="overflow-x:auto" id="scPlot"></div>
        <div class="section-h">Segments</div>
        <div style="overflow-x:auto"><table class="grid"><thead><tr><th>Type</th><th>From</th><th>To</th><th>Length</th><th>Sequence</th></tr></thead><tbody>
          ${cf.segments.map(g => `<tr><td><span class="chip"><i style="background:var(--${g.type === 'H' ? 'bad' : g.type === 'E' ? 'cov' : 'good'})"></i>${g.type === 'H' ? 'Helix' : g.type === 'E' ? 'Strand' : 'Turn'}</span></td><td class="num">${fmt(g.start + 1)}</td><td class="num">${fmt(g.end)}</td><td class="num">${fmt(g.end - g.start)}</td><td style="font-family:var(--font-mono)">${esc(Bio.ungap(d.seq).slice(g.start, g.end))}</td></tr>`).join('') || '<tr><td colspan="5" class="note">No helix, strand or turn reaches the minimum length.</td></tr>'}
        </tbody></table></div>
        <div class="grid-tools" style="margin-top:12px"><button class="btn" type="button" id="scAnn">Annotate these segments</button></div>`;
      const plot = () => {
        const which = $('#scWhich', pane).value;
        $('#scPlot', pane).innerHTML = Views.profileSVG(cf.profile[which], { label: which + ' propensity', zero: 1, width: Math.max(460, Math.min(1100, pane.clientWidth - 40)) });
      };
      $('#scWhich', pane).onchange = plot; plot();
      $('#scAnn', pane).onclick = () => {
        Store.checkpoint('Annotate structure');
        d.annotations = (d.annotations || []).filter(a => a.type !== 'SecStr');
        cf.segments.forEach(g => d.annotations.push({ name: g.type === 'H' ? 'helix' : g.type === 'E' ? 'strand' : 'turn', type: 'SecStr', start: g.start, end: g.end, strand: 0, color: g.type === 'H' ? '#cf3b2f' : g.type === 'E' ? '#5b86c9' : '#3f9d58' }));
        Store.touch(d); Store.commit(); App.viewer?.invalidate(); App.renderTable();
        toast(`Annotated ${cf.segments.length} segments`);
      };
    },
    'Variants': (d, pane) => {
      const ref = d.rows.find(r => r.ref) || d.rows[0];
      const refUngapped = Bio.ungap(ref.seq);
      // column -> 0-based position in the ungapped reference
      const posOf = (() => {
        const map = new Int32Array(d.ncols).fill(-1);
        let k = 0;
        for (let c = 0; c < d.ncols; c++) {
          const i = c - ref.start;
          map[c] = k;
          if (i >= 0 && i < ref.seq.length && ref.seq[i] !== '-' && ref.seq[i] !== ' ') k++;
        }
        return map;
      })();
      let minFreq = 0.2, minDepth = 2, hideSingletons = true;
      const draw = () => {
        let list = Bio.callVariants(d.rows, d.ncols, ref, { minFreq, minDepth });
        if (hideSingletons) list = list.filter(v => v.count > 1);
        const body = list.map(v => {
          const pos = posOf[v.col];
          const ann = (ref.annotations || []).find(a => (a.type === 'CDS' || a.type === 'gene') && pos >= a.start && pos < a.end);
          const eff = v.type === 'substitution' ? Bio.codingEffect(refUngapped, ann, pos, v.alt, d.geneticCode || 1) : null;
          const tone = eff ? (eff.nonsense ? 'var(--bad)' : eff.synonymous ? 'var(--muted)' : 'var(--warn)') : 'inherit';
          return `<tr data-col="${v.col}">
            <td class="num">${fmt(pos + 1)}</td>
            <td style="font-family:var(--font-mono)">${esc(v.ref)} → <b style="color:${Views.resColor(v.alt === '-' ? 'N' : v.alt, false)}">${esc(v.alt)}</b></td>
            <td>${v.type}</td>
            <td class="num">${fmt(v.count)} / ${fmt(v.depth)}</td>
            <td class="num">${(v.freq * 100).toFixed(0)}%</td>
            <td><span class="bar" style="width:${Math.max(2, v.freq * 110)}px"></span></td>
            <td>${ann ? esc(ann.name) : '<span class="note">intergenic</span>'}</td>
            <td style="color:${tone}">${eff ? `${esc(eff.label)}${eff.synonymous ? ' (silent)' : eff.nonsense ? ' (stop gained)' : ''}` : '–'}</td>
          </tr>`;
        }).join('');
        $('#vTable', pane).innerHTML = body || `<tr><td colspan="8" class="note">No read disagrees with ${esc(ref.name)} at these thresholds. Every covered column matches the reference.</td></tr>`;
        const nonSyn = list.filter(v => { const p = posOf[v.col]; const a = (ref.annotations || []).find(x => (x.type === 'CDS' || x.type === 'gene') && p >= x.start && p < x.end); const e = v.type === 'substitution' ? Bio.codingEffect(refUngapped, a, p, v.alt, d.geneticCode || 1) : null; return e && !e.synonymous; }).length;
        $('#vCount', pane).textContent = `${list.length} variant${list.length === 1 ? '' : 's'}${nonSyn ? `, ${nonSyn} changing a residue` : ''}`;
        $('#vSave', pane).disabled = !list.length;
        pane._variants = list.map(v => ({ ...v, pos: posOf[v.col] }));
      };
      pane.innerHTML = `<div class="grid-tools">
          <label class="fld check"><span>Minimum frequency</span><select id="vFreq">${[0.05, 0.1, 0.2, 0.3, 0.5].map(f => `<option value="${f}" ${f === 0.2 ? 'selected' : ''}>${f * 100}%</option>`).join('')}</select></label>
          <label class="fld check"><span>Minimum depth</span><select id="vDepth">${[1, 2, 3, 5, 10].map(n => `<option value="${n}" ${n === 2 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <label class="fld check"><input type="checkbox" id="vSingle" checked><span>Hide single-read calls</span></label>
          <span class="note" id="vCount"></span><span style="flex:1"></span>
          <button class="btn" type="button" id="vSave">Annotate on the reference</button>
        </div>
        <div style="overflow-x:auto"><table class="grid"><thead><tr><th>Reference position</th><th>Change</th><th>Type</th><th>Reads</th><th>Frequency</th><th></th><th>Feature</th><th>Effect</th></tr></thead><tbody id="vTable"></tbody></table></div>
        <p class="note">Double-click a row to jump to that column in the contig. Depth counts only reads that cover the column.</p>`;
      $('#vFreq', pane).onchange = e => { minFreq = +e.target.value; draw(); };
      $('#vDepth', pane).onchange = e => { minDepth = +e.target.value; draw(); };
      $('#vSingle', pane).onchange = e => { hideSingletons = e.target.checked; draw(); };
      $('#vSave', pane).onclick = () => {
        Store.checkpoint('Annotate variants');
        ref.annotations = (ref.annotations || []).filter(a => a.type !== 'variation');
        pane._variants.forEach(v => ref.annotations.push({ name: `${v.ref}${v.pos + 1}${v.alt}`, type: 'variation', start: v.pos, end: v.pos + 1, strand: 0, color: '#d6336c', qualifiers: { note: `${v.count}/${v.depth} reads (${Math.round(v.freq * 100)}%)` } }));
        Store.touch(d); Store.commit(); App.viewer?.invalidate(); toast(`Annotated ${pane._variants.length} variants on ${ref.name}`);
      };
      pane.addEventListener('dblclick', e => {
        const tr = e.target.closest('tr[data-col]'); if (!tr) return;
        const col = +tr.dataset.col;
        S.tabs[typeKey(d)] = 'Contig View'; renderViewer();
        setTimeout(() => App.viewer?.selectRange(-1, col, col + 1), 40);
      });
      draw();
    },
    'Properties': (d, pane) => {
      const p = Bio.proteinProps(d.seq);
      const tile = (k, v, s) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
      const comp = Bio.composition(d.seq, true);
      pane.innerHTML = `<div class="stat-row">
          ${tile('Length', fmt(p.length), 'residues')}
          ${tile('Weight', (p.weight / 1000).toFixed(2), 'kDa')}
          ${tile('Isoelectric point', p.pI.toFixed(2), `net charge ${p.chargeAt7 >= 0 ? '+' : ''}${p.chargeAt7.toFixed(2)} at pH 7`)}
          ${tile('GRAVY', p.gravy.toFixed(3), p.gravy > 0 ? 'overall hydrophobic' : 'overall hydrophilic')}
          ${tile('Aliphatic index', p.aliphatic.toFixed(1), 'thermostability proxy')}
          ${tile('Aromaticity', (p.aromaticity * 100).toFixed(1) + '%', 'F + W + Y')}
        </div>
        <div class="section-h">Extinction coefficient at 280 nm</div>
        <dl class="info-grid">
          <dt>Cysteines reduced</dt><dd>${fmt(p.extinctionReduced)} M⁻¹ cm⁻¹ · A<sub>280</sub> of a 1 g/L solution = ${(p.extinctionReduced / p.weight).toFixed(3)}</dd>
          <dt>Cystines formed</dt><dd>${fmt(p.extinctionCystine)} M⁻¹ cm⁻¹ · A<sub>280</sub> of a 1 g/L solution = ${(p.extinctionCystine / p.weight).toFixed(3)}</dd>
        </dl>
        <div class="section-h">Hydropathy — Kyte &amp; Doolittle, window <span id="kdWin">9</span></div>
        <div class="grid-tools"><input type="range" id="kdRange" min="3" max="31" step="2" value="9" aria-label="Hydropathy window"><span class="note">Peaks above zero mark candidate membrane-spanning or buried stretches.</span></div>
        <div style="overflow-x:auto" id="kdPlot"></div>
        <div class="section-h">Net charge against pH</div>
        <div style="overflow-x:auto">${Views.profileSVG(Bio.chargeCurve(d.seq).map(x => x[1]), { label: 'charge (pH 0 → 14)', height: 180, width: Math.max(460, Math.min(880, pane.clientWidth - 40)) })}</div>
        <div class="section-h">Residue composition</div>
        <div style="overflow-x:auto"><table class="grid"><thead><tr><th>Residue</th><th>Count</th><th>Fraction</th><th style="width:220px"></th></tr></thead><tbody>
          ${comp.rows.map(r => `<tr><td><span class="chip"><i style="background:${Views.resColor(r.res, true)}"></i>${esc(r.res)}</span></td><td class="num">${fmt(r.n)}</td><td class="num">${(r.pct * 100).toFixed(1)}%</td><td><span class="bar" style="width:${Math.max(2, r.pct / comp.rows[0].pct * 200)}px"></span></td></tr>`).join('')}
        </tbody></table></div>`;
      const plot = () => {
        const w = +$('#kdRange', pane).value;
        $('#kdWin', pane).textContent = w;
        $('#kdPlot', pane).innerHTML = Views.profileSVG(Array.from(Bio.hydropathy(d.seq, w)), { label: 'hydropathy', width: Math.max(460, Math.min(1000, pane.clientWidth - 40)) });
      };
      $('#kdRange', pane).addEventListener('input', plot); plot();
    },
    'Composition': (d, pane) => {
      const protein = d.molType === 'Protein';
      const comp = Bio.composition(d.seq, protein);
      const seq = Bio.ungap(d.seq);
      const tile = (k, v, s) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
      let head = `<div class="stat-row">${tile('Length', fmt(comp.length), protein ? 'residues' : 'bases')}`;
      if (!protein) {
        const gc = Bio.gc(seq), at = 1 - gc;
        head += tile('GC content', (gc * 100).toFixed(1) + '%', `AT ${(at * 100).toFixed(1)}%`) + tile('Weight', (Bio.molWeight(seq, d.molType) / 1000).toFixed(1), 'kDa, single strand');
        const ambiguous = seq.replace(/[ACGTU]/g, '').length;
        head += tile('Ambiguous', fmt(ambiguous), ambiguous ? ((ambiguous / comp.length) * 100).toFixed(2) + '% of the sequence' : 'none');
      }
      head += '</div>';
      pane.innerHTML = head + `<div class="section-h">${protein ? 'Residue' : 'Base'} composition</div>
        <div style="overflow-x:auto"><table class="grid"><thead><tr><th>${protein ? 'Residue' : 'Base'}</th><th>Count</th><th>Fraction</th><th style="width:220px"></th></tr></thead><tbody>
        ${comp.rows.map(r => `<tr><td><span class="chip"><i style="background:${Views.resColor(r.res, protein)}"></i>${esc(r.res)}</span></td><td class="num">${fmt(r.n)}</td><td class="num">${(r.pct * 100).toFixed(2)}%</td><td><span class="bar" style="width:${Math.max(2, r.pct / comp.rows[0].pct * 200)}px"></span></td></tr>`).join('')}
        </tbody></table></div>` + (protein ? '' : `
        <div class="section-h">Codon usage</div>
        <div class="grid-tools"><label class="fld check"><span>Reading frame</span><select id="cuFrame"><option value="0">1</option><option value="1">2</option><option value="2">3</option></select></label><span class="note">RSCU above 1 marks a codon used more often than its synonyms would be by chance.</span></div>
        <div id="cuTable" style="overflow-x:auto"></div>`);
      if (!protein) {
        const draw = () => {
          const u = Bio.codonUsage(seq, +$('#cuFrame', pane).value, d.geneticCode || 1);
          const groups = {};
          u.rows.forEach(r => { (groups[r.aa] = groups[r.aa] || []).push(r); });
          $('#cuTable', pane).innerHTML = `<table class="grid"><thead><tr><th>Amino acid</th><th>Codon</th><th>Count</th><th>/1000</th><th>Fraction</th><th>RSCU</th></tr></thead><tbody>${
            Object.keys(groups).sort().map(aa => groups[aa].map((r, i) => `<tr><td>${i ? '' : `<span class="chip"><i style="background:${Views.resColor(aa, true)}"></i>${aa === '*' ? 'Stop' : aa}</span>`}</td><td style="font-family:var(--font-mono)">${r.codon}</td><td class="num">${fmt(r.count)}</td><td class="num">${r.per1000.toFixed(1)}</td><td class="num">${(r.fraction * 100).toFixed(1)}%</td><td class="num" style="color:${r.rscu > 1.2 ? 'var(--good)' : r.rscu < 0.6 ? 'var(--bad)' : 'inherit'}">${r.rscu.toFixed(2)}</td></tr>`).join('')).join('')
          }</tbody></table><p class="note">${fmt(u.total)} codons read in this frame with the ${esc(Bio.codeName(d.geneticCode))} table.</p>`;
        };
        $('#cuFrame', pane).addEventListener('change', draw); draw();
      }
    },
    'Sequence Logo': (d, pane) => {
      const protein = d.molType === 'Protein';
      const rows = d.subtype === 'contig' ? d.rows.filter(r => !r.ref) : d.rows;
      const span = 120;
      let from = 0;
      const draw = () => {
        const to = Math.min(d.ncols, from + span);
        $('#lgPlot', pane).innerHTML = Views.logoSVG(rows, d.ncols, protein, { from, to });
        $('#lgPos', pane).textContent = `${fmt(from + 1)} – ${fmt(to)} of ${fmt(d.ncols)}`;
        $('#lgPrev', pane).disabled = from <= 0;
        $('#lgNext', pane).disabled = to >= d.ncols;
      };
      pane.innerHTML = `<div class="grid-tools">
          <button class="btn" type="button" id="lgPrev">←</button><button class="btn" type="button" id="lgNext">→</button>
          <span class="note" id="lgPos"></span><span style="flex:1"></span>
          <span class="note">Letter height is information content: ${protein ? 'up to 4.32' : 'up to 2'} bits per column, corrected for ${rows.length} sequences.</span>
        </div><div style="overflow-x:auto" id="lgPlot"></div>`;
      $('#lgPrev', pane).onclick = () => { from = Math.max(0, from - span); draw(); };
      $('#lgNext', pane).onclick = () => { from = Math.min(Math.max(0, d.ncols - span), from + span); draw(); };
      draw();
    },
    'Annotations': (d, pane) => {
      const rows = d.type === 'sequence' ? [{ name: d.name, annotations: d.annotations || [], ri: 0 }] : d.rows.map((r, i) => ({ name: r.name, annotations: r.annotations || [], ri: i })).filter(r => r.annotations.length);
      const all = rows.flatMap(r => r.annotations.map((a, ai) => ({ ...a, track: r.name, ri: r.ri, ai, orig: a })));
      const types = [...new Set(all.map(a => a.type))];
      let filt = '', typ = '', sortK = 'start', dir = 1;
      const draw = () => {
        let list = all.filter(a => (!typ || a.type === typ) && (!filt || (a.name + ' ' + a.type).toLowerCase().includes(filt)));
        list.sort((a, b) => { const x = sortK === 'len' ? a.end - a.start : a[sortK], y = sortK === 'len' ? b.end - b.start : b[sortK]; return (x < y ? -1 : x > y ? 1 : 0) * dir; });
        $('.ann-body', pane).innerHTML = list.length ? list.map(a => `<tr data-ri="${a.ri}" data-ai="${a.ai}"><td><span class="chip"><i style="background:${Views.annColor(a)}"></i>${esc(a.name)}</span></td><td>${esc(a.type)}</td><td class="num">${fmt(a.start + 1)}</td><td class="num">${fmt(a.end)}</td><td class="num">${fmt(a.end - a.start)}</td><td>${a.strand < 0 ? '← reverse' : a.strand > 0 ? '→ forward' : 'none'}</td>${rows.length > 1 || d.type !== 'sequence' ? `<td>${esc(a.track)}</td>` : ''}</tr>`).join('') : `<tr><td colspan="7" style="color:var(--muted)">No annotations${all.length ? ' match the filter' : '. Select a region in the sequence view and use Add Annotation, or run Annotate & Predict → Find ORFs.'}</td></tr>`;
        $('.ann-count', pane).textContent = `${list.length} of ${all.length}`;
      };
      pane.innerHTML = `<div class="grid-tools"><input type="search" placeholder="Filter annotations" class="ann-f" aria-label="Filter annotations"><select class="ann-t" aria-label="Annotation type"><option value="">All types</option>${types.map(t => `<option>${esc(t)}</option>`).join('')}</select><span class="note ann-count"></span><span style="flex:1"></span>${d.type === 'sequence' ? '<button class="btn" type="button" data-act="addAnnotation">Add…</button><button class="btn" type="button" data-act="exportAnnCsv">Export CSV</button>' : ''}</div>
        <div style="overflow-x:auto"><table class="grid"><thead><tr><th data-s="name">Name</th><th data-s="type">Type</th><th data-s="start">Minimum</th><th data-s="end">Maximum</th><th data-s="len">Length</th><th data-s="strand">Direction</th>${rows.length > 1 || d.type !== 'sequence' ? '<th data-s="track">Track</th>' : ''}</tr></thead><tbody class="ann-body"></tbody></table></div>`;
      $('.ann-f', pane).oninput = e => { filt = e.target.value.toLowerCase(); draw(); };
      $('.ann-t', pane).onchange = e => { typ = e.target.value; draw(); };
      pane.addEventListener('click', e => {
        const a = e.target.closest('[data-act]'); if (a) { if (a.dataset.act === 'exportAnnCsv') { const csv = 'Name,Type,Minimum,Maximum,Length,Direction\n' + all.map(x => [x.name, x.type, x.start + 1, x.end, x.end - x.start, x.strand < 0 ? 'reverse' : 'forward'].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'); showText('Annotations (CSV)', csv, d.name + '_annotations.csv'); } else run(a.dataset.act); return; }
        const th = e.target.closest('th[data-s]'); if (th) { const k = th.dataset.s; dir = sortK === k ? -dir : 1; sortK = k; draw(); }
      });
      pane.addEventListener('dblclick', e => {
        const tr = e.target.closest('tr[data-ai]'); if (!tr) return; const ri = +tr.dataset.ri, ai = +tr.dataset.ai;
        S.tabs[typeKey(d)] = tabsFor(d).find(t => /View$/.test(t) && t !== 'Text View'); renderViewer();
        setTimeout(() => { const r = viewer?.m.rows[ri]; const ann = r?.annotations[ai]; if (ann) viewer.selectAnnotation({ row: r, a: ann, ri }); viewer?.scrollToCol(viewer.sel.c0, true); }, 40);
      });
      draw();
    },
    'Restriction Sites': (d, pane) => {
      const sites = Bio.findSites(d.seq, d.topology === 'circular'); const by = {};
      sites.forEach(s => { (by[s.enzyme] = by[s.enzyme] || []).push(s); });
      const ens = Bio.ENZYMES.map(e => ({ ...e, hits: by[e.name] || [] }));
      const row = e => `<tr><td>${e.name}</td><td style="font-family:var(--font-mono)">${e.site.slice(0, e.cut)}^${e.site.slice(e.cut)}</td><td class="num">${e.hits.length}</td><td>${e.hits.slice(0, 12).map(h => fmt(h.cut)).join(', ')}${e.hits.length > 12 ? ' …' : ''}</td></tr>`;
      pane.innerHTML = `<div class="section-h">Unique cutters (${ens.filter(e => e.hits.length === 1).length})</div><p class="note">Cut positions are after the given base, on the top strand. ${d.topology === 'circular' ? 'Circular sequence: sites spanning the origin are included.' : ''}</p>
      <div style="overflow-x:auto"><table class="grid"><thead><tr><th>Enzyme</th><th>Site</th><th>Cuts</th><th>Positions</th></tr></thead><tbody>${ens.filter(e => e.hits.length === 1).map(row).join('')}</tbody></table></div>
      <div class="section-h">Two or more cuts</div><div style="overflow-x:auto"><table class="grid"><tbody>${ens.filter(e => e.hits.length > 1).sort((a, b) => a.hits.length - b.hits.length).map(row).join('')}</tbody></table></div>
      <div class="section-h">Non-cutters</div><p>${ens.filter(e => !e.hits.length).map(e => e.name).join(', ') || 'None'}</p>
      <div class="grid-tools" style="margin-top:12px"><button class="btn primary" type="button" data-act="digest">Digest &amp; run virtual gel…</button><button class="btn" type="button" data-act="findSites">Annotate sites…</button></div>`;
      pane.addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a) run(a.dataset.act); });
    },
    'Text View': (d, pane) => {
      const fmts = d.type === 'sequence' ? ['GenBank', 'FASTA'] : d.type === 'tree' ? ['Newick'] : ['FASTA'];
      let f = S.textFmt && fmts.includes(S.textFmt) ? S.textFmt : fmts[0];
      const txt = () => f === 'GenBank' ? Bio.toGenBank(d) : f === 'Newick' ? d.newick : d.type === 'sequence' ? Bio.toFasta(d.name, d.seq, d.description) : (d.rows || d.seqs).map(r => '>' + r.name.replace(/\s+/g, '_') + '\n' + Bio.wrap(d.type === 'alignment' ? ('-'.repeat(r.start) + r.seq).padEnd(d.ncols, '-').replace(/ /g, '-') : r.seq) + '\n').join('');
      const draw = () => { const t = txt(); pane.innerHTML = `<div class="grid-tools">${fmts.map(x => `<button class="btn${x === f ? ' primary' : ''}" type="button" data-f="${x}">${x}</button>`).join('')}<span style="flex:1"></span><button class="btn" type="button" data-copy>Copy</button></div><pre class="textview">${esc(t.length > 400000 ? t.slice(0, 400000) + '\n… (truncated, use Export for the full text)' : t)}</pre>`; };
      pane.addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { f = S.textFmt = b.dataset.f; draw(); } if (e.target.closest('[data-copy]')) copyText(txt()); });
      draw();
    },
    'Info': (d, pane) => {
      const s = Store.stats(d);
      const extra = [];
      if (d.type === 'sequence' && d.molType !== 'Protein') { extra.push(['Molecular weight', `${(Bio.molWeight(d.seq, d.molType) / 1000).toFixed(2)} kDa (ssDNA)`]); if (s.length <= 60) extra.push(['Tm (nearest neighbour)', Bio.tm(d.seq).toFixed(1) + ' °C']); }
      if (d.molType === 'Protein') extra.push(['Molecular weight', (Bio.molWeight(d.seq, 'Protein') / 1000).toFixed(2) + ' kDa']);
      if (d.readDirection) extra.push(['Read direction', d.readDirection]);
      pane.innerHTML = `<dl class="info-grid">
        <dt>Name</dt><dd><input type="text" id="info-name" value="${esc(d.name)}"></dd>
        <dt>Description</dt><dd><input type="text" id="info-desc" value="${esc(d.description || '')}"></dd>
        <dt>Organism</dt><dd><input type="text" id="info-org" value="${esc(d.organism || '')}"></dd>
        <dt>Document type</dt><dd>${esc(kindName(d))}</dd>
        <dt>Folder</dt><dd>${esc(Store.folderPath(d.folderId))}</dd>
        ${s.length ? `<dt>Length</dt><dd>${fmt(s.length)}${d.type === 'alignment' ? ' columns' : d.molType === 'Protein' ? ' aa' : ' bp'}</dd>` : ''}
        ${s.gc != null ? `<dt>GC content</dt><dd>${pct(s.gc)}</dd>` : ''}
        ${d.type !== 'sequence' ? `<dt>Sequences</dt><dd>${fmt(s.n)}</dd>` : ''}
        ${s.pairwise != null ? `<dt>Pairwise identity</dt><dd>${pct(s.pairwise)}</dd><dt>Identical sites</dt><dd>${pct(s.identical)}</dd>` : ''}
        ${extra.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}
        <dt>Created</dt><dd>${new Date(d.created).toLocaleString()}</dd><dt>Modified</dt><dd>${new Date(d.modified).toLocaleString()}</dd>
        <dt>Notes</dt><dd><textarea id="info-notes" rows="5" placeholder="Lab notes, primer IDs, sequencing order…">${esc(d.notes || '')}</textarea></dd>
      </dl>`;
      const bind = (id, key) => { $(id, pane).addEventListener('change', e => { Store.checkpoint('Edit ' + key); d[key] = e.target.value.trim(); Store.touch(d); Store.commit(); renderTable(); toast('Saved'); }); };
      bind('#info-name', 'name'); bind('#info-desc', 'description'); bind('#info-org', 'organism'); bind('#info-notes', 'notes');
    },
    'Lengths Graph': (d, pane) => { const items = (d.rows || d.seqs).map(r => ({ name: r.name, length: Bio.ungap(r.seq).length })); pane.innerHTML = `<div class="section-h">Ungapped sequence lengths</div><div style="overflow-x:auto">${Views.lengthsSVG(items)}</div>`; },
    'Distances': (d, pane) => {
      const rows = d.rows.filter(r => !r.ref || d.subtype !== 'contig'); if (rows.length > 40) { pane.innerHTML = '<p class="note">Distance matrix is shown for alignments of up to 40 sequences.</p>'; return; }
      const full = rows.map(r => ({ ...r, seq: (' '.repeat(r.start) + r.seq).padEnd(d.ncols, ' ') }));
      const D = Bio.distanceMatrix(full, 'p');
      pane.innerHTML = `<div class="section-h">Percent identity (pairwise, gaps excluded)</div><div style="overflow-x:auto"><table class="grid heat"><thead><tr><th></th>${rows.map((r, i) => `<th title="${esc(r.name)}">${i + 1}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr><th style="text-align:left">${i + 1}. ${esc(r.name)}</th>${rows.map((_, j) => { const v = i === j ? 1 : 1 - D[i][j]; return `<td style="background:color-mix(in srgb, var(--accent) ${Math.round(Math.max(0, (v - 0.6) / 0.4) * 70)}%, var(--bg))">${(v * 100).toFixed(1)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
    },
    'Tree View': (d, pane) => {
      const tips = Bio.leaves(Bio.parseNewick(d.newick)).map(l => l.name);
      const hasSupport = /\)\d/.test(d.newick);
      const reshape = fn => { Store.checkpoint('Reshape tree'); d.newick = Bio.toNewick(fn(Bio.parseNewick(d.newick))); Store.touch(d); Store.commit(); draw(); };
      const draw = () => {
        pane.innerHTML = `<div class="grid-tools">
            <label class="fld check"><span>Layout</span><select id="trLayout"><option value="rect" ${S.treeLayout !== 'radial' ? 'selected' : ''}>Rectangular</option><option value="radial" ${S.treeLayout === 'radial' ? 'selected' : ''}>Radial</option></select></label>
            <label class="fld check"><input type="checkbox" id="trBl" ${S.treeLengths ? 'checked' : ''}><span>Branch lengths</span></label>
            ${hasSupport ? `<label class="fld check"><input type="checkbox" id="trSup" ${S.treeSupport !== false ? 'checked' : ''}><span>Support values</span></label>` : ''}
            <span class="vt-sep"></span>
            <button class="btn" type="button" id="trLad">Ladderize</button>
            <button class="btn" type="button" id="trMid">Midpoint root</button>
            <label class="fld check"><span>Outgroup</span><select id="trOut"><option value="">—</option>${tips.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>
            <span style="flex:1"></span><span class="note">${esc(d.method || '')}${hasSupport ? ' · support from bootstrap replicates' : ''}</span>
          </div><div style="overflow-x:auto">${S.treeLayout === 'radial'
            ? Views.radialTreeSVG(d.newick, { lengths: S.treeLengths, support: hasSupport && S.treeSupport !== false, size: Math.max(420, Math.min(780, pane.clientWidth - 60)) })
            : Views.treeSVG(d.newick, { lengths: S.treeLengths, support: hasSupport && S.treeSupport !== false, width: Math.max(560, Math.min(1100, pane.clientWidth - 40)) })}</div>`;
        $('#trLayout', pane).onchange = e => { S.treeLayout = e.target.value; App.savePrefs(); draw(); };
        $('#trBl', pane).onchange = e => { S.treeLengths = e.target.checked; draw(); };
        if (hasSupport) $('#trSup', pane).onchange = e => { S.treeSupport = e.target.checked; draw(); };
        $('#trLad', pane).onclick = () => reshape(t => Bio.ladderize(t));
        $('#trMid', pane).onclick = () => reshape(t => Bio.rerootTree(t, 'midpoint'));
        $('#trOut', pane).onchange = e => { if (e.target.value) reshape(t => Bio.rerootTree(t, 'outgroup', e.target.value)); };
      };
      draw();
    },
    'Virtual Gel': (d, pane) => {
      pane.innerHTML = `<div class="section-h">${esc(d.name)}</div><p class="note">${d.enzymes ? 'Enzymes: ' + esc(d.enzymes.join(', ')) + '. ' : ''}1% agarose, log-linear migration. Hover a band for its size.</p><div style="overflow-x:auto">${Views.gelSVG(d.lanes)}</div>
      <div class="section-h">Fragments</div><div style="overflow-x:auto"><table class="grid"><thead><tr><th>Lane</th><th>Fragments (bp)</th></tr></thead><tbody>${d.lanes.map(l => `<tr><td>${esc(l.name)}</td><td>${l.sizes.slice().sort((a, b) => b - a).map(fmt).join(', ')}</td></tr>`).join('')}</tbody></table></div>`;
    },
    _searchHits: (d, pane) => {
      pane.innerHTML = `<div class="section-h">${esc(d.description)}</div><div style="overflow-x:auto"><table class="grid"><thead><tr><th>Target</th><th>Score</th><th>% Identity</th><th>Alignment length</th><th>Query coverage</th><th>Strand</th><th>Target range</th></tr></thead><tbody>${d.hits.map((h, i) => `<tr data-i="${i}"><td>${esc(h.name)}</td><td class="num">${fmt(Math.round(h.score))}</td><td class="num">${(h.identity * 100).toFixed(1)}%</td><td class="num">${fmt(h.alignLength)}</td><td class="num">${(h.coverage * 100).toFixed(0)}%</td><td>${h.strand > 0 ? 'Plus/Plus' : 'Plus/Minus'}</td><td>${fmt(h.tStart + 1)}–${fmt(h.tEnd)}</td></tr>`).join('') || '<tr><td colspan="7">No hits found.</td></tr>'}</tbody></table></div><p class="note">Double-click a hit to open the target with the matching region selected.</p><div class="section-h">Alignment of best hit</div><pre class="textview">${d.hits[0] ? esc(prettyPair(d.hits[0])) : '–'}</pre>`;
      pane.addEventListener('dblclick', e => { const tr = e.target.closest('tr[data-i]'); if (!tr) return; const h = d.hits[+tr.dataset.i]; const t = Store.doc(h.docId); if (!t) return toast('That document no longer exists', true); S.folderId = t.folderId; select([t.id]); setTimeout(() => { if (viewer) { const r = viewer.m.rows[h.rowIndex || 0]; const cm = viewer.colMap(r); viewer.selectRange(h.rowIndex || 0, cm[h.tStart], (cm[h.tEnd - 1] ?? cm[h.tStart]) + 1); } }, 60); renderTree(); });
    },
  };
  function pairBlocks(h) {
    const q = h.querySeq || '', m = h.midline || '', s2 = h.hitSeq || '';
    let o = '', qn = h.queryFrom || 1, sn = h.hitFrom || 1;
    for (let i = 0; i < q.length; i += 60) {
      const qa = q.slice(i, i + 60), sa = s2.slice(i, i + 60);
      o += `Query  ${String(qn).padStart(7)}  ${qa}\n`;
      o += `                ${m.slice(i, i + 60)}\n`;
      o += `Sbjct  ${String(sn).padStart(7)}  ${sa}\n\n`;
      qn += qa.replace(/-/g, '').length; sn += sa.replace(/-/g, '').length;
    }
    return o || '(no alignment text in the result)';
  }
  function prettyPair(h) { let o = ''; for (let i = 0; i < h.alA.length; i += 60) { const a = h.alA.slice(i, i + 60), b = h.alB.slice(i, i + 60); o += 'Query  ' + a + '\n       ' + [...a].map((c, k) => (c === b[k] ? '|' : ' ')).join('') + '\nTarget ' + b + '\n\n'; } return o; }

  // ================= annotation dialog =================
  const ANN_TYPES = ['CDS', 'gene', 'misc_feature', 'promoter', 'terminator', 'rep_origin', 'primer_bind', 'RBS', 'mRNA', 'exon', 'intron', 'ORF', 'motif', 'restriction_site', 'regulatory', 'polyA_signal', 'sig_peptide', 'misc_binding'];
  const SWATCH = ['', '#f2cf4a', '#63b86a', '#4fb3bf', '#f29a4a', '#e8558a', '#9775fa', '#4a86e8', '#b3bcc6'];
  function editAnnotationDlg(row, a, isNew) {
    const d = curDoc(); if (!d) return;
    let color = a.color || '';
    const dlg = dialog({
      title: isNew ? 'Add Annotation' : 'Edit Annotation',
      body: F.row(F.text('name', 'Name', a.name), F.select('type', 'Type', [...new Set([a.type, ...ANN_TYPES])], a.type)) + F.row(F.num('start', 'Start (1-based)', a.start + 1, { min: 1 }), F.num('end', 'End', a.end, { min: 1 }), F.select('strand', 'Direction', [['1', 'Forward →'], ['-1', 'Reverse ←'], ['0', 'None']], String(a.strand ?? 1))) +
        `<div class="fld"><span>Colour</span><div class="swatches">${SWATCH.map(c => `<button type="button" data-c="${c}" class="${c === color ? 'on' : ''}" style="background:${c || 'linear-gradient(135deg,var(--panel) 45%,var(--bad) 50%,var(--panel) 55%)'}" title="${c ? c : 'Automatic by type'}"></button>`).join('')}</div></div>` + F.area('note', 'Note', a.qualifiers?.note || ''),
      buttons: [...(isNew ? [] : [{ label: 'Delete', danger: true, action: () => { Store.checkpoint('Delete annotation'); row.annotations.splice(row.annotations.indexOf(a), 1); if (row !== d) syncRowAnn(d, row); Store.touch(d); Store.commit(); viewer?.invalidate(); renderViewer(true); } }]), { label: 'Cancel' }, {
        label: isNew ? 'Add' : 'Save', primary: true, action: api => {
          const v = api.vals(); const len = Bio.ungap(row.seq).length;
          const s = Math.max(1, Math.min(len, v.start || 1)) - 1, e = Math.max(s + 1, Math.min(len, v.end || len));
          Store.checkpoint(isNew ? 'Add annotation' : 'Edit annotation');
          const upd = { name: v.name || v.type, type: v.type, start: s, end: e, strand: +v.strand, color: color || undefined, qualifiers: { ...(a.qualifiers || {}), note: v.note || undefined } };
          if (isNew) { row.annotations = row.annotations || []; row.annotations.push(upd); } else Object.assign(a, upd);
          if (d.type === 'sequence') d.annotations = row.annotations;
          Store.touch(d); Store.commit(); viewer?.invalidate(); renderViewer(true); toast(isNew ? `Added ${upd.name}` : 'Annotation updated');
        },
      }],
    });
    dlg.form.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { color = b.dataset.c; $$('[data-c]', dlg.form).forEach(x => x.classList.toggle('on', x === b)); } });
  }
  function syncRowAnn() { /* rows are edited in place */ }

  // ================= splitters & layout =================
  function bindSplitters() {
    const apply = () => { if (S.layout.sources) $('#sources').style.width = S.layout.sources + 'px'; if (S.layout.docs) $('#docPane').style.height = S.layout.docs + 'px'; };
    apply();
    $$('.splitter').forEach(sp => sp.addEventListener('mousedown', e => {
      e.preventDefault(); const kind = sp.dataset.split; const x0 = e.clientX, y0 = e.clientY;
      const w0 = $('#sources').offsetWidth, h0 = $('#docPane').offsetHeight;
      const mv = ev => { if (kind === 'sources') { S.layout.sources = Math.max(150, Math.min(480, w0 + ev.clientX - x0)); } else { S.layout.docs = Math.max(70, Math.min(innerHeight - 220, h0 + ev.clientY - y0)); } apply(); };
      const up = () => { sp.classList.remove('dragging'); document.body.style.cursor = ''; window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); savePrefs(); };
      sp.classList.add('dragging'); document.body.style.cursor = kind === 'sources' ? 'col-resize' : 'row-resize';
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    }));
  }

  // ================= keyboard =================
  function bindKeys() {
    document.addEventListener('keydown', e => {
      if ($('#modalRoot .backdrop')) return;
      if (e.key === 'Escape' && openMenu) { closeMenus(); return; }
      const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
      const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
      const map = [
        [mod && e.altKey && k === 'n', 'newSequence'], [mod && e.shiftKey && k === 'n', 'newFolder'], [mod && !e.shiftKey && k === 'o', 'importFile'], [mod && !e.shiftKey && k === 's', 'save'], [mod && e.shiftKey && k === 's', 'saveAs'],
        [mod && !e.shiftKey && k === 'z', 'undo'], [mod && (k === 'y' || (e.shiftKey && k === 'z')), 'redo'], [mod && k === 'f', 'find'], [e.key === 'F3' && !e.shiftKey, 'findNext'], [e.key === 'F3' && e.shiftKey, 'findPrev'],
        [mod && k === 'g', 'gotoBase'], [mod && k === 'd', 'nextAnnotation'], [mod && k === 'r' && !e.shiftKey, 'markRead'], [mod && k === 'u', 'markUnread'], [mod && (k === '=' || k === '+'), 'zoomIn'], [mod && k === '-', 'zoomOut'], [mod && k === '0', 'zoomFit'],
        [e.altKey && e.key === 'ArrowLeft', 'back'], [e.altKey && e.key === 'ArrowRight', 'forward'], [mod && e.shiftKey && k === 'l', 'toggleDark'], [mod && e.shiftKey && k === 'b', 'backup'], [mod && e.altKey && k === 'g', 'gotoBase'],
      ];
      if (!typing) map.push([e.key === 'Delete' && !e.shiftKey && !S.view.editing && document.activeElement !== viewer?.sc, 'deleteDocs'], [e.key === 'Delete' && e.shiftKey, 'eraseDocs'], [mod && k === 'c', 'copy'], [mod && k === 'x', 'cut'], [mod && k === 'a', 'selectAll'], [e.key === '?' , 'shortcuts']);
      for (const [cond, id] of map) if (cond) { const c = cmds[id]; if (typing && !['save', 'undo', 'redo', 'find', 'importFile'].includes(id)) return; if (id === 'copy' && window.getSelection()?.toString()) return; e.preventDefault(); if (!c.enabled || c.enabled()) run(id); return; }
    });
    document.addEventListener('paste', e => {
      if (/INPUT|TEXTAREA/.test(e.target.tagName) || $('#modalRoot .backdrop')) return;
      const t = e.clipboardData?.getData('text'); if (!t) return;
      if (S.clipboardDocs && t === S.clipboardDocs.text) { e.preventDefault(); pasteDocs(); return; }
      e.preventDefault(); importText(t, 'Pasted sequence', S.pasteRC);
      S.pasteRC = false;
    });
    // drop files anywhere
    document.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
    document.addEventListener('drop', e => { if (!e.dataTransfer.files?.length) return; e.preventDefault(); importFiles([...e.dataTransfer.files]); });
  }
  function pasteDocs() { const ids = S.clipboardDocs.ids; Store.checkpoint('Paste documents'); const out = []; ids.forEach(id => { const d = Store.doc(id); if (!d) return; const c = JSON.parse(JSON.stringify(d)); delete c.id; c.name = d.name + (S.clipboardDocs.cut ? '' : ' copy'); out.push(c); if (S.clipboardDocs.cut) Store.removeDocs([id], true); }); addDocs(out); toast(`Pasted ${out.length} document${out.length > 1 ? 's' : ''}`); if (S.clipboardDocs.cut) S.clipboardDocs = null; }

  // ================= import =================
  function importText(text, name = 'Imported', rc = false) {
    const res = Bio.detectAndParse(text, name);
    if (res.kind === 'newick') { addDocs([{ type: 'tree', name: name.replace(/\.[^.]+$/, ''), newick: text.trim(), method: 'Imported' }]); toast('Imported tree'); return 1; }
    const recs = (res.records || []).filter(r => r.seq && r.seq.length);
    if (!recs.length) { toast('No sequences found. Supported: FASTA, GenBank, FASTQ, Newick, or plain sequence text.', true); return 0; }
    Store.checkpoint('Import');
    const docs = recs.map(r => ({ type: 'sequence', name: r.name, description: r.description || '', organism: r.organism || '', seq: rc && r.molType !== 'Protein' ? Bio.revcomp(r.seq) : r.seq, molType: r.molType, topology: r.topology || 'linear', annotations: rc ? [] : (r.annotations || []), ...(res.kind === 'fastq' ? { readDirection: 'forward', quality: r.quality } : {}) }));
    addDocs(docs);
    toast(`Imported ${docs.length} sequence${docs.length > 1 ? 's' : ''} (${res.kind === 'raw' ? 'plain text' : res.kind.toUpperCase()})`);
    return docs.length;
  }
  async function importFiles(files) {
    let n = 0;
    for (const f of files) {
      const text = await f.text();
      if (/\.json$/i.test(f.name)) { try { const data = JSON.parse(text); if (data.folders && data.docs) { await restoreFrom(data); continue; } } catch (e) { toast(`${f.name}: not a valid backup`, true); continue; } }
      if (/\.(ab1|abi)$/i.test(f.name)) {
        try {
          const t = Bio.parseAB1(await f.arrayBuffer());
          Store.checkpoint('Import chromatogram');
          const trim = Bio.trimByQuality(t.quality, 20, 10);
          addDocs([{
            type: 'sequence', name: t.name || f.name.replace(/\.[^.]+$/, ''), seq: t.seq, molType: 'DNA', topology: 'linear',
            annotations: [], readDirection: 'forward',
            description: ['Chromatogram', t.instrument, t.runDate].filter(Boolean).join(' · '),
            trace: { seq: t.seq, quality: t.quality, peaks: t.peaks, traces: t.traces, order: t.order },
            traceTrim: trim.end - trim.start >= 20 && (trim.start || trim.end < t.seq.length) ? trim : undefined,
          }]);
          n++;
        } catch (e) { toast(`${f.name}: ${e.message}`, true); }
        continue;
      }
      if (/\.scf$/i.test(f.name)) { toast(`${f.name}: SCF traces are not read yet — export .ab1 or FASTQ from your sequencer software.`, true); continue; }
      n += importText(text, f.name);
    }
    return n;
  }
  async function restoreFrom(data) {
    if (!(await confirmDlg('Restore backup', `Replace the current database with this backup (${data.docs.length} documents)? The current state can be brought back with Undo.`, 'Restore', true))) return;
    Store.checkpoint('Restore backup'); delete data.app; delete data.exported; Store.replaceAll(data); Store.commit('reload'); openFolder('local'); toast('Backup restored');
  }

  function updateDbInfo() { $('#dbInfo').textContent = `${fmt(Store.db.docs.filter(d => d.folderId !== 'trash').length)} documents · ${Store.persistent ? 'saved in this browser' : 'not saved (storage blocked)'}`; }

  // ================= commands =================
  function cmd(id, label, fn, o = {}) { cmds[id] = { label, run: fn, ...o }; }
  function run(id) { const c = cmds[id]; if (!c) return; if (c.enabled && !c.enabled()) return; try { const r = c.run(); if (r?.catch) r.catch(e => { console.error(e); toast(e.message, true); }); } catch (e) { console.error(e); toast(e.message || String(e), true); } }

  // workflows are defined in actions.js
  const WORKFLOWS = [];
  function runWorkflow(w) { w.run(); }

  // A BLAST subject comes back as an accession; where it is fetched from depends on which
  // database was searched, since EBI prefixes ids with the database they came from.
  async function importBlastHit(doc, hit) {
    const id = String(hit.id || '').replace(/^[A-Za-z_]+:/, '').trim();
    if (!id) { toast('That hit carries no accession to fetch.', true); return; }
    const protein = /uniprot|swissprot|trembl|pan_proteomes|^sp$|^tr$/i.test(doc.database || '');
    await busy(`Fetching ${id}`, async () => {
      try {
        if (protein) {
          const e = await Online.uniprotEntry(id);
          if (!e.sequence) throw new Error(`UniProt has no sequence for ${id}.`);
          Store.checkpoint('Import BLAST hit');
          addDocs([{ type: 'sequence', name: e.id || e.accession, seq: e.sequence, molType: 'Protein', topology: 'linear', annotations: e.features, organism: e.organism, description: `${e.name} · UniProt ${e.accession}`, notes: e.function, pdb: e.pdb.slice(0, 40) }]);
        } else {
          const text = await Online.ncbiFetch([id], 'nuccore');
          importText(text, id);
        }
      } catch (err) {
        if (err && err.offline) toast(err.message, true);
        else toast(`${id}: ${err.message}`, true);
      }
    });
  }

  async function init() {
    setTheme(S.theme); Views.refreshColors();
    buildMenubar(); buildToolbar(); bindTree(); bindTable(); bindViewerChrome(); bindSplitters(); bindKeys();
    $('#themeBtn').onclick = () => setTheme(S.theme === 'system' ? 'light' : S.theme === 'light' ? 'dark' : 'system');
    $('#newFolderBtn').onclick = () => run('newFolder');
    $('#fileInput').addEventListener('change', async e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) await importFiles(files); });
    if (innerWidth < 760) document.body.classList.add('hide-options');
    Store.on((type) => { if (type === 'reload') { afterChange(); } if (type === 'saved' || type === 'load') updateDbInfo(); });
    await Store.load();
    const first = Store.db.folders.find(f => f.name === 'Assemblies') || Store.folder('local');
    S.folderId = first.id; const contig = Store.docsIn(first.id)[0];
    S.sel = contig ? [contig.id] : [];
    renderTree(); renderTable(); renderViewer(); refreshToolbar(); pushHistory(); updateDbInfo();
    window.addEventListener('resize', () => { viewer?.resize(); });
  }

  return {
    $, $$, S, F, cmds, cmd, run, toast, status, busy, dialog, confirmDlg, showText, copyText, download, contextMenu, importBlastHit, selDocs, curDoc, curSeqDoc, seqRecords, select, openFolder, afterChange, addDocs,
    targetFolder, renderTree, renderTable, renderViewer, refreshToolbar, editAnnotationDlg, editSequence, importText, importFiles, restoreFrom, goHistory, setTheme, savePrefs, pasteDocs, renameDocInline, renameFolderInline, deleteFolder,
    get viewer() { return viewer; }, get mapView() { return mapView; }, WORKFLOWS, runWorkflow, embedded, kindName, typeKey, tabsFor, init, DEFAULT_VIEW, DEFAULT_ALIGN,
  };
})();
