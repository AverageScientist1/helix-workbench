/* Helix Workbench — canvas viewers */
'use strict';
const Views = (() => {
  let C = {};
  function refreshColors() {
    const cs = getComputedStyle(document.documentElement), g = n => cs.getPropertyValue(n).trim();
    C = {};
    ['bg', 'panel', 'panel-2', 'fg', 'muted', 'faint', 'line', 'line-strong', 'accent', 'accent-weak', 'sel', 'sel-line', 'cov', 'cov-line', 'read', 'caret', 'find', 'good', 'warn', 'bad', 'fwd', 'rev', 'ref-bg',
      'nt-a', 'nt-c', 'nt-g', 'nt-t', 'nt-n', 'nt-gap', 'aa-hyd', 'aa-pol', 'aa-pos', 'aa-neg', 'aa-spec', 'aa-stop',
      'ann-cds', 'ann-gene', 'ann-promoter', 'ann-origin', 'ann-misc', 'ann-primer', 'ann-orf', 'ann-site', 'ann-other', 'ann-text', 'font-mono', 'font-ui'].forEach(k => { C[k] = g('--' + k); });
  }
  const NT = { A: 'nt-a', C: 'nt-c', G: 'nt-g', T: 'nt-t', U: 'nt-t' };
  const AAC = {}; 'AVLIMFWC'.split('').forEach(a => AAC[a] = 'aa-hyd'); 'STNQY'.split('').forEach(a => AAC[a] = 'aa-pol'); 'KRH'.split('').forEach(a => AAC[a] = 'aa-pos'); 'DE'.split('').forEach(a => AAC[a] = 'aa-neg'); 'GP'.split('').forEach(a => AAC[a] = 'aa-spec'); AAC['*'] = 'aa-stop';
  function resColor(ch, protein) { const u = ch.toUpperCase(); return C[(protein ? AAC[u] : NT[u]) || 'nt-n']; }
  function annColor(a) {
    if (a.color) return a.color;
    const t = (a.type || '').toLowerCase();
    if (t === 'cds') return C['ann-cds']; if (t === 'gene') return C['ann-gene']; if (t.includes('promoter')) return C['ann-promoter'];
    if (t.includes('origin') || t === 'rep_origin') return C['ann-origin']; if (t.includes('primer')) return C['ann-primer'];
    if (t === 'orf') return C['ann-orf']; if (t.includes('restriction') || t === 'motif') return C['ann-site'];
    if (t.includes('misc')) return C['ann-misc']; return C['ann-other'];
  }
  function alpha(hex, a) {
    if (!hex) return `rgba(128,128,128,${a})`;
    if (hex.startsWith('#')) { let h = hex.slice(1); if (h.length === 3) h = h.split('').map(x => x + x).join(''); const n = parseInt(h, 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
    return hex;
  }
  function niceStep(minPx, px) { const raw = minPx / px; const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw)))); for (const m of [1, 2, 5, 10]) if (p * m >= raw) return Math.max(1, p * m); return p * 10; }
  function packLanes(anns, toCols) {
    const lanes = [], out = [];
    const sorted = anns.map((a, i) => ({ a, i, ...toCols(a) })).sort((x, y) => x.c0 - y.c0 || (y.c1 - y.c0) - (x.c1 - x.c0));
    for (const it of sorted) { let l = 0; while (lanes[l] != null && lanes[l] > it.c0 - 2) l++; lanes[l] = it.c1; out.push({ ...it, lane: l }); }
    return { items: out, n: lanes.length };
  }
  const fmt = n => n.toLocaleString('en-US');
  const reduceMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const ELL = '\u2026';
  function fitText(ctx, text, max) {
    text = String(text ?? ''); if (ctx.measureText(text).width <= max) return text;
    let lo = 0, hi = text.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(text.slice(0, mid) + ELL).width <= max) lo = mid; else hi = mid - 1; }
    return lo ? text.slice(0, lo) + ELL : '';
  }

  // ================= Sequence / alignment viewer =================
  class SeqViewer {
    constructor(host, hooks) {
      this.host = host; this.hooks = hooks;
      host.innerHTML = '<div class="sv"><canvas class="sv-overview" aria-label="Overview"></canvas><div class="sv-stage"><canvas class="sv-canvas"></canvas><div class="sv-scroller" tabindex="0" aria-label="Sequence viewer"><div class="sv-spacer"></div></div></div><div class="sv-tip" hidden></div></div>';
      this.ov = host.querySelector('.sv-overview'); this.cv = host.querySelector('.sv-canvas');
      this.sc = host.querySelector('.sv-scroller'); this.sp = host.querySelector('.sv-spacer'); this.tip = host.querySelector('.sv-tip');
      this.px = 1; this.sel = null; this.matches = []; this.matchIdx = -1; this.hitAnns = []; this.layout = [];
      this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.sc);
      this.sc.addEventListener('scroll', () => this.queue());
      this.bindMouse();
    }
    destroy() { cancelAnimationFrame(this.zoomRaf); cancelAnimationFrame(this._raf); this.ro.disconnect(); }
    get o() { return this.hooks.prefs(); }
    setDoc(doc, keep) {
      const prevDoc = this.doc; this.doc = doc;
      const m = { kind: 'single', rows: [], ncols: 0, refIndex: -1 };
      if (doc.type === 'sequence') { m.rows = [{ name: doc.name, start: 0, seq: doc.seq, annotations: doc.annotations || [], strand: 1 }]; m.ncols = doc.seq.length; m.mol = doc.molType; }
      else if (doc.type === 'alignment') { m.kind = doc.subtype === 'contig' ? 'contig' : 'msa'; m.rows = doc.rows; m.ncols = doc.ncols; m.refIndex = doc.rows.findIndex(r => r.ref); m.mol = doc.molType; }
      else if (doc.type === 'list') { m.kind = 'list'; m.rows = doc.seqs.map(s => ({ ...s, start: 0, annotations: s.annotations || [] })); m.ncols = Math.max(1, ...doc.seqs.map(s => s.seq.length)); m.mol = doc.seqs[0]?.molType; }
      m.protein = m.mol === 'Protein';
      m.rows.forEach(r => { delete r._cm; delete r._lanes; });
      if (m.kind === 'contig' || m.kind === 'msa') {
        const sub = m.kind === 'contig' ? m.rows.filter(r => !r.ref) : m.rows;
        m.cons = Bio.consensus(sub, m.ncols);
      }
      this.m = m;
      if (!keep || prevDoc?.id !== doc.id) { this.sel = null; this.matches = []; this.fitted = false; }
      this.resize(!keep || prevDoc?.id !== doc.id);
    }
    // ---- row coordinate helpers ----
    colMap(r) { // ungapped index -> column
      if (r._cm) return r._cm;
      const s = r.seq, cm = []; for (let k = 0; k < s.length; k++) if (s[k] !== '-' && s[k] !== ' ') cm.push(r.start + k);
      Object.defineProperty(r, '_cm', { value: cm, enumerable: false, configurable: true }); return cm;
    }
    ungappedAt(r, col) { const cm = this.colMap(r); let lo = 0, hi = cm.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (cm[mid] < col) lo = mid + 1; else hi = mid; } return lo; }
    annCols(r, a) { const cm = this.colMap(r); const c0 = cm[Math.min(a.start, cm.length - 1)] ?? 0; const c1 = (cm[Math.min(a.end - 1, cm.length - 1)] ?? c0) + 1; return { c0, c1 }; }
    lanesFor(r) { if (!r._lanes) Object.defineProperty(r, '_lanes', { value: packLanes(r.annotations || [], a => this.annCols(r, a)), enumerable: false, configurable: true }); return r._lanes; }
    invalidate() { this.m.rows.forEach(r => { delete r._cm; delete r._lanes; }); }

    // ---- geometry ----
    get rowH() { return this.px >= 7 ? 18 : 15; }
    get wrap() { return this.o.wrap && this.m.kind === 'single'; }
    get labelW() { return this.wrap ? 64 : (this.m.kind === 'single' ? 120 : 230); }
    zoomBounds() { const w = Math.max(50, this.sc.clientWidth - this.labelW - 24); return { min: Math.min(10, w / Math.max(1, this.m.ncols)), max: 18 }; }
    // Zooming keeps the column under `anchorX` pinned. Button zooms glide so the eye can
    // follow the scale change; wheel zoom stays instant because the wheel already paces it.
    setZoom(px, anchorX, glide) {
      const { min, max } = this.zoomBounds();
      const to = Math.max(min, Math.min(max, px)), from = this.px;
      const ax = anchorX ?? (this.sc.clientWidth - this.labelW) / 2;
      const col = (this.sc.scrollLeft + ax) / from;
      cancelAnimationFrame(this.zoomRaf);
      const apply = v => {
        this.px = v; this.layoutSize();
        if (!this.wrap) this.sc.scrollLeft = Math.max(0, col * v - ax);
        this.draw(); this.hooks.onZoom?.(this.zoomPct());
      };
      if (!glide || reduceMotion() || Math.abs(to - from) < 0.01) return apply(to);
      const t0 = performance.now(), ms = 190;
      const tick = now => {
        const k = Math.min(1, (now - t0) / ms);
        apply(from + (to - from) * (1 - Math.pow(1 - k, 3)));
        if (k < 1) this.zoomRaf = requestAnimationFrame(tick);
      };
      this.zoomRaf = requestAnimationFrame(tick);
    }
    zoomPct() { return Math.round(this.px / 10 * 100); }
    zoomIn() { this.setZoom(this.px * 1.6, null, true); } zoomOut() { this.setZoom(this.px / 1.6, null, true); }
    zoomFit() { this.setZoom(this.zoomBounds().min, null, true); } zoomBases() { this.setZoom(11, null, true); }
    tracks() {
      const o = this.o, m = this.m, rh = this.rowH, fixed = [], body = [];
      if (m.kind === 'single') {
        const r = m.rows[0];
        fixed.push({ t: 'ruler', h: 26 });
        if (o.graphs && !m.protein) body.push({ t: 'gc', h: 30 });
        body.push({ t: 'row', row: r, ri: 0, h: rh + 2 });
        if (o.complement && !m.protein) body.push({ t: 'comp', row: r, h: rh });
        if (o.translation && !m.protein) for (const f of (o.frames === 'all' ? [0, 1, 2] : [+o.frames || 0])) body.push({ t: 'trans', row: r, frame: f, h: rh });
        if (o.annotations) { const L = this.lanesFor(r); for (let l = 0; l < L.n; l++) body.push({ t: 'ann', row: r, lane: l, h: 18 }); }
      } else {
        fixed.push({ t: 'ruler', h: 26 });
        if (m.cons && o.consensus) fixed.push({ t: 'cons', h: rh + 2 });
        if (m.cons && o.graphs) { if (m.kind === 'contig') fixed.push({ t: 'cov', h: 36 }); else fixed.push({ t: 'ident', h: 14 }); }
        m.rows.forEach((r, i) => {
          const dest = r.ref ? fixed : body;
          dest.push({ t: 'row', row: r, ri: i, h: rh });
          if (o.annotations && (r.annotations || []).length && (r.ref || m.kind !== 'contig')) { const L = this.lanesFor(r); for (let l = 0; l < L.n; l++) dest.push({ t: 'ann', row: r, ri: i, lane: l, h: 17 }); }
          if (r.ref) dest.push({ t: 'sep', h: 6 });
        });
      }
      return { fixed, body };
    }
    layoutSize() {
      const T = this.tracks(); this.T = T;
      const W = this.sc.clientWidth, H = this.sc.clientHeight;
      if (this.wrap) {
        const avail = Math.max(10, W - this.labelW - 20);
        let bpl = Math.max(10, Math.floor(avail / this.px)); if (bpl > 20) bpl -= bpl % 10;
        this.bpl = bpl;
        const per = [...T.fixed, ...T.body].reduce((s, t) => s + t.h, 0) + 14;
        this.blockH = per; this.lines = Math.ceil(this.m.ncols / bpl);
        this.sp.style.width = '1px'; this.sp.style.height = this.lines * per + 20 + 'px';
      } else {
        this.fixedH = T.fixed.reduce((s, t) => s + t.h, 0); this.bodyH = T.body.reduce((s, t) => s + t.h, 0);
        this.sp.style.width = this.labelW + Math.ceil(this.m.ncols * this.px) + 40 + 'px';
        this.sp.style.height = this.fixedH + this.bodyH + 24 + 'px';
      }
    }
    resize(refit) {
      if (!this.m) return;
      const dpr = window.devicePixelRatio || 1, W = this.sc.clientWidth, H = this.sc.clientHeight;
      this.cv.width = Math.max(1, W * dpr); this.cv.height = Math.max(1, H * dpr); this.cv.style.width = W + 'px'; this.cv.style.height = H + 'px';
      const ow = this.ov.clientWidth; this.ov.width = Math.max(1, ow * dpr); this.ov.height = 30 * dpr;
      if (refit || !this.fitted) {
        if (!W) return;
        this.fitted = true;
        this.px = this.m.kind === 'single' && this.o.wrap ? 11 : (this.m.ncols < 400 ? 11 : this.zoomBounds().min);
        this.sc.scrollLeft = 0; this.sc.scrollTop = 0;
        this.hooks.onZoom?.(this.zoomPct());
      }
      const b = this.zoomBounds(); if (this.px < b.min) this.px = b.min;
      this.layoutSize(); this.draw();
    }
    queue() { if (this._raf) return; this._raf = requestAnimationFrame(() => { this._raf = 0; this.draw(); }); }

    // ---- drawing ----
    draw() {
      if (!this.m || !this.cv.width) return;
      const ctx = this.cv.getContext('2d'), dpr = window.devicePixelRatio || 1;
      const W = this.sc.clientWidth, H = this.sc.clientHeight;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
      this.hitAnns = []; this.layout = [];
      const LW = this.labelW, px = this.px;
      if (this.wrap) {
        const st = this.sc.scrollTop, bpl = this.bpl;
        const first = Math.floor(st / this.blockH), last = Math.min(this.lines - 1, Math.floor((st + H) / this.blockH));
        for (let li = first; li <= last; li++) {
          const s = li * bpl, e = Math.min(this.m.ncols, s + bpl);
          let y = li * this.blockH - st + 4;
          const line = { s, e, c0: s, c1: e, xOf: c => LW + (c - s) * px };
          for (const t of [...this.T.fixed, ...this.T.body]) { if (y + t.h > 0 && y < H) this.drawTrack(ctx, t, y, line, true); this.layout.push({ y, h: t.h, t, line }); y += t.h; }
        }
        ctx.fillStyle = C.line; ctx.fillRect(LW - 6, 0, 1, H);
      } else {
        const sl = this.sc.scrollLeft, st = this.sc.scrollTop;
        const c0 = Math.max(0, Math.floor(sl / px)), c1 = Math.min(this.m.ncols, Math.ceil((sl + W - LW) / px) + 1);
        const line = { s: 0, e: this.m.ncols, c0, c1, xOf: c => LW + c * px - sl };
        ctx.save(); ctx.beginPath(); ctx.rect(0, this.fixedH, W, H - this.fixedH); ctx.clip();
        let y = this.fixedH - st;
        for (const t of this.T.body) { if (y + t.h > this.fixedH - 2 && y < H) this.drawTrack(ctx, t, y, line); this.layout.push({ y, h: t.h, t, line }); y += t.h; }
        ctx.restore();
        ctx.fillStyle = this.m.refIndex >= 0 ? C['ref-bg'] : C.bg; ctx.fillRect(0, 0, W, this.fixedH);
        y = 0; for (const t of this.T.fixed) { this.drawTrack(ctx, t, y, line); this.layout.push({ y, h: t.h, t, line, fixed: true }); y += t.h; }
        ctx.fillStyle = C['line-strong']; ctx.fillRect(0, this.fixedH - 1, W, 1);
        ctx.fillStyle = C.line; ctx.fillRect(LW - 1, 0, 1, H);
      }
      this.drawOverview();
    }
    labelArea(ctx, y, h, fill) { ctx.fillStyle = fill || C.panel; ctx.fillRect(0, y, this.labelW - 1, h); }
    clipContent(ctx, y, h) { ctx.save(); ctx.beginPath(); ctx.rect(this.labelW, y, this.sc.clientWidth - this.labelW, h); ctx.clip(); }
    drawTrack(ctx, t, y, line, wrapMode) {
      const px = this.px, m = this.m, LW = this.labelW, W = this.sc.clientWidth;
      ctx.font = `11px ${C['font-ui']}`; ctx.textBaseline = 'middle';
      const label = (txt, color, x = 8) => { ctx.fillStyle = color || C.muted; ctx.textAlign = 'left'; ctx.fillText(txt, x, y + t.h / 2); };
      switch (t.t) {
        case 'ruler': {
          if (!wrapMode) { this.labelArea(ctx, y, t.h); label(m.kind === 'single' ? '' : 'Position'); }
          this.clipContent(ctx, y, t.h);
          const step = niceStep(70, px), sub = step >= 10 ? step / (step % 5 === 0 && step >= 50 ? 5 : 2) : step;
          ctx.fillStyle = C.faint;
          const startT = Math.floor(line.c0 / sub) * sub;
          for (let c = Math.max(sub, startT); c <= line.c1; c += sub) { const x = line.xOf(c - 1) + px / 2; ctx.fillRect(Math.round(x), y + t.h - 6, 1, 5); }
          ctx.fillStyle = C.muted; ctx.textAlign = 'center'; ctx.font = `10.5px ${C['font-ui']}`;
          for (let c = Math.max(step, Math.ceil((line.c0 + 1) / step) * step); c <= Math.min(line.c1, line.e); c += step) { const x = line.xOf(c - 1) + px / 2; ctx.fillRect(Math.round(x), y + t.h - 10, 1, 9); ctx.fillText(fmt(c), x, y + 9); }
          if (wrapMode) { ctx.restore(); return; }
          ctx.restore(); ctx.fillStyle = C.line; ctx.fillRect(LW, y + t.h - 1, W - LW, 1); return;
        }
        case 'sep': return;
        case 'gc': {
          if (!wrapMode) { this.labelArea(ctx, y, t.h); label('GC content'); }
          const r = m.rows[0], s = r.seq, win = Math.max(20, Math.min(200, Math.round(s.length / 100)));
          this.clipContent(ctx, y, t.h);
          ctx.strokeStyle = C.accent; ctx.lineWidth = 1.2; ctx.beginPath();
          const stepC = Math.max(1, Math.floor(1 / px));
          for (let c = line.c0; c < line.c1; c += stepC) { const a = Math.max(0, c - win / 2), b = Math.min(s.length, a + win); const g = Bio.gc(s.slice(a, b)); const x = line.xOf(c) + px / 2, yy = y + t.h - 3 - g * (t.h - 6); c === line.c0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy); }
          ctx.stroke(); ctx.fillStyle = C.faint; ctx.fillRect(LW, y + t.h / 2, W, 1); ctx.restore(); return;
        }
        case 'cons': {
          this.labelArea(ctx, y, t.h); label('Consensus', C.fg);
          this.clipContent(ctx, y, t.h); this.drawSeqLetters(ctx, { start: 0, seq: m.cons.seq }, y + 1, t.h - 2, line, 'cons'); ctx.restore(); return;
        }
        case 'cov': {
          this.labelArea(ctx, y, t.h); label('Coverage');
          const cov = m.cons.coverage; let max = 1; for (let i = 0; i < cov.length; i++) if (cov[i] > max) max = cov[i];
          ctx.fillStyle = C.faint; ctx.textAlign = 'right'; ctx.font = `9.5px ${C['font-ui']}`; ctx.fillText(String(max), LW - 6, y + 6); ctx.fillText('0', LW - 6, y + t.h - 6);
          this.clipContent(ctx, y, t.h);
          const h = t.h - 4; ctx.fillStyle = C.cov;
          if (px >= 1) for (let c = line.c0; c < line.c1; c++) { const v = cov[c] / max * h; ctx.fillRect(line.xOf(c), y + 2 + h - v, Math.ceil(px), v); }
          else { const x0 = LW, x1 = W; for (let x = x0; x < x1; x++) { const ca = Math.floor((x - line.xOf(0)) / px), cb = Math.floor((x + 1 - line.xOf(0)) / px); let v = 0; for (let c = Math.max(0, ca); c < Math.min(cov.length, Math.max(ca + 1, cb)); c++) if (cov[c] > v) v = cov[c]; if (v) { const hh = v / max * h; ctx.fillRect(x, y + 2 + h - hh, 1, hh); } } }
          ctx.restore(); return;
        }
        case 'ident': {
          this.labelArea(ctx, y, t.h); label('Identity');
          const id = m.cons.identity; this.clipContent(ctx, y, t.h);
          const step = px >= 1 ? 1 : Math.ceil(1 / px);
          for (let c = line.c0; c < line.c1; c += step) { let v = 1; for (let k = c; k < Math.min(line.c1, c + step); k++) v = Math.min(v, id[k]); ctx.fillStyle = v >= 0.999 ? C.good : v >= 0.3 ? C.warn : C.bad; ctx.fillRect(line.xOf(c), y + 3, Math.max(1, px * step), t.h - 6); }
          ctx.restore(); return;
        }
        case 'row': {
          const r = t.row, selRow = this.sel && this.sel.r0 >= 0 && t.ri >= this.sel.r0 && t.ri <= this.sel.r1;
          if (!wrapMode) {
            this.labelArea(ctx, y, t.h, r.ref ? C['ref-bg'] : selRow ? C['accent-weak'] : C.panel);
            let x = 8;
            if (m.kind === 'contig' && !r.ref) { ctx.font = `600 8.5px ${C['font-ui']}`; ctx.fillStyle = r.strand < 0 ? C.rev : C.fwd; ctx.textAlign = 'left'; ctx.fillText(r.strand < 0 ? 'REV' : 'FWD', x, y + t.h / 2); x += 24; }
            ctx.font = `${r.ref ? '600 ' : ''}11.5px ${C['font-ui']}`; ctx.fillStyle = C.fg; ctx.textAlign = 'left';
            const maxW = LW - x - (this.o.numbers ? 46 : 8); const nm = fitText(ctx, r.name, maxW);
            ctx.fillText(nm, x, y + t.h / 2);
            if (this.o.numbers) { ctx.textAlign = 'right'; ctx.fillStyle = C.muted; ctx.font = `10px ${C['font-mono']}`; ctx.fillText(fmt(this.ungappedAt(r, line.c0) + 1), LW - 6, y + t.h / 2); }
          } else { ctx.textAlign = 'right'; ctx.fillStyle = C.muted; ctx.font = `10.5px ${C['font-mono']}`; ctx.fillText(fmt(line.s + 1), LW - 12, y + t.h / 2); }
          this.clipContent(ctx, y, t.h); this.drawSeqLetters(ctx, r, y + 1, t.h - 2, line, r.ref ? 'ref' : 'row'); this.drawMatches(ctx, t.ri ?? 0, y, t.h, line); ctx.restore(); return;
        }
        case 'comp': {
          if (!wrapMode) { this.labelArea(ctx, y, t.h); label('complement'); }
          this.clipContent(ctx, y, t.h); this.drawSeqLetters(ctx, { start: 0, seq: Bio.complement(t.row.seq) }, y, t.h - 1, line, 'comp'); ctx.restore(); return;
        }
        case 'trans': {
          if (!wrapMode) { this.labelArea(ctx, y, t.h); label('frame ' + (t.frame + 1)); }
          this.clipContent(ctx, y, t.h);
          const s = t.row.seq, f = t.frame, a0 = Math.max(f, Math.floor((line.c0 - f) / 3) * 3 + f);
          ctx.font = `${Math.min(12, px * 2.4)}px ${C['font-mono']}`; ctx.textAlign = 'center';
          for (let c = a0; c + 3 <= Math.min(s.length, line.c1 + 3); c += 3) {
            const aa = Bio.codonAA(s.substr(c, 3)), x = line.xOf(c), w = 3 * px;
            ctx.fillStyle = alpha(resColor(aa, true), aa === '*' ? 0.9 : 0.42); ctx.fillRect(x + 0.5, y + 2, Math.max(1, w - 1), t.h - 4);
            if (w >= 9) { ctx.fillStyle = aa === '*' ? '#fff' : C.fg; ctx.fillText(aa, x + w / 2, y + t.h / 2 + 0.5); }
          }
          ctx.restore(); return;
        }
        case 'ann': {
          if (!wrapMode && t.lane === 0) { this.labelArea(ctx, y, t.h, t.row.ref ? C['ref-bg'] : C.panel); if (m.kind === 'single') label('Annotations'); }
          else if (!wrapMode) this.labelArea(ctx, y, t.h, t.row.ref ? C['ref-bg'] : C.panel);
          this.clipContent(ctx, y, t.h);
          const L = this.lanesFor(t.row);
          for (const it of L.items) {
            if (it.lane !== t.lane || it.c1 <= line.c0 || it.c0 >= line.c1) continue;
            const a = it.a, x0 = line.xOf(Math.max(it.c0, line.s)), x1 = line.xOf(Math.min(it.c1, line.e));
            this.drawArrow(ctx, x0, x1, y + 2, t.h - 4, a, it.c0 >= line.s, it.c1 <= line.e);
            this.hitAnns.push({ x0, x1, y: y + 2, h: t.h - 4, row: t.row, ri: t.ri ?? 0, a, idx: it.i });
          }
          ctx.restore(); return;
        }
      }
    }
    drawArrow(ctx, x0, x1, y, h, a, hasStart, hasEnd) {
      const w = x1 - x0, col = annColor(a), head = Math.min(7, w * 0.4);
      ctx.beginPath();
      if (a.strand > 0 && hasEnd) { ctx.moveTo(x0, y); ctx.lineTo(x1 - head, y); ctx.lineTo(x1, y + h / 2); ctx.lineTo(x1 - head, y + h); ctx.lineTo(x0, y + h); }
      else if (a.strand < 0 && hasStart) { ctx.moveTo(x0 + head, y); ctx.lineTo(x1, y); ctx.lineTo(x1, y + h); ctx.lineTo(x0 + head, y + h); ctx.lineTo(x0, y + h / 2); }
      else ctx.rect(x0, y, w, h);
      ctx.closePath(); ctx.fillStyle = col; ctx.fill();
      const isSel = this.selAnn && this.selAnn.a === a; ctx.lineWidth = isSel ? 2 : 1; ctx.strokeStyle = isSel ? C.fg : alpha('#000000', 0.25); ctx.stroke();
      if (w > 24) {
        ctx.font = `10.5px ${C['font-ui']}`; ctx.fillStyle = C['ann-text']; ctx.textAlign = 'center';
        const max = w - 12; const nm = fitText(ctx, a.name || a.type, max);
        const vx0 = Math.max(x0, this.labelW), vx1 = Math.min(x1, this.sc.clientWidth); const cx = Math.max(vx0 + ctx.measureText(nm).width / 2 + 4, Math.min(vx1 - ctx.measureText(nm).width / 2 - 4, (x0 + x1) / 2));
        if (ctx.measureText(nm).width < max) ctx.fillText(nm, cx, y + h / 2 + 0.5);
      }
    }
    drawSeqLetters(ctx, r, y, h, line, mode) {
      const px = this.px, s = r.seq, prot = this.m.protein, o = this.o;
      const cons = this.m.cons?.seq, hl = o.highlight;
      const ref = this.m.refIndex >= 0 ? this.m.rows[this.m.refIndex] : null;
      const cmpTo = (mode === 'row') && hl !== 'none' && cons ? (hl === 'reference' && ref ? c => { const k = c - ref.start; return k >= 0 && k < ref.seq.length ? ref.seq[k] : null; } : c => cons[c]) : null;
      const a = Math.max(line.c0, r.start), b = Math.min(line.c1, r.start + s.length);
      if (a >= b) return;
      const mono = o.colors === 'mono';
      if (px >= 7) {
        ctx.font = `${Math.min(13, px + 1)}px ${C['font-mono']}`; ctx.textAlign = 'center';
        for (let c = a; c < b; c++) {
          const ch = s[c - r.start]; if (ch === ' ') continue;
          const x = line.xOf(c); const agree = cmpTo && cmpTo(c) === ch.toUpperCase();
          if (ch === '-') { ctx.fillStyle = C['nt-gap']; ctx.fillRect(x + 1, y + h / 2, px - 2, 1.4); continue; }
          if (!mono && !agree && mode !== 'comp') { ctx.fillStyle = alpha(resColor(ch, prot), mode === 'cons' ? 0.28 : cmpTo ? 0.85 : 0.5); ctx.fillRect(x, y, px, h); }
          ctx.fillStyle = agree ? C.muted : (cmpTo && !mono ? '#fff' : mode === 'comp' ? C.muted : C.fg);
          if (cmpTo && !agree && !mono) ctx.fillStyle = '#ffffff';
          ctx.fillText(ch, x + px / 2, y + h / 2 + 0.5);
        }
      } else {
        const mid = y + h / 2;
        // base line for span
        const x0 = line.xOf(a), x1 = line.xOf(b);
        if (mode === 'row' && this.m.kind !== 'single') { ctx.fillStyle = C.read; ctx.fillRect(x0, mid - 1.5, x1 - x0, 3); }
        const step = px >= 1 ? 1 : 1 / px;
        for (let f = a; f < b; f += step) {
          const c = Math.floor(f), ch = s[c - r.start]; if (!ch || ch === ' ') continue;
          const x = line.xOf(c), w = Math.max(1, px);
          if (cmpTo) {
            const ref_ = cmpTo(c); if (ref_ == null || ref_ === ch.toUpperCase()) continue;
            ctx.fillStyle = ch === '-' ? C.fg : resColor(ch, prot); ctx.fillRect(x, y + 1, w, h - 2);
          } else if (mode === 'row' && this.m.kind !== 'single') { /* plain read line already drawn */ if (ch === '-') { ctx.fillStyle = C.bg; ctx.fillRect(x, mid - 1.5, w, 3); } }
          else { ctx.fillStyle = ch === '-' ? C['nt-gap'] : mono ? C.read : alpha(resColor(ch, prot), mode === 'cons' ? 0.5 : 0.9); ctx.fillRect(x, y + (mode === 'cons' ? 3 : 2), w, h - (mode === 'cons' ? 6 : 4)); }
        }
      }
    }
    drawMatches(ctx, ri, y, h, line) {
      for (let i = 0; i < this.matches.length; i++) {
        const mt = this.matches[i]; if ((mt.ri ?? 0) !== ri || mt.c1 <= line.c0 || mt.c0 >= line.c1) continue;
        const x0 = line.xOf(Math.max(mt.c0, line.s)), x1 = line.xOf(Math.min(mt.c1, line.e));
        ctx.strokeStyle = C.find; ctx.lineWidth = i === this.matchIdx ? 2.5 : 1.5; ctx.strokeRect(x0 + 0.5, y + 0.5, Math.max(2, x1 - x0) - 1, h - 1);
      }
    }
    drawSelectionOverlay(ctx) { /* selection drawn after tracks */ }
    drawOverview() {
      const ctx = this.ov.getContext('2d'), dpr = window.devicePixelRatio || 1, W = this.ov.clientWidth, H = 30, m = this.m;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = C['panel-2']; ctx.fillRect(0, 0, W, H);
      const k = (W - 8) / Math.max(1, m.ncols), X = c => 4 + c * k;
      const r = m.refIndex >= 0 ? m.rows[m.refIndex] : m.rows[0];
      ctx.fillStyle = C.faint; ctx.fillRect(X(0), 7, m.ncols * k, 2);
      if (r) for (const a of r.annotations || []) { const { c0, c1 } = this.annCols(r, a); ctx.fillStyle = annColor(a); ctx.fillRect(X(c0), 4, Math.max(1, (c1 - c0) * k), 7); }
      if (m.cons && m.kind === 'contig') { const cov = m.cons.coverage; let max = 1; for (const v of cov) if (v > max) max = v; ctx.fillStyle = alpha(C.cov, 0.8); for (let x = 0; x < W - 8; x++) { const c = Math.floor(x / k); const v = cov[c] || 0; ctx.fillRect(4 + x, H - 3 - v / max * 14, 1, v / max * 14); } }
      else if (m.cons) { const id = m.cons.identity; for (let x = 0; x < W - 8; x++) { const c = Math.floor(x / k); const v = id[c] ?? 1; ctx.fillStyle = v >= 0.999 ? C.good : v >= 0.3 ? C.warn : C.bad; ctx.fillRect(4 + x, H - 12, 1, 8); } }
      else if (!m.protein && m.rows[0]) { ctx.strokeStyle = C.accent; ctx.beginPath(); const s = m.rows[0].seq, win = Math.max(1, Math.ceil(s.length / (W - 8))); for (let x = 0; x < W - 8; x++) { const g = Bio.gc(s.substr(Math.floor(x / k), win * 3)); const yy = H - 3 - g * 14; x ? ctx.lineTo(4 + x, yy) : ctx.moveTo(4, yy); } ctx.stroke(); }
      // viewport
      let v0, v1;
      if (this.wrap) { const st = this.sc.scrollTop; v0 = Math.floor(st / this.blockH) * this.bpl; v1 = Math.min(m.ncols, v0 + Math.ceil(this.sc.clientHeight / this.blockH) * this.bpl); }
      else { v0 = this.sc.scrollLeft / this.px; v1 = v0 + (this.sc.clientWidth - this.labelW) / this.px; }
      ctx.strokeStyle = C.accent; ctx.lineWidth = 1.5; ctx.fillStyle = alpha(C.accent, 0.1);
      const vx = X(Math.max(0, v0)), vw = Math.max(3, (Math.min(m.ncols, v1) - Math.max(0, v0)) * k);
      ctx.fillRect(vx, 1, vw, H - 2); ctx.strokeRect(vx + 0.5, 1.5, vw - 1, H - 3);
      if (this.sel) { ctx.fillStyle = alpha(C['sel-line'], 0.9); ctx.fillRect(X(this.sel.c0), 0, Math.max(2, (this.sel.c1 - this.sel.c0) * k), 3); }
      this.drawSel();
    }
    drawSel() {
      if (!this.sel && !(this.o.editing && this.caret != null)) return;
      const ctx = this.cv.getContext('2d'), s = this.sel, LW = this.labelW, W = this.sc.clientWidth;
      ctx.save(); ctx.beginPath(); ctx.rect(LW, 0, W - LW, this.sc.clientHeight); ctx.clip();
      for (const L of this.layout) {
        if (L.t.t === 'ruler' || L.t.t === 'sep') continue;
        if (!L.fixed && !this.wrap && L.y < this.fixedH) continue;
        const ri = L.t.ri;
        if (s) {
          const inRows = s.r0 < 0 || (ri != null && ri >= s.r0 && ri <= s.r1 && (L.t.t === 'row' || L.t.t === 'ann'));
          if (inRows && s.c1 > L.line.s && s.c0 < L.line.e) {
            const x0 = L.line.xOf(Math.max(s.c0, L.line.s)), x1 = L.line.xOf(Math.min(s.c1, L.line.e));
            const w = Math.max(1.5, x1 - x0); ctx.fillStyle = C.sel; ctx.fillRect(x0, L.y, w, L.h);
            ctx.fillStyle = C['sel-line']; ctx.fillRect(x0, L.y, 1.5, L.h); ctx.fillRect(x0 + w - 1.5, L.y, 1.5, L.h);
            if (L.t.t === 'row') { ctx.fillRect(x0, L.y, w, 1.5); ctx.fillRect(x0, L.y + L.h - 1.5, w, 1.5); }
          }
        }
        if (this.o.editing && this.caret != null && L.t.t === 'row' && this.caret >= L.line.s && this.caret <= L.line.e) { ctx.fillStyle = C.caret; ctx.fillRect(L.line.xOf(this.caret) - 1, L.y, 2, L.h); }
      }
      ctx.restore();
    }

    // ---- hit testing & mouse ----
    hit(ev) {
      const rc = this.sc.getBoundingClientRect(), x = ev.clientX - rc.left, y = ev.clientY - rc.top;
      let L = null;
      for (const l of this.layout) { if (y >= l.y && y < l.y + l.h) { if (!this.wrap && !l.fixed && y < this.fixedH) continue; L = l; if (l.fixed) break; } }
      const ann = this.hitAnns.find(h => x >= h.x0 && x <= h.x1 && y >= h.y && y <= h.y + h.h);
      let col = null;
      if (L) { col = this.wrap ? L.line.s + Math.floor((x - this.labelW) / this.px) : Math.floor((x - this.labelW + this.sc.scrollLeft) / this.px); col = Math.max(L.line.s, Math.min(L.line.e, col)); }
      return { x, y, L, col, inLabel: x < this.labelW, ann };
    }
    bindMouse() {
      const sc = this.sc;
      sc.addEventListener('mousedown', ev => {
        if (ev.button !== 0) return; sc.focus({ preventScroll: true });
        const h = this.hit(ev); if (!h.L) return;
        if (h.ann && !ev.shiftKey) { this.selectAnnotation(h.ann); return; }
        this.selAnn = null;
        const t = h.L.t;
        if (h.inLabel) { if (t.ri != null) { this.sel = { r0: t.ri, r1: t.ri, c0: 0, c1: this.m.ncols }; this.selRowBounds(); this.afterSel(); } return; }
        const ri = t.ri != null ? t.ri : -1;
        const anchor = ev.shiftKey && this.sel ? this.sel.anchor ?? this.sel.c0 : h.col;
        this.drag = { anchor, ri: ev.shiftKey && this.sel ? this.sel.r0 : ri };
        this.sel = { r0: this.drag.ri, r1: ri < 0 ? -1 : Math.max(this.drag.ri, ri), c0: Math.min(anchor, h.col), c1: Math.max(anchor, h.col) + (ev.shiftKey ? 1 : 0), anchor };
        if (this.sel.r0 > ri && ri >= 0) { this.sel.r1 = this.sel.r0; this.sel.r0 = ri; }
        if (!ev.shiftKey) { this.sel.c1 = this.sel.c0; this.caret = h.col; }
        this.afterSel();
        const move = e => {
          const g = this.hit(e); if (!g.L || g.col == null) return;
          const c = g.col; const a = this.drag.anchor;
          this.sel.c0 = Math.min(a, c); this.sel.c1 = Math.max(a, c) + (c >= a ? 1 : 0);
          if (this.sel.c1 === this.sel.c0) this.sel.c1++;
          const r2 = g.L.t.ri; if (this.drag.ri >= 0 && r2 != null) { this.sel.r0 = Math.min(this.drag.ri, r2); this.sel.r1 = Math.max(this.drag.ri, r2); }
          this.caret = null; this.afterSel();
          // edge autoscroll
          const rc = sc.getBoundingClientRect();
          if (!this.wrap) { if (e.clientX > rc.right - 20) sc.scrollLeft += 20; else if (e.clientX < rc.left + this.labelW + 10) sc.scrollLeft -= 20; }
          else { if (e.clientY > rc.bottom - 20) sc.scrollTop += 16; else if (e.clientY < rc.top + 10) sc.scrollTop -= 16; }
        };
        const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); if (this.sel && this.sel.c1 === this.sel.c0 && !this.o.editing) { this.sel = null; } this.afterSel(); this.drag = null; };
        window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
      });
      sc.addEventListener('dblclick', ev => { const h = this.hit(ev); if (h.ann) this.hooks.onAnnotationEdit?.(h.ann.row, h.ann.a); });
      sc.addEventListener('mousemove', ev => {
        if (this.drag) return; const h = this.hit(ev);
        if (h.ann) {
          const a = h.ann.a; this.tip.hidden = false;
          this.tip.innerHTML = `<b>${esc(a.name || a.type)}</b><span>${esc(a.type)} · ${fmt(a.start + 1)}–${fmt(a.end)} · ${fmt(a.end - a.start)} bp${a.strand < 0 ? ' · reverse' : a.strand > 0 ? ' · forward' : ''}</span>`;
          const rc = this.host.getBoundingClientRect(); this.tip.style.left = Math.min(ev.clientX - rc.left + 12, rc.width - 230) + 'px'; this.tip.style.top = ev.clientY - rc.top + 14 + 'px';
          sc.style.cursor = 'pointer';
        } else { this.tip.hidden = true; sc.style.cursor = h.inLabel ? 'default' : 'text'; }
        if (h.L && h.col != null && !h.inLabel) this.hooks.onHover?.(h.col, h.L.t);
      });
      sc.addEventListener('mouseleave', () => { this.tip.hidden = true; });
      sc.addEventListener('wheel', ev => { if (ev.ctrlKey || ev.metaKey) { ev.preventDefault(); const rc = sc.getBoundingClientRect(); this.setZoom(this.px * (ev.deltaY < 0 ? 1.25 : 0.8), ev.clientX - rc.left - this.labelW); } }, { passive: false });
      sc.addEventListener('contextmenu', ev => { ev.preventDefault(); const h = this.hit(ev); this.hooks.onContext?.(ev, h); });
      const ovNav = ev => { const rc = this.ov.getBoundingClientRect(); const c = (ev.clientX - rc.left - 4) / (rc.width - 8) * this.m.ncols; this.scrollToCol(c, true); };
      this.ov.addEventListener('mousedown', ev => { ovNav(ev); const mv = e => ovNav(e), up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); }; window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up); });
    }
    selRowBounds() { const r = this.m.rows[this.sel.r0]; if (r && this.m.kind !== 'single') { this.sel.c0 = r.start; this.sel.c1 = r.start + r.seq.trimEnd().length; } }
    selectAnnotation(h) { const { c0, c1 } = this.annCols(h.row, h.a); this.selAnn = h; this.sel = { r0: h.ri, r1: h.ri, c0, c1 }; if (this.m.kind === 'single') this.sel.r0 = this.sel.r1 = 0; this.caret = null; this.afterSel(); this.hooks.onAnnotationSelect?.(h.row, h.a); }
    selectRange(ri, c0, c1, scroll = true) { this.sel = { r0: ri, r1: ri, c0, c1 }; this.caret = null; if (scroll) this.scrollToCol((c0 + c1) / 2, true); this.afterSel(); }
    afterSel() { this.draw(); this.hooks.onSelect?.(this.selectionInfo()); }
    scrollToCol(c, center) {
      if (this.wrap) { const li = Math.floor(c / this.bpl); this.sc.scrollTop = Math.max(0, li * this.blockH - (center ? this.sc.clientHeight / 3 : 0)); }
      else this.sc.scrollLeft = c * this.px - (center ? (this.sc.clientWidth - this.labelW) / 2 : 0);
      this.queue();
    }
    selectionInfo() {
      const s = this.sel; if (!s) return null;
      const ri = s.r0 >= 0 ? s.r0 : (this.m.refIndex >= 0 ? this.m.refIndex : 0); const r = this.m.rows[ri];
      const info = { cols: s.c1 - s.c0, c0: s.c0, c1: s.c1, r0: s.r0, r1: s.r1, row: r, rowIndex: ri };
      if (r) { info.u0 = this.ungappedAt(r, s.c0); info.u1 = this.ungappedAt(r, s.c1); info.ungapped = info.u1 - info.u0; info.text = Bio.ungap(r.seq.slice(Math.max(0, s.c0 - r.start), Math.max(0, s.c1 - r.start))); }
      return info;
    }
    setMatches(list) { this.matches = list; this.matchIdx = list.length ? 0 : -1; if (list.length) this.gotoMatch(0); else this.draw(); }
    gotoMatch(i) { if (!this.matches.length) return; this.matchIdx = (i + this.matches.length) % this.matches.length; const mt = this.matches[this.matchIdx]; this.selectRange(mt.ri ?? 0, mt.c0, mt.c1); }
  }

  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // ================= Circular plasmid map =================
  class MapView {
    constructor(host, hooks) {
      this.host = host; this.hooks = hooks;
      host.innerHTML = '<div class="mapview"><canvas></canvas><div class="sv-tip" hidden></div></div>';
      this.cv = host.querySelector('canvas'); this.tip = host.querySelector('.sv-tip');
      this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(host);
      this.cv.addEventListener('mousemove', e => this.move(e)); this.cv.addEventListener('click', e => { const h = this.hitTest(e); if (h) this.hooks.onAnnotationSelect?.(h); });
      this.cv.addEventListener('mouseleave', () => { this.tip.hidden = true; });
      this.hits = [];
    }
    destroy() { this.ro.disconnect(); }
    setDoc(d) { this.doc = d; this.sites = Bio.findSites(d.seq, true).reduce((m, s) => { (m[s.enzyme] = m[s.enzyme] || []).push(s); return m; }, {}); this.draw(); }
    draw() {
      const d = this.doc; if (!d) return;
      const W = this.host.clientWidth, H = this.host.clientHeight, dpr = window.devicePixelRatio || 1;
      if (!W || !H) return;
      this.cv.width = W * dpr; this.cv.height = H * dpr; this.cv.style.width = W + 'px'; this.cv.style.height = H + 'px';
      const ctx = this.cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
      const L = d.seq.length, cx = W / 2, cy = H / 2, R = Math.max(60, Math.min(W, H) / 2 - 110);
      const ang = p => (p / L) * Math.PI * 2 - Math.PI / 2;
      ctx.strokeStyle = C['line-strong']; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1; ctx.strokeStyle = C.line; ctx.beginPath(); ctx.arc(cx, cy, R - 4, 0, Math.PI * 2); ctx.stroke();
      // ticks
      const step = [100, 200, 250, 500, 1000, 2000, 5000, 10000, 20000, 50000].find(s => L / s <= 16) || 100000;
      ctx.font = `10px ${C['font-ui']}`; ctx.fillStyle = C.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let p = 0; p < L; p += step) { const a = ang(p); ctx.strokeStyle = C.faint; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * (R - 8), cy + Math.sin(a) * (R - 8)); ctx.lineTo(cx + Math.cos(a) * (R - 14), cy + Math.sin(a) * (R - 14)); ctx.stroke(); if (p) ctx.fillText(fmt(p), cx + Math.cos(a) * (R - 26), cy + Math.sin(a) * (R - 26)); }
      // features
      this.hits = [];
      const anns = (d.annotations || []).slice().sort((a, b) => (b.end - b.start) - (a.end - a.start));
      const rings = []; const labels = [];
      for (const a of anns) {
        let ring = 0; while ((rings[ring] || []).some(([s, e]) => !(a.end <= s || a.start >= e))) ring++;
        (rings[ring] = rings[ring] || []).push([a.start, a.end]);
        const r0 = R + 6 + ring * 15, r1 = r0 + 11, a0 = ang(a.start), a1 = ang(a.end);
        const span = a1 - a0, headA = Math.min(Math.abs(span) * 0.4, 9 / r1);
        ctx.beginPath();
        if (a.strand >= 0) { ctx.arc(cx, cy, r1, a0, a1 - headA); ctx.lineTo(cx + Math.cos(a1) * (r0 + r1) / 2, cy + Math.sin(a1) * (r0 + r1) / 2); ctx.arc(cx, cy, r0, a1 - headA, a0, true); }
        else { ctx.arc(cx, cy, r1, a0 + headA, a1); ctx.arc(cx, cy, r0, a1, a0 + headA, true); ctx.lineTo(cx + Math.cos(a0) * (r0 + r1) / 2, cy + Math.sin(a0) * (r0 + r1) / 2); }
        ctx.closePath(); ctx.fillStyle = annColor(a); ctx.fill(); ctx.strokeStyle = this.sel === a ? C.fg : alpha('#000000', 0.25); ctx.lineWidth = this.sel === a ? 2 : 1; ctx.stroke();
        this.hits.push({ a, r0, r1, a0, a1 });
        labels.push({ text: a.name || a.type, mid: (a0 + a1) / 2, r: r1, color: annColor(a) });
      }
      // unique cutters
      for (const [en, list] of Object.entries(this.sites)) if (list.length === 1) labels.push({ text: `${en} (${fmt(list[0].cut)})`, mid: ang(list[0].cut), r: R, site: true });
      // label placement: two sides, push apart vertically
      const outer = R + 16 + rings.length * 15 + 16;
      const placed = labels.map(l => { const x = Math.cos(l.mid), y = Math.sin(l.mid); return { ...l, side: x >= 0 ? 1 : -1, ty: cy + y * outer, ax: cx + Math.cos(l.mid) * l.r, ay: cy + Math.sin(l.mid) * l.r }; });
      for (const side of [1, -1]) {
        const g = placed.filter(p => p.side === side).sort((a, b) => a.ty - b.ty);
        for (let i = 1; i < g.length; i++) if (g[i].ty - g[i - 1].ty < 14) g[i].ty = g[i - 1].ty + 14;
        const over = g.length ? g[g.length - 1].ty - (H - 12) : 0; if (over > 0) g.forEach(p => { p.ty -= over; }); for (let i = g.length - 2; i >= 0; i--) if (g[i + 1].ty - g[i].ty < 14) g[i].ty = g[i + 1].ty - 14;
        for (const p of g) {
          const dx = Math.sqrt(Math.max(0, outer * outer - (p.ty - cy) ** 2)); const tx = cx + side * Math.max(dx, 30);
          ctx.strokeStyle = p.site ? C.faint : C.muted; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(p.ax, p.ay); ctx.lineTo(tx, p.ty); ctx.lineTo(tx + side * 6, p.ty); ctx.stroke();
          ctx.font = `${p.site ? '' : '600 '}11px ${C['font-ui']}`; ctx.fillStyle = p.site ? C.muted : C.fg; ctx.textAlign = side > 0 ? 'left' : 'right';
          ctx.fillText(p.text, tx + side * 9, p.ty);
        }
      }
      ctx.textAlign = 'center'; ctx.fillStyle = C.fg; ctx.font = `600 15px ${C['font-ui']}`; ctx.fillText(d.name, cx, cy - 9);
      ctx.font = `12px ${C['font-ui']}`; ctx.fillStyle = C.muted; ctx.fillText(`${fmt(L)} bp`, cx, cy + 11);
    }
    hitTest(e) {
      const rc = this.cv.getBoundingClientRect(), x = e.clientX - rc.left - rc.width / 2, y = e.clientY - rc.top - rc.height / 2;
      const r = Math.hypot(x, y); let a = Math.atan2(y, x); const norm = v => { while (v < -Math.PI / 2) v += Math.PI * 2; while (v >= Math.PI * 1.5) v -= Math.PI * 2; return v; };
      a = norm(a);
      const h = this.hits.find(h => r >= h.r0 && r <= h.r1 && a >= h.a0 && a <= h.a1); return h ? h.a : null;
    }
    move(e) {
      const a = this.hitTest(e); this.cv.style.cursor = a ? 'pointer' : 'default';
      if (!a) { this.tip.hidden = true; return; }
      const rc = this.host.getBoundingClientRect(); this.tip.hidden = false; this.tip.innerHTML = `<b>${esc(a.name)}</b><span>${esc(a.type)} · ${fmt(a.start + 1)}–${fmt(a.end)} · ${fmt(a.end - a.start)} bp</span>`;
      this.tip.style.left = Math.min(e.clientX - rc.left + 12, rc.width - 230) + 'px'; this.tip.style.top = e.clientY - rc.top + 12 + 'px';
    }
  }

  // ================= Tree (SVG) =================
  function treeSVG(newick, opt = {}) {
    const t = Bio.parseNewick(newick);
    const tips = Bio.leaves(t); const n = tips.length;
    let maxD = 0; const setD = (nd, d) => { nd._d = d + (nd.length || 0); maxD = Math.max(maxD, nd._d); nd.children.forEach(c => setD(c, nd._d)); }; setD(t, -(t.length || 0));
    let yi = 0; const setY = nd => { if (!nd.children.length) nd._y = yi++; else { nd.children.forEach(setY); nd._y = (nd.children[0]._y + nd.children.at(-1)._y) / 2; } }; setY(t);
    const W = opt.width || 700, rowH = 30, lw = 180, H = n * rowH + 60, X = d => 24 + (d / (maxD || 1)) * (W - lw - 48), Y = i => 24 + i * rowH;
    let s = `<svg class="tree-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Phylogenetic tree">`;
    const walk = nd => {
      for (const c of nd.children) {
        s += `<path class="br" d="M${X(nd._d)},${Y(nd._y)} V${Y(c._y)} H${X(c._d)}"/>`;
        if (opt.lengths && c.length) s += `<text class="bl" x="${(X(nd._d) + X(c._d)) / 2}" y="${Y(c._y) - 4}" text-anchor="middle">${c.length.toFixed(3)}</text>`;
        walk(c);
      }
      if (!nd.children.length) s += `<circle class="tip" cx="${X(nd._d)}" cy="${Y(nd._y)}" r="3"/><text class="tl" x="${X(nd._d) + 8}" y="${Y(nd._y) + 4}">${esc(nd.name)}</text>`;
      else {
        s += `<circle class="node" cx="${X(nd._d)}" cy="${Y(nd._y)}" r="2.2"/>`;
        if (opt.support && nd.support != null) s += `<text class="sup" x="${X(nd._d) - 4}" y="${Y(nd._y) - 4}" text-anchor="end">${Math.round(nd.support)}</text>`;
      }
    };
    walk(t);
    const sb = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1].find(v => v >= maxD / 5) || 1;
    s += `<path class="br" d="M24,${H - 22} H${X(sb)}"/><text class="bl" x="${(24 + X(sb)) / 2}" y="${H - 8}" text-anchor="middle">${sb}</text></svg>`;
    return s;
  }

  // ================= radial tree =================
  // Leaves are spread evenly around the circle and every internal node sits at the mean
  // angle of its children, so a clade reads as a wedge. Radius follows cumulative branch
  // length, and labels flip on the left half so none of them read upside down.
  function radialTreeSVG(newick, opt = {}) {
    const t = Bio.parseNewick(newick), tips = Bio.leaves(t), n = tips.length;
    if (!n) return '<p class="note">Empty tree.</p>';
    let maxDepth = 0;
    const setDepth = (nd, d) => { nd._d = d + (opt.lengths === false ? 1 : Math.max(0, nd.length || 0)); maxDepth = Math.max(maxDepth, nd._d); nd.children.forEach(c => setDepth(c, nd._d)); };
    setDepth(t, opt.lengths === false ? -1 : -(t.length || 0));
    if (maxDepth <= 0) maxDepth = 1;
    const gap = 0.12;
    let seen = 0;
    const setAngle = nd => {
      if (!nd.children.length) { nd._a = (seen++ / n) * (Math.PI * 2 - gap) - Math.PI / 2; return nd._a; }
      nd.children.forEach(setAngle);
      nd._a = (nd.children[0]._a + nd.children[nd.children.length - 1]._a) / 2;
      return nd._a;
    };
    setAngle(t);
    const longest = Math.max(...tips.map(l => l.name.length));
    const labelPx = Math.min(190, longest * 6.6 + 16);
    const size = Math.max(360, Math.min(opt.size || 640, 900));
    const R = size / 2 - labelPx - 12;
    const cx = size / 2, cy = size / 2;
    const rOf = d => 14 + (d / maxDepth) * (R - 14);
    const px = (r, a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    let s = `<svg class="radial-svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="Radial tree">`;
    const walk = nd => {
      if (nd.children.length) {
        const r = rOf(nd._d);
        const a0 = nd.children[0]._a, a1 = nd.children[nd.children.length - 1]._a;
        const [x0, y0] = px(r, a0), [x1, y1] = px(r, a1);
        s += `<path class="br" d="M${x0.toFixed(1)},${y0.toFixed(1)} A${r.toFixed(1)},${r.toFixed(1)} 0 ${Math.abs(a1 - a0) > Math.PI ? 1 : 0} 1 ${x1.toFixed(1)},${y1.toFixed(1)}"/>`;
        for (const c of nd.children) {
          const [ax, ay] = px(r, c._a), [bx, by] = px(rOf(c._d), c._a);
          s += `<path class="br" d="M${ax.toFixed(1)},${ay.toFixed(1)} L${bx.toFixed(1)},${by.toFixed(1)}"/>`;
          walk(c);
        }
        if (opt.support && nd.support != null) { const [sx, sy] = px(r, nd._a); s += `<text class="sup" x="${sx.toFixed(1)}" y="${(sy - 3).toFixed(1)}" text-anchor="middle">${Math.round(nd.support)}</text>`; }
      } else {
        const r = rOf(nd._d), [x, y] = px(r, nd._a);
        s += `<circle class="tip" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6"/>`;
        const deg = (nd._a * 180) / Math.PI, flip = deg > 90 || deg < -90;
        const [lx, ly] = px(r + 7, nd._a);
        s += `<text class="tl" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${flip ? 'end' : 'start'}" dominant-baseline="middle" transform="rotate(${(flip ? deg + 180 : deg).toFixed(1)} ${lx.toFixed(1)} ${ly.toFixed(1)})">${esc(nd.name)}</text>`;
      }
    };
    walk(t);
    if (opt.lengths !== false) {
      const bar = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1].find(v => v >= maxDepth / 5) || 1;
      const w = (bar / maxDepth) * (R - 14);
      s += `<path class="br" d="M14,${size - 16} H${(14 + w).toFixed(1)}"/><text class="bl" x="${(14 + w / 2).toFixed(1)}" y="${size - 5}" text-anchor="middle">${bar}</text>`;
    }
    return s + '</svg>';
  }

  // ================= Virtual gel (SVG) =================
  const LADDER = [250, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 8000, 10000];
  function gelSVG(lanes, opt = {}) {
    const all = [...LADDER, ...lanes.flatMap(l => l.sizes)];
    const maxS = Math.max(10000, ...all), minS = Math.min(250, ...all.filter(x => x > 0));
    const H = 420, top = 46, bot = H - 20, laneW = 64, gap = opt.sizes === false ? 14 : 44, W = 70 + (lanes.length + 1) * (laneW + gap) + 10;
    const Y = s => top + (Math.log10(maxS * 1.15) - Math.log10(s)) / (Math.log10(maxS * 1.15) - Math.log10(minS * 0.8)) * (bot - top);
    let s = `<svg class="gel-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Virtual agarose gel"><rect class="gel-bg" x="56" y="20" width="${W - 66}" height="${H - 28}" rx="4"/>`;
    const lane = (i, name, sizes, ladder) => {
      const x = 70 + i * (laneW + gap);
      s += `<rect class="well" x="${x}" y="28" width="${laneW}" height="6" rx="1"/>`;
      s += `<text class="gel-lbl" x="${x + laneW / 2}" y="14" text-anchor="middle">${esc(name.length > 12 ? name.slice(0, 11) + '…' : name)}</text>`;
      const counts = {}; sizes.forEach(z => { counts[z] = (counts[z] || 0) + 1; });
      for (const [z, c] of Object.entries(counts)) { const y = Y(+z); s += `<rect class="band${ladder ? ' ladder' : ''}" x="${x + 3}" y="${y - 2}" width="${laneW - 6}" height="${3 + Math.min(3, c)}" rx="1.5" style="opacity:${Math.min(1, 0.55 + 0.2 * c)}"><title>${fmt(+z)} bp${c > 1 ? ' ×' + c : ''}</title></rect>`; if (!ladder && opt.sizes !== false) s += `<text class="gel-size" x="${x + laneW + 2}" y="${y + 3}">${fmt(+z)}</text>`; }
    };
    lane(0, 'Ladder', LADDER, true);
    LADDER.forEach(z => { s += `<text class="gel-axis" x="50" y="${Y(z) + 3}" text-anchor="end">${z >= 1000 ? z / 1000 + ' kb' : z}</text>`; });
    lanes.forEach((l, i) => lane(i + 1, l.name, l.sizes));
    return s + '</svg>';
  }

  // ================= Lengths histogram (SVG) =================
  function lengthsSVG(items) {
    const lens = items.map(i => i.length), max = Math.max(1, ...lens), n = items.length;
    const W = Math.max(420, Math.min(1200, n * 26 + 90)), H = 280, l = 60, b = 70, top = 16, bw = (W - l - 20) / Math.max(1, n);
    const nice = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].find(v => max / v <= 6) || 100000;
    let s = `<svg class="len-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Sequence lengths">`;
    for (let v = 0; v <= max * 1.05; v += nice) { const y = H - b - v / (max * 1.08) * (H - b - top); s += `<line class="grid" x1="${l}" x2="${W - 10}" y1="${y}" y2="${y}"/><text class="ax" x="${l - 6}" y="${y + 3}" text-anchor="end">${fmt(v)}</text>`; }
    items.forEach((it, i) => { const h = it.length / (max * 1.08) * (H - b - top), x = l + i * bw + bw * 0.15; s += `<rect class="bar" x="${x}" y="${H - b - h}" width="${bw * 0.7}" height="${h}" rx="2"><title>${esc(it.name)}: ${fmt(it.length)}</title></rect><text class="ax" transform="translate(${x + bw * 0.35},${H - b + 8}) rotate(50)">${esc(it.name.length > 16 ? it.name.slice(0, 15) + '…' : it.name)}</text>`; });
    return s + '</svg>';
  }

  // ================= Chromatogram =================
  // Traces are drawn in sample space but laid out in base space: each called base gets a
  // fixed column, and the samples between two peaks are stretched across the gap, so a
  // compressed run of peaks stays as readable as an evenly spaced one.
  class TraceView {
    constructor(host, hooks) {
      this.host = host; this.hooks = hooks || {};
      host.innerHTML = '<div class="trace"><canvas class="trace-canvas"></canvas><div class="trace-scroll" tabindex="0" aria-label="Chromatogram"><div class="trace-spacer"></div></div><div class="sv-tip" hidden></div></div>';
      this.cv = host.querySelector('.trace-canvas'); this.sc = host.querySelector('.trace-scroll');
      this.sp = host.querySelector('.trace-spacer'); this.tip = host.querySelector('.sv-tip');
      this.px = 14; this.gain = 1; this.sel = null;
      this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.sc);
      this.sc.addEventListener('scroll', () => this.queue());
      this.sc.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.setZoom(this.px * (e.deltaY < 0 ? 1.25 : 0.8)); } }, { passive: false });
      this.sc.addEventListener('mousemove', e => this.hover(e));
      this.sc.addEventListener('mouseleave', () => { this.tip.hidden = true; });
      this.sc.addEventListener('click', e => { const b = this.baseAt(e); if (b >= 0) { this.sel = b; this.draw(); this.hooks.onPick?.(b); } });
    }
    destroy() { cancelAnimationFrame(this.raf); cancelAnimationFrame(this.zoomRaf); this.ro.disconnect(); }
    setData(d) {
      this.d = d;
      this.order = (d.order || 'GATC').split('').filter(b => d.traces[b]);
      this.nSamples = Math.max(0, ...this.order.map(b => d.traces[b].length));
      let peak = 1; for (const b of this.order) for (const v of d.traces[b]) if (v > peak) peak = v;
      this.peakMax = peak;
      this.trim = d.trim || null;
      this.buildMap(); this.resize();
    }
    // sample index -> x, from the called peak positions
    buildMap() {
      const d = this.d, n = d.seq.length, pk = d.peaks, px = this.px;
      const map = new Float32Array(this.nSamples || 1);
      if (!pk.length || !this.nSamples) { for (let i = 0; i < map.length; i++) map[i] = i * px; this.map = map; this.width = map.length * px; return; }
      const step = pk.length > 1 ? (pk[pk.length - 1] - pk[0]) / (pk.length - 1) : 12;
      let b = 0;
      for (let s = 0; s < this.nSamples; s++) {
        while (b < n - 1 && pk[b + 1] <= s) b++;
        let x;
        if (s <= pk[0]) x = (s - pk[0]) / step * px;
        else if (b >= n - 1) x = (n - 1) * px + (s - pk[n - 1]) / step * px;
        else x = (b + (s - pk[b]) / Math.max(1, pk[b + 1] - pk[b])) * px;
        map[s] = x;
      }
      this.map = map;
      this.width = Math.max(n * px, map[this.nSamples - 1]) + px * 2;
    }
    setZoom(px) {
      const lo = 2, hi = 48, to = Math.max(lo, Math.min(hi, px));
      const mid = (this.sc.scrollLeft + this.sc.clientWidth / 2) / this.px;
      this.px = to; this.buildMap();
      this.sp.style.width = this.width + 'px';
      this.sc.scrollLeft = mid * to - this.sc.clientWidth / 2;
      this.queue(); this.hooks.onZoom?.(Math.round(to / 14 * 100));
    }
    zoomIn() { this.setZoom(this.px * 1.5); } zoomOut() { this.setZoom(this.px / 1.5); }
    setGain(g) { this.gain = g; this.queue(); }
    scrollToBase(i) { this.sc.scrollLeft = i * this.px - this.sc.clientWidth / 2; this.queue(); }
    resize() {
      if (!this.d) return;
      const dpr = devicePixelRatio || 1, W = this.sc.clientWidth, H = this.sc.clientHeight;
      this.cv.width = Math.max(1, W * dpr); this.cv.height = Math.max(1, H * dpr);
      this.cv.style.width = W + 'px'; this.cv.style.height = H + 'px';
      this.sp.style.width = this.width + 'px'; this.sp.style.height = '1px';
      this.draw();
    }
    queue() { if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }
    baseAt(ev) {
      const r = this.sc.getBoundingClientRect();
      const i = Math.round((ev.clientX - r.left + this.sc.scrollLeft) / this.px);
      return i >= 0 && i < this.d.seq.length ? i : -1;
    }
    hover(ev) {
      const i = this.baseAt(ev);
      if (i < 0) { this.tip.hidden = true; return; }
      const q = this.d.quality[i];
      this.tip.hidden = false;
      this.tip.innerHTML = `<b>${this.d.seq[i]} at ${fmt(i + 1)}</b><span>${q == null ? 'no quality score' : 'Phred ' + q + (q >= 40 ? ' · excellent' : q >= 20 ? ' · good' : ' · poor')}</span>`;
      const hb = this.host.getBoundingClientRect();
      this.tip.style.left = Math.min(ev.clientX - hb.left + 13, hb.width - 220) + 'px';
      this.tip.style.top = Math.max(4, ev.clientY - hb.top - 46) + 'px';
      this.hooks.onHover?.(i);
    }
    draw() {
      const d = this.d; if (!d || !this.cv.width) return;
      const ctx = this.cv.getContext('2d'), dpr = devicePixelRatio || 1;
      const W = this.sc.clientWidth, H = this.sc.clientHeight, sl = this.sc.scrollLeft;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
      const rulerH = 20, baseH = 20, qualH = 30, top = rulerH + baseH + qualH;
      const traceTop = top + 6, traceH = Math.max(40, H - traceTop - 8);
      const px = this.px, n = d.seq.length;
      const b0 = Math.max(0, Math.floor(sl / px) - 2), b1 = Math.min(n, Math.ceil((sl + W) / px) + 2);
      const X = i => i * px - sl;

      // trimmed flanks sit behind everything else
      if (this.trim) {
        ctx.fillStyle = alpha(C.faint, 0.16);
        if (this.trim.start > 0) ctx.fillRect(X(0), 0, X(this.trim.start) - X(0), H);
        if (this.trim.end < n) ctx.fillRect(X(this.trim.end), 0, X(n) - X(this.trim.end), H);
      }
      // quality bars
      const qh = qualH - 8;
      ctx.fillStyle = C.faint; ctx.font = `9.5px ${C['font-ui']}`; ctx.textAlign = 'left';
      for (let i = b0; i < b1; i++) {
        const q = d.quality[i]; if (q == null) continue;
        const h = Math.min(1, q / 50) * qh;
        ctx.fillStyle = q >= 30 ? C.good : q >= 20 ? C.warn : C.bad;
        ctx.globalAlpha = 0.5;
        ctx.fillRect(X(i) - px / 2 + 0.5, rulerH + baseH + qualH - 4 - h, Math.max(1, px - 1), h);
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = C.line; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, top - 0.5); ctx.lineTo(W, top - 0.5); ctx.stroke();

      // traces
      ctx.lineWidth = 1.4; ctx.lineJoin = 'round';
      const scale = traceH / (this.peakMax / this.gain);
      const s0 = this.sampleNear(b0), s1 = this.sampleNear(b1);
      for (const base of this.order) {
        const t = d.traces[base];
        ctx.strokeStyle = resColor(base, false); ctx.beginPath();
        let started = false;
        for (let s = s0; s <= s1 && s < t.length; s++) {
          const x = this.map[s] - sl, y = traceTop + traceH - Math.min(traceH, t[s] * scale);
          if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // base calls
      ctx.font = `600 ${Math.min(14, Math.max(9, px - 1))}px ${C['font-mono']}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = b0; i < b1; i++) {
        const ch = d.seq[i], x = X(i);
        if (i === this.sel) { ctx.fillStyle = C.sel; ctx.fillRect(x - px / 2, rulerH, px, H - rulerH); ctx.fillStyle = C['sel-line']; ctx.fillRect(x - px / 2, rulerH, 1.5, H - rulerH); }
        if (px >= 5) { ctx.fillStyle = ch === 'N' ? C['nt-n'] : resColor(ch, false); ctx.fillText(ch, x, rulerH + baseH / 2); }
      }
      // ruler
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, rulerH);
      const step = niceStep(66, px);
      ctx.fillStyle = C.muted; ctx.font = `10px ${C['font-ui']}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      for (let i = Math.max(step, Math.ceil(b0 / step) * step); i < b1; i += step) {
        ctx.fillRect(Math.round(X(i - 1)), rulerH - 5, 1, 4);
        ctx.fillText(fmt(i), X(i - 1), rulerH - 7);
      }
      ctx.fillStyle = C.line; ctx.fillRect(0, rulerH - 1, W, 1);
    }
    sampleNear(base) {
      const pk = this.d.peaks;
      if (!pk.length) return Math.max(0, Math.min(this.nSamples - 1, base));
      const i = Math.max(0, Math.min(pk.length - 1, base));
      return Math.max(0, Math.min(this.nSamples - 1, pk[i]));
    }
  }

  // ================= Dot plot =================
  class DotPlotView {
    constructor(host, hooks) {
      this.host = host; this.hooks = hooks || {};
      host.innerHTML = '<div class="dotplot"><canvas></canvas><div class="sv-tip" hidden></div></div>';
      this.cv = host.querySelector('canvas'); this.tip = host.querySelector('.sv-tip');
      this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(host);
      this.cv.addEventListener('mousemove', e => this.hover(e));
      this.cv.addEventListener('mouseleave', () => { this.tip.hidden = true; });
    }
    destroy() { this.ro.disconnect(); }
    setData(a, b, opt) { this.a = a; this.b = b; this.opt = opt || {}; this.grid = null; this.draw(); }
    draw() {
      if (!this.a) return;
      const W = this.host.clientWidth, H = this.host.clientHeight; if (!W || !H) return;
      const dpr = devicePixelRatio || 1;
      this.cv.width = W * dpr; this.cv.height = H * dpr; this.cv.style.width = W + 'px'; this.cv.style.height = H + 'px';
      const ctx = this.cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
      const pad = { l: 62, r: 18, t: 20, b: 46 };
      const side = Math.max(60, Math.min(W - pad.l - pad.r, H - pad.t - pad.b));
      this.box = { x: pad.l, y: pad.t, w: side, h: side };
      if (!this.grid || this.grid.side !== side) {
        this.grid = { side, data: Bio.dotPlotGrid(this.a.seq, this.b.seq, this.opt.word || 10, side, side, this.opt.bothStrands !== false) };
      }
      const { data } = this.grid;
      ctx.fillStyle = C.panel; ctx.fillRect(pad.l, pad.t, side, side);
      const img = ctx.createImageData(side, side);
      const fwd = hexRGB(C.accent), rev = hexRGB(C.rev);
      for (let i = 0; i < data.length; i++) {
        const v = data[i]; if (!v) continue;
        const c = v & 1 ? fwd : rev, o = i * 4;
        img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 235;
      }
      ctx.putImageData(img, pad.l, pad.t);
      ctx.strokeStyle = C['line-strong']; ctx.lineWidth = 1; ctx.strokeRect(pad.l + 0.5, pad.t + 0.5, side - 1, side - 1);
      // axes
      ctx.fillStyle = C.muted; ctx.font = `10px ${C['font-ui']}`;
      const ticks = (len, n) => { const s = niceStep(1, n / len) ; return s; };
      const stepA = niceRound(this.a.seq.length / 6), stepB = niceRound(this.b.seq.length / 6);
      ctx.textAlign = 'center';
      for (let p = 0; p <= this.a.seq.length; p += stepA) { const x = pad.l + (p / this.a.seq.length) * side; ctx.fillRect(x, pad.t + side, 1, 4); ctx.fillText(fmt(p), x, pad.t + side + 15); }
      ctx.textAlign = 'right';
      for (let p = 0; p <= this.b.seq.length; p += stepB) { const y = pad.t + (p / this.b.seq.length) * side; ctx.fillRect(pad.l - 4, y, 4, 1); ctx.fillText(fmt(p), pad.l - 8, y + 3.5); }
      ctx.fillStyle = C.fg; ctx.font = `11.5px ${C['font-ui']}`; ctx.textAlign = 'center';
      ctx.fillText(fitText(ctx, this.a.name, side), pad.l + side / 2, pad.t + side + 34);
      ctx.save(); ctx.translate(14, pad.t + side / 2); ctx.rotate(-Math.PI / 2);
      ctx.fillText(fitText(ctx, this.b.name, side), 0, 0); ctx.restore();
    }
    hover(e) {
      if (!this.box) return;
      const r = this.cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, bx = this.box;
      if (x < bx.x || x > bx.x + bx.w || y < bx.y || y > bx.y + bx.h) { this.tip.hidden = true; return; }
      const i = Math.round(((x - bx.x) / bx.w) * this.a.seq.length), j = Math.round(((y - bx.y) / bx.h) * this.b.seq.length);
      this.tip.hidden = false;
      this.tip.innerHTML = `<b>${esc(this.a.name)} ${fmt(i)}</b><span>${esc(this.b.name)} ${fmt(j)}</span>`;
      const hb = this.host.getBoundingClientRect();
      this.tip.style.left = Math.min(x + 14, hb.width - 230) + 'px'; this.tip.style.top = (y + 14) + 'px';
    }
  }
  function niceRound(v) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, v)))); for (const m of [1, 2, 2.5, 5, 10]) if (p * m >= v) return Math.max(1, Math.round(p * m)); return p * 10; }
  function hexRGB(hex) {
    if (!hex || hex[0] !== '#') return [90, 90, 200];
    let h = hex.slice(1); if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // ================= Sequence logo =================
  function logoSVG(rows, ncols, protein, opt = {}) {
    const { columns, maxBits } = Bio.columnLogo(rows, ncols, protein);
    const from = opt.from || 0, to = Math.min(ncols, opt.to || ncols);
    const cw = opt.colWidth || 17, H = 150, top = 14, axis = 34, plot = H - top - axis;
    const W = (to - from) * cw + 52;
    let s = `<svg class="logo-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Sequence logo">`;
    for (let g = 0; g <= maxBits; g++) {
      const y = top + plot - (g / maxBits) * plot;
      s += `<line class="grid" x1="44" x2="${W - 6}" y1="${y}" y2="${y}"/><text class="ax" x="38" y="${y + 3.5}" text-anchor="end">${g}</text>`;
    }
    s += `<text class="ax" x="12" y="${top + plot / 2}" text-anchor="middle" transform="rotate(-90 12 ${top + plot / 2})">bits</text>`;
    for (let c = from; c < to; c++) {
      const col = columns[c], x = 44 + (c - from) * cw;
      let y = top + plot;
      for (const { res, h } of col.stack) {
        if (h < 0.02) continue;
        const hp = (h / maxBits) * plot;
        y -= hp;
        s += `<text class="lg" x="${x + cw / 2}" y="${y + hp}" text-anchor="middle" fill="${Views.resColor(res, protein)}" style="font-size:${cw}px" transform="translate(0 0) scale(1 ${(hp / cw * 1.38).toFixed(4)})" transform-origin="${x + cw / 2}px ${y + hp}px">${esc(res)}</text>`;
      }
      if ((c + 1) % 10 === 0 || to - from <= 30) s += `<text class="ax" x="${x + cw / 2}" y="${H - 16}" text-anchor="middle">${c + 1}</text>`;
    }
    return s + '</svg>';
  }

  // ================= Line profile (hydropathy, charge, GC) =================
  function profileSVG(values, opt = {}) {
    const n = values.length; if (!n) return '<p class="note">Nothing to plot.</p>';
    const W = Math.max(420, Math.min(opt.width || 900, 1400)), H = opt.height || 220;
    const l = 48, r = 14, t = 14, b = 34, pw = W - l - r, ph = H - t - b;
    let lo = Infinity, hi = -Infinity;
    for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (opt.min != null) lo = Math.min(lo, opt.min); if (opt.max != null) hi = Math.max(hi, opt.max);
    if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.08; hi += pad; lo -= pad;
    const X = i => l + (n === 1 ? pw / 2 : (i / (n - 1)) * pw);
    const Y = v => t + ph - ((v - lo) / (hi - lo)) * ph;
    const step = niceRound((hi - lo) / 4);
    let s = `<svg class="prof-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(opt.label || 'Profile')}">`;
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) s += `<line class="grid" x1="${l}" x2="${W - r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="ax" x="${l - 6}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${(+v.toFixed(2))}</text>`;
    const zero = Math.max(lo, Math.min(hi, opt.zero ?? 0));
    const stride = Math.max(1, Math.floor(n / (pw * 2)));
    const pts = []; for (let i = 0; i < n; i += stride) pts.push(`${X(i).toFixed(1)},${Y(values[i]).toFixed(1)}`);
    if (pts.length) pts.push(`${X(n - 1).toFixed(1)},${Y(values[n - 1]).toFixed(1)}`);
    const zy = Y(zero).toFixed(1);
    s += `<path class="pos" d="M${X(0).toFixed(1)},${zy} L${pts.join(' L')} L${X(n - 1).toFixed(1)},${zy} Z"/>`;
    s += `<line class="zero" x1="${l}" x2="${W - r}" y1="${zy}" y2="${zy}"/>`;
    s += `<polyline class="ln" points="${pts.join(' ')}"/>`;
    const xs = niceRound(n / 7);
    for (let i = 0; i <= n; i += xs) s += `<text class="ax" x="${X(Math.min(i, n - 1)).toFixed(1)}" y="${H - 12}" text-anchor="middle">${fmt(i || 1)}</text>`;
    if (opt.label) s += `<text class="ax" x="${l}" y="${t - 3}">${esc(opt.label)}</text>`;
    return s + '</svg>';
  }

  // ================= RNA arc diagram =================
  // Each base pair is an arc over the backbone; arc height follows span, so long-range
  // pairing reads as a tall sweep and local hairpins as a tight bundle near the line.
  function arcSVG(fold, opt = {}) {
    const n = fold.seq.length;
    const W = Math.max(520, Math.min(opt.width || 1000, 1500)), pad = 26;
    const inner = W - pad * 2, maxSpan = Math.max(1, ...Array.from(fold.pairs).map((j, i) => (j > i ? j - i : 0)));
    const H = Math.min(300, 70 + maxSpan / n * 230);
    const base = H - 34, X = i => pad + (n === 1 ? inner / 2 : (i / (n - 1)) * inner);
    let s = `<svg class="arc-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Predicted secondary structure">`;
    s += `<line class="axis" x1="${pad}" x2="${W - pad}" y1="${base}" y2="${base}"/>`;
    for (let i = 0; i < n; i++) {
      const j = fold.pairs[i];
      if (j <= i) continue;
      const x1 = X(i), x2 = X(j), r = (x2 - x1) / 2;
      const h = Math.min(base - 8, 14 + ((j - i) / maxSpan) * (base - 26));
      const kind = (fold.seq[i] + fold.seq[j]);
      const cls = /GC|CG/.test(kind) ? 'gc' : /GU|UG/.test(kind) ? 'gu' : 'au';
      s += `<path class="arc ${cls}" d="M${x1.toFixed(1)},${base} A${r.toFixed(1)},${h.toFixed(1)} 0 0 1 ${x2.toFixed(1)},${base}"><title>${fold.seq[i]}${i + 1} · ${fold.seq[j]}${j + 1} (${j - i} nt apart)</title></path>`;
    }
    const step = niceStep(70, inner / n);
    for (let i = Math.max(step, step); i <= n; i += step) s += `<text class="ax" x="${X(i - 1).toFixed(1)}" y="${H - 12}" text-anchor="middle">${fmt(i)}</text>`;
    if (inner / n >= 7) for (let i = 0; i < n; i++) s += `<text class="nt" x="${X(i).toFixed(1)}" y="${base + 13}" text-anchor="middle" fill="${resColor(fold.seq[i], false)}">${fold.seq[i]}</text>`;
    s += `<text class="ax" x="${pad}" y="14">${fmt(fold.pairCount)} pairs · ${Math.round(fold.paired * 100)}% of bases paired</text>`;
    return s + '</svg>';
  }

  // ================= protein secondary structure ribbon =================
  function ribbonSVG(cf, opt = {}) {
    const n = cf.length, W = Math.max(520, Math.min(opt.width || 1000, 1500)), pad = 30;
    const inner = W - pad * 2, H = 86, mid = 40;
    const X = i => pad + (i / Math.max(1, n)) * inner;
    let s = `<svg class="ribbon-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Predicted secondary structure">`;
    s += `<line class="coil" x1="${pad}" x2="${W - pad}" y1="${mid}" y2="${mid}"/>`;
    for (const g of cf.segments) {
      const x1 = X(g.start), x2 = X(g.end), w = Math.max(2, x2 - x1);
      if (g.type === 'H') {
        let d = `M${x1.toFixed(1)},${mid}`;
        const turns = Math.max(1, Math.round(w / 9));
        for (let k = 0; k < turns; k++) { const a = x1 + (w * k) / turns, b = x1 + (w * (k + 1)) / turns; d += ` C${(a + (b - a) * 0.25).toFixed(1)},${mid - 15} ${(a + (b - a) * 0.75).toFixed(1)},${mid + 15} ${b.toFixed(1)},${mid}`; }
        s += `<path class="helix" d="${d}"><title>Helix ${g.start + 1}–${g.end} (${g.end - g.start} aa)</title></path>`;
      } else if (g.type === 'E') {
        const head = Math.min(9, w * 0.4);
        s += `<path class="strand" d="M${x1.toFixed(1)},${mid - 7} L${(x2 - head).toFixed(1)},${mid - 7} L${(x2 - head).toFixed(1)},${mid - 11} L${x2.toFixed(1)},${mid} L${(x2 - head).toFixed(1)},${mid + 11} L${(x2 - head).toFixed(1)},${mid + 7} L${x1.toFixed(1)},${mid + 7} Z"><title>Strand ${g.start + 1}–${g.end} (${g.end - g.start} aa)</title></path>`;
      } else {
        s += `<path class="turn" d="M${x1.toFixed(1)},${mid} q${(w / 2).toFixed(1)},-11 ${w.toFixed(1)},0"><title>Turn ${g.start + 1}–${g.end}</title></path>`;
      }
    }
    const step = niceStep(70, inner / Math.max(1, n));
    for (let i = step; i <= n; i += step) s += `<text class="ax" x="${X(i - 1).toFixed(1)}" y="${H - 8}" text-anchor="middle">${fmt(i)}</text>`;
    return s + '</svg>';
  }

  // ================= linear sequence map =================
  // The circular map's counterpart: cut sites stacked above the backbone, features packed
  // into lanes below it. Labels are pushed apart along the row rather than dropped.
  function linearMapSVG(doc, sites, opt = {}) {
    const L = Math.max(1, ungapLen(doc.seq));
    const W = Math.max(560, Math.min(opt.width || 1000, 1600)), padL = 26, padR = 26;
    const inner = W - padL - padR, X = p => padL + (p / L) * inner;
    const anns = (doc.annotations || []).slice().sort((a, b) => a.start - b.start);
    const lanes = packLanes(anns, a => ({ c0: a.start, c1: a.end }));
    const tickRows = [];
    const placed = [];
    for (const site of sites) {
      const x = X(site.cut), label = `${site.enzyme} (${fmt(site.cut)})`, w = label.length * 5.6;
      let row = 0;
      while (placed.some(pl => pl.row === row && Math.abs(pl.x - x) < (pl.w + w) / 2 + 6)) row++;
      placed.push({ row, x, w, label, site });
      if (row + 1 > tickRows.length) tickRows.length = row + 1;
    }
    const tickH = Math.max(1, placed.reduce((m, p) => Math.max(m, p.row + 1), 0));
    const top = 14 + tickH * 15, barY = top + 10, laneTop = barY + 24;
    const H = laneTop + Math.max(1, lanes.n) * 17 + 30;
    let s = `<svg class="linmap-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Linear map of ${esc(doc.name)}">`;
    for (const p of placed) {
      const y = 14 + p.row * 15;
      s += `<line class="tick" x1="${p.x.toFixed(1)}" x2="${p.x.toFixed(1)}" y1="${y + 3}" y2="${barY}"/>`;
      s += `<text class="tlbl" x="${p.x.toFixed(1)}" y="${y}" text-anchor="middle">${esc(p.label)}<title>${esc(p.site.enzyme)} cuts at ${fmt(p.site.cut)}</title></text>`;
    }
    s += `<rect class="backbone" x="${padL}" y="${barY}" width="${inner.toFixed(1)}" height="7" rx="2"/>`;
    const step = niceStep(80, inner / L);
    for (let p = 0; p <= L; p += step) {
      const x = X(Math.min(p, L));
      s += `<line class="rule" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${barY + 7}" y2="${barY + 12}"/><text class="ax" x="${x.toFixed(1)}" y="${barY + 22}" text-anchor="middle">${fmt(p)}</text>`;
    }
    for (const it of lanes.items) {
      const a = it.a, x0 = X(a.start), x1 = Math.max(x0 + 2, X(a.end)), y = laneTop + it.lane * 17, w = x1 - x0, h = 12;
      const head = Math.min(7, w * 0.4);
      let d;
      if (a.strand > 0) d = `M${x0.toFixed(1)},${y} L${(x1 - head).toFixed(1)},${y} L${x1.toFixed(1)},${y + h / 2} L${(x1 - head).toFixed(1)},${y + h} L${x0.toFixed(1)},${y + h} Z`;
      else if (a.strand < 0) d = `M${x1.toFixed(1)},${y} L${(x0 + head).toFixed(1)},${y} L${x0.toFixed(1)},${y + h / 2} L${(x0 + head).toFixed(1)},${y + h} L${x1.toFixed(1)},${y + h} Z`;
      else d = `M${x0.toFixed(1)},${y} L${x1.toFixed(1)},${y} L${x1.toFixed(1)},${y + h} L${x0.toFixed(1)},${y + h} Z`;
      s += `<path class="feat" d="${d}" fill="${annColor(a)}"><title>${esc(a.name)} · ${esc(a.type)} · ${fmt(a.start + 1)}–${fmt(a.end)}</title></path>`;
      if (w > 30) s += `<text class="flbl" x="${(x0 + w / 2).toFixed(1)}" y="${y + h / 2 + 3.5}" text-anchor="middle">${esc(clipLabel(a.name, w - 8))}</text>`;
    }
    return s + '</svg>';
  }
  const ungapLen = s => ungapCount(s);
  function ungapCount(s) { let n = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; if (c !== '-' && c !== ' ') n++; } return n; }
  function clipLabel(text, px) { const max = Math.max(0, Math.floor(px / 5.6)); text = String(text); return text.length <= max ? text : text.slice(0, Math.max(0, max - 1)) + '\u2026'; }

  // ================= sliding similarity =================
  function similaritySVG(data, opt = {}) {
    const W = Math.max(520, Math.min(opt.width || 1000, 1500)), H = opt.height || 260;
    const l = 48, r = 150, t = 16, b = 36, pw = W - l - r, ph = H - t - b;
    const maxX = Math.max(1, ...data.positions);
    const X = p => l + (p / maxX) * pw, Y = v => t + ph - v * ph;
    const palette = [C.accent, C.cov, C['nt-g'], C['nt-a'], C['nt-t'], C['ann-site'], C.rev, C.good];
    let s = `<svg class="sim-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Sliding-window identity">`;
    for (let v = 0; v <= 1.0001; v += 0.25) s += `<line class="grid" x1="${l}" x2="${l + pw}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="ax" x="${l - 6}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${Math.round(v * 100)}%</text>`;
    let k = 0;
    data.series.forEach((ser, i) => {
      if (ser.self) return;
      const colour = palette[k % palette.length]; k++;
      const pts = [];
      ser.values.forEach((v, j) => { if (v != null) pts.push(`${X(data.positions[j]).toFixed(1)},${Y(v).toFixed(1)}`); });
      if (pts.length) s += `<polyline class="ln" points="${pts.join(' ')}" stroke="${colour}"/>`;
      const ly = t + 12 + k * 15;
      if (ly < H - 6) s += `<line x1="${l + pw + 10}" x2="${l + pw + 26}" y1="${ly}" y2="${ly}" stroke="${colour}" stroke-width="2.5"/><text class="ax" x="${l + pw + 31}" y="${ly + 3.5}">${esc(clipLabel(ser.name, r - 44))}</text>`;
    });
    const step = niceRound(maxX / 7);
    for (let p = 0; p <= maxX; p += step) s += `<text class="ax" x="${X(p).toFixed(1)}" y="${H - 12}" text-anchor="middle">${fmt(p)}</text>`;
    s += `<text class="ax" x="${l}" y="${t - 4}">identity vs ${esc(clipLabel(data.series[data.refIndex].name, 220))}, ${fmt(data.window)} bp window</text>`;
    return s + '</svg>';
  }

  return { SeqViewer, MapView, TraceView, DotPlotView, treeSVG, radialTreeSVG, gelSVG, lengthsSVG, logoSVG, profileSVG, arcSVG, ribbonSVG, linearMapSVG, similaritySVG, refreshColors, annColor, resColor, alpha, fitText, esc, fmt, colors: () => C };
})();
