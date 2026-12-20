/* Helix Workbench — public database services.

   Everything here talks to a public endpoint that sends CORS headers, because a browser
   cannot reach one that does not. NCBI's own BLAST CGI sends none, so sequence searching
   goes through the EBI Job Dispatcher, which runs NCBI BLAST and does.

   A sandboxed page (the artifact preview, for instance) blocks these requests at the
   content-security-policy level, and the browser reports that the same way it reports a
   dead network. `probe()` tells the two apart well enough to say something useful. */
'use strict';
const Online = (() => {
  const NCBI = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
  const UNIPROT = 'https://rest.uniprot.org';
  const PDB = 'https://data.rcsb.org/rest/v1/core';
  const EBI_TOOLS = 'https://www.ebi.ac.uk/Tools/services/rest';
  const EBI = `${EBI_TOOLS}/ncbiblast`;
  const INTERPRO = 'https://www.ebi.ac.uk/interpro/api';
  const ALPHAFOLD = 'https://alphafold.ebi.ac.uk/api';
  const EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest';
  const ENSEMBL = 'https://rest.ensembl.org';
  const STRING = 'https://string-db.org/api';

  let reachable = null;
  const listeners = new Set();
  const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
  const announce = () => listeners.forEach(f => { try { f(reachable); } catch (e) { console.error(e); } });

  class OfflineError extends Error {
    constructor(host) {
      super(`This copy of Helix Workbench cannot reach ${host}. A page served inside a sandboxed frame — the shared artifact link, for one — is not allowed to call other sites, so the online tools only work when you open index.html yourself or serve it from your own machine. Everything else in the app works offline either way.`);
      this.name = 'OfflineError';
      this.offline = true;
    }
  }

  async function request(url, opt = {}) {
    let res;
    try {
      res = await fetch(url, { ...opt, mode: 'cors' });
    } catch (e) {
      reachable = false; announce();
      throw new OfflineError(new URL(url).host);
    }
    if (!res.ok) {
      const body = (await res.text().catch(() => '')).slice(0, 400);
      throw new Error(`${new URL(url).host} answered ${res.status}${body ? `: ${body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}` : ''}`);
    }
    reachable = true; announce();
    return res;
  }
  const getText = async (url, opt) => (await request(url, opt)).text();
  const getJSON = async (url, opt) => (await request(url, { ...opt, headers: { Accept: 'application/json', ...(opt && opt.headers) } })).json();

  // One cheap call that proves the browser is allowed out at all.
  async function probe() {
    try { await getText(`${NCBI}/einfo.fcgi?retmode=json`); return true; }
    catch (e) { return false; }
  }
  const isReachable = () => reachable;

  // ---------- NCBI Entrez ----------
  const ENTREZ_DBS = [['nuccore', 'Nucleotide'], ['protein', 'Protein'], ['gene', 'Gene'], ['pubmed', 'PubMed']];
  async function ncbiSearch(term, db = 'nuccore', limit = 25) {
    const s = await getJSON(`${NCBI}/esearch.fcgi?db=${db}&term=${encodeURIComponent(term)}&retmax=${limit}&retmode=json`);
    const ids = (s.esearchresult && s.esearchresult.idlist) || [];
    const total = Number((s.esearchresult && s.esearchresult.count) || 0);
    if (!ids.length) return { total, records: [] };
    const sum = await getJSON(`${NCBI}/esummary.fcgi?db=${db}&id=${ids.join(',')}&retmode=json`);
    const r = sum.result || {};
    return {
      total,
      records: (r.uids || []).map(uid => {
        const x = r[uid] || {};
        return {
          uid,
          accession: x.accessionversion || x.caption || uid,
          title: x.title || x.description || x.name || '(untitled)',
          organism: x.organism || '',
          length: x.slen || x.genomicinfo?.[0]?.chrstop || null,
          updated: x.updatedate || x.createdate || '',
        };
      }),
    };
  }
  // GenBank for nucleotides, FASTA for everything else; both parse with the usual readers.
  async function ncbiFetch(accessions, db = 'nuccore') {
    const ids = (Array.isArray(accessions) ? accessions : String(accessions).split(/[\s,]+/)).filter(Boolean);
    if (!ids.length) throw new Error('Give at least one accession.');
    if (ids.length > 50) throw new Error('Fetch at most fifty accessions at a time.');
    const type = db === 'nuccore' ? 'gbwithparts' : 'fasta';
    const text = await getText(`${NCBI}/efetch.fcgi?db=${db}&id=${encodeURIComponent(ids.join(','))}&rettype=${type}&retmode=text`);
    if (/^\s*$/.test(text)) throw new Error('NCBI returned nothing for those accessions.');
    if (/<ERROR>/i.test(text)) throw new Error(text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300));
    return text;
  }

  // ---------- UniProt ----------
  async function uniprotSearch(query, limit = 25) {
    const fields = 'accession,id,protein_name,gene_names,organism_name,length,reviewed';
    const d = await getJSON(`${UNIPROT}/uniprotkb/search?query=${encodeURIComponent(query)}&format=json&size=${limit}&fields=${fields}`);
    return (d.results || []).map(r => ({
      accession: r.primaryAccession,
      id: r.uniProtkbId,
      name: r.proteinDescription?.recommendedName?.fullName?.value
        || r.proteinDescription?.submissionNames?.[0]?.fullName?.value || '(unnamed)',
      gene: (r.genes || []).map(g => g.geneName?.value).filter(Boolean).join(', '),
      organism: r.organism?.scientificName || '',
      length: r.sequence?.length || null,
      reviewed: r.entryType === 'UniProtKB reviewed (Swiss-Prot)',
    }));
  }
  const uniprotFasta = acc => getText(`${UNIPROT}/uniprotkb/${encodeURIComponent(acc)}.fasta`);
  async function uniprotEntry(acc) {
    const want = ['ft_domain', 'ft_binding', 'ft_act_site', 'ft_signal', 'ft_transmem', 'ft_region', 'ft_motif', 'ft_site',
      'ft_mod_res', 'ft_crosslnk', 'ft_disulfid', 'ft_carbohyd', 'ft_lipid', 'ft_chain', 'ft_peptide', 'ft_propep',
      'ft_repeat', 'ft_zn_fing', 'ft_dna_bind', 'ft_coiled', 'ft_var_seq', 'ft_variant'].join(',');
    const d = await getJSON(`${UNIPROT}/uniprotkb/${encodeURIComponent(acc)}.json?fields=accession,id,protein_name,gene_names,organism_name,sequence,cc_function,xref_pdb,keyword,${want}`);
    const TYPE = {
      Domain: 'Domain', Region: 'Region', Motif: 'misc_feature', Repeat: 'repeat_region',
      'Binding site': 'binding_site', 'Active site': 'misc_binding', Site: 'misc_binding',
      Signal: 'sig_peptide', Transmembrane: 'transmembrane', 'Coiled coil': 'coiled_coil',
      'Zinc finger': 'zn_fing', 'DNA binding': 'misc_binding', Chain: 'mat_peptide', Peptide: 'mat_peptide',
      Propeptide: 'propeptide', 'Modified residue': 'modified_residue', 'Cross-link': 'misc_feature',
      'Disulfide bond': 'disulfide', Glycosylation: 'glycosylation', Lipidation: 'lipidation',
      'Natural variant': 'variation', 'Alternative sequence': 'variation',
    };
    const features = (d.features || []).map(f => ({
      name: (f.description || f.type).slice(0, 80),
      type: TYPE[f.type] || 'misc_feature',
      start: (f.location?.start?.value || 1) - 1,
      end: f.location?.end?.value || f.location?.start?.value || 1,
      strand: 0,
      qualifiers: { note: f.type },
    })).filter(f => f.end > f.start);
    return {
      accession: d.primaryAccession,
      id: d.uniProtkbId,
      name: d.proteinDescription?.recommendedName?.fullName?.value || '(unnamed)',
      gene: (d.genes || []).map(g => g.geneName?.value).filter(Boolean).join(', '),
      organism: d.organism?.scientificName || '',
      sequence: d.sequence?.value || '',
      features,
      function: (d.comments || []).filter(c => c.commentType === 'FUNCTION').flatMap(c => (c.texts || []).map(t => t.value)).join(' '),
      keywords: (d.keywords || []).map(k => k.name),
      pdb: (d.uniProtKBCrossReferences || []).filter(x => x.database === 'PDB').map(x => ({
        id: x.id,
        method: (x.properties || []).find(p => p.key === 'Method')?.value || '',
        resolution: (x.properties || []).find(p => p.key === 'Resolution')?.value || '',
        chains: (x.properties || []).find(p => p.key === 'Chains')?.value || '',
      })),
    };
  }

  // ---------- RCSB PDB ----------
  async function pdbEntry(id) {
    const d = await getJSON(`${PDB}/entry/${encodeURIComponent(id)}`);
    return {
      id: d.rcsb_id || id,
      title: d.struct?.title || '',
      method: (d.exptl || []).map(e => e.method).join(', '),
      resolution: (d.rcsb_entry_info?.resolution_combined || [])[0] ?? null,
      deposited: d.rcsb_accession_info?.deposit_date?.slice(0, 10) || '',
      polymers: d.rcsb_entry_info?.polymer_entity_count_protein ?? null,
      weight: d.rcsb_entry_info?.molecular_weight ?? null,
      doi: d.rcsb_primary_citation?.pdbx_database_id_doi || '',
      citation: d.rcsb_primary_citation?.title || '',
    };
  }

  // ---------- BLAST, through the EBI Job Dispatcher ----------
  // NCBI's own CGI sends no CORS headers, so the browser cannot call it. EBI runs the same
  // NCBI BLAST binaries and does send them.
  let paramCache = null;
  async function blastParameters() {
    if (paramCache) return paramCache;
    const read = async name => {
      const d = await getJSON(`${EBI}/parameterdetails/${name}`);
      return (d.values?.values || []).map(v => ({
        value: v.value,
        label: v.label || v.value,
        contexts: ((v.properties?.properties || []).find(p => p.key === 'contexts')?.value || '').split(',').filter(Boolean),
      }));
    };
    const [programs, databases] = await Promise.all([read('program'), read('database')]);
    paramCache = { programs, databases };
    return paramCache;
  }
  const PROGRAM_FOR = { dna: ['blastn', 'tblastx', 'tblastn'], protein: ['blastp', 'blastx'] };
  async function blastSubmit(opt) {
    const required = ['email', 'sequence', 'program', 'database', 'stype'];
    for (const k of required) if (!opt[k]) throw new Error(`BLAST needs ${k}.`);
    const body = new URLSearchParams();
    body.set('email', opt.email);
    body.set('program', opt.program);
    body.set('stype', opt.stype);
    body.set('sequence', opt.sequence);
    body.set('exp', String(opt.exp ?? '1e-5'));
    body.set('alignments', String(opt.hits ?? 50));
    body.set('scores', String(opt.hits ?? 50));
    if (opt.title) body.set('title', opt.title);
    for (const db of [].concat(opt.database)) body.append('database', db);
    const id = (await getText(`${EBI}/run`, { method: 'POST', body })).trim();
    if (!/^ncbiblast-/.test(id)) throw new Error(id.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400) || 'EBI did not return a job id.');
    return id;
  }
  const blastStatus = id => getText(`${EBI}/status/${encodeURIComponent(id)}`).then(t => t.trim());
  const blastResultTypes = id => getJSON(`${EBI}/resulttypes/${encodeURIComponent(id)}`).then(d => (d.types?.types || d.types || []).map(t => t.identifier || t));
  const blastResult = (id, type = 'out') => getText(`${EBI}/result/${encodeURIComponent(id)}/${type}`);
  // Poll until the job settles. `onTick` reports elapsed seconds so a dialog can count up.
  async function blastWait(id, { onTick, signal, interval = 3000, timeout = 600000 } = {}) {
    const began = Date.now();
    for (;;) {
      if (signal && signal.aborted) throw new Error('Search cancelled.');
      const state = await blastStatus(id);
      if (state === 'FINISHED') return state;
      if (state === 'ERROR' || state === 'FAILURE' || state === 'NOT_FOUND') throw new Error(`EBI reported the job as ${state}.`);
      if (Date.now() - began > timeout) throw new Error(`The job is still ${state} after ${Math.round(timeout / 60000)} minutes. It keeps running at EBI — its id is ${id}.`);
      onTick && onTick(Math.round((Date.now() - began) / 1000), state);
      await new Promise(r => setTimeout(r, interval));
    }
  }
  // The JSON result is preferred; anything unexpected falls back to the plain report so the
  // user still sees what BLAST said rather than a parser error.
  function parseBlastJSON(text) {
    let d;
    try { d = JSON.parse(text); } catch (e) { return null; }
    const hits = d?.hits;
    if (!Array.isArray(hits)) return null;
    return hits.map(h => {
      const hsps = h.hit_hsps || [];
      const best = hsps[0] || {};
      return {
        id: h.hit_acc || h.hit_id || '',
        db: h.hit_db || '',
        description: h.hit_desc || '',
        organism: h.hit_os || '',
        length: h.hit_len || null,
        score: best.hsp_bit_score ?? best.hsp_score ?? null,
        evalue: best.hsp_expect ?? null,
        identity: best.hsp_identity != null ? Number(best.hsp_identity) / 100 : null,
        positives: best.hsp_positive != null ? Number(best.hsp_positive) / 100 : null,
        gaps: best.hsp_gaps ?? 0,
        alignLength: best.hsp_align_len ?? null,
        queryFrom: best.hsp_query_from ?? null,
        queryTo: best.hsp_query_to ?? null,
        hitFrom: best.hsp_hit_from ?? null,
        hitTo: best.hsp_hit_to ?? null,
        strand: best.hsp_strand || '',
        querySeq: best.hsp_qseq || '',
        midline: best.hsp_mseq || '',
        hitSeq: best.hsp_hseq || '',
      };
    });
  }


  // ---------- InterPro: domains and families for a protein ----------
  async function interproFor(accession) {
    const d = await getJSON(`${INTERPRO}/entry/all/protein/uniprot/${encodeURIComponent(accession)}/?page_size=100`);
    const out = [];
    for (const r of d.results || []) {
      const m = r.metadata || {};
      const locations = (r.proteins?.[0]?.entry_protein_locations) || [];
      const spans = locations.flatMap(l => (l.fragments || []).map(f => [f.start, f.end])).filter(([a, b]) => b > a);
      out.push({
        database: m.source_database || '',
        accession: m.accession || '',
        type: (m.type || '').replace(/_/g, ' '),
        name: m.name || m.accession || '(unnamed)',
        spans,
      });
    }
    out.sort((a, b) => (a.database === 'interpro' ? -1 : b.database === 'interpro' ? 1 : a.database.localeCompare(b.database)) || (a.spans[0]?.[0] ?? 0) - (b.spans[0]?.[0] ?? 0));
    return out;
  }

  // ---------- AlphaFold: model summary ----------
  // The model files themselves answer 403 to a direct request, so there is no per-residue
  // confidence to read here; the summary's banded fractions are what the API will give.
  async function alphafoldFor(accession) {
    const list = await getJSON(`${ALPHAFOLD}/prediction/${encodeURIComponent(accession)}`);
    const d = Array.isArray(list) ? list[0] : list;
    if (!d) throw new Error(`AlphaFold has no model for ${accession}.`);
    return {
      entryId: d.entryId, uniprot: d.uniprotAccession, gene: d.gene || '',
      description: d.uniprotDescription || '', organism: d.organismScientificName || '',
      version: d.latestVersion, created: (d.modelCreatedDate || '').slice(0, 10),
      tool: d.toolUsed || '', length: (d.uniprotSequence || d.sequence || '').length,
      sequence: d.uniprotSequence || d.sequence || '',
      meanPlddt: d.globalMetricValue ?? null,
      bands: {
        veryHigh: d.fractionPlddtVeryHigh ?? null, confident: d.fractionPlddtConfident ?? null,
        low: d.fractionPlddtLow ?? null, veryLow: d.fractionPlddtVeryLow ?? null,
      },
      pageUrl: `https://alphafold.ebi.ac.uk/entry/${encodeURIComponent(d.uniprotAccession || accession)}`,
      modelUrl: d.pdbUrl || '', cifUrl: d.cifUrl || '', paeUrl: d.paeImageUrl || '',
    };
  }

  // ---------- Europe PMC: literature ----------
  async function literature(query, limit = 25) {
    const d = await getJSON(`${EPMC}/search?query=${encodeURIComponent(query)}&format=json&pageSize=${limit}&resultType=core`);
    const list = d.resultList?.result || [];
    return {
      total: d.hitCount || 0,
      papers: list.map(r => ({
        id: r.pmid || r.id || '',
        doi: r.doi || '',
        title: r.title || '',
        authors: r.authorString || '',
        journal: r.journalInfo?.journal?.title || r.bookOrReportDetails?.publisher || '',
        year: r.pubYear || '',
        cited: r.citedByCount ?? 0,
        open: r.isOpenAccess === 'Y',
        abstract: (r.abstractText || '').replace(/<[^>]+>/g, ''),
        url: r.pmid ? `https://europepmc.org/article/MED/${r.pmid}` : r.doi ? `https://doi.org/${r.doi}` : '',
      })),
    };
  }

  // ---------- Ensembl ----------
  const ENSEMBL_SPECIES = ['homo_sapiens', 'mus_musculus', 'rattus_norvegicus', 'danio_rerio', 'drosophila_melanogaster',
    'caenorhabditis_elegans', 'saccharomyces_cerevisiae', 'arabidopsis_thaliana', 'gallus_gallus', 'bos_taurus', 'sus_scrofa', 'xenopus_tropicalis'];
  async function ensemblGene(symbol, species = 'homo_sapiens') {
    const d = await getJSON(`${ENSEMBL}/lookup/symbol/${encodeURIComponent(species)}/${encodeURIComponent(symbol)}?expand=1`);
    return {
      id: d.id, name: d.display_name || symbol, description: d.description || '',
      biotype: d.biotype || '', species: d.species || species,
      chromosome: d.seq_region_name || '', start: d.start, end: d.end, strand: d.strand,
      assembly: d.assembly_name || '',
      transcripts: (d.Transcript || []).map(t => ({
        id: t.id, name: t.display_name || t.id, biotype: t.biotype,
        length: Math.abs((t.end || 0) - (t.start || 0)) + 1,
        canonical: t.is_canonical === 1, protein: t.Translation?.id || '',
      })),
    };
  }
  const ensemblSequence = (id, type = 'genomic') =>
    getText(`${ENSEMBL}/sequence/id/${encodeURIComponent(id)}?type=${type}&content-type=text/x-fasta`);

  // ---------- STRING: interaction partners ----------
  async function stringPartners(identifier, species = 9606, limit = 25) {
    const d = await getJSON(`${STRING}/json/interaction_partners?identifiers=${encodeURIComponent(identifier)}&species=${species}&limit=${limit}`);
    if (!Array.isArray(d) || !d.length) throw new Error(`STRING knows no partners for "${identifier}" in that species.`);
    return d.map(r => ({
      partner: r.preferredName_B, id: r.stringId_B,
      score: Number(r.score) || 0,
      experimental: Number(r.escore) || 0, database: Number(r.dscore) || 0,
      coexpression: Number(r.ascore) || 0, textmining: Number(r.tscore) || 0,
    })).sort((a, b) => b.score - a.score);
  }

  // ---------- alignment as a service, through the same Job Dispatcher ----------
  const ALIGN_TOOLS = [['clustalo', 'Clustal Omega'], ['muscle', 'MUSCLE'], ['mafft', 'MAFFT'], ['kalign', 'Kalign']];
  async function alignSubmit(tool, opt) {
    if (!opt.email) throw new Error('EBI requires a contact address.');
    if (!opt.sequence) throw new Error('Nothing to align.');
    const body = new URLSearchParams();
    body.set('email', opt.email);
    body.set('sequence', opt.sequence);
    body.set('stype', opt.stype || 'dna');
    if (opt.title) body.set('title', opt.title);
    if (tool === 'clustalo') body.set('outfmt', 'fa');
    const id = (await getText(`${EBI_TOOLS}/${tool}/run`, { method: 'POST', body })).trim();
    if (!new RegExp(`^${tool}-`).test(id)) throw new Error(id.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400) || 'EBI did not return a job id.');
    return id;
  }
  const jobStatus = (tool, id) => getText(`${EBI_TOOLS}/${tool}/status/${encodeURIComponent(id)}`).then(t => t.trim());
  const jobResult = (tool, id, type) => getText(`${EBI_TOOLS}/${tool}/result/${encodeURIComponent(id)}/${type}`);
  async function jobWait(tool, id, { onTick, interval = 3000, timeout = 600000 } = {}) {
    const began = Date.now();
    for (;;) {
      const state = await jobStatus(tool, id);
      if (state === 'FINISHED') return state;
      if (state === 'ERROR' || state === 'FAILURE' || state === 'NOT_FOUND') throw new Error(`EBI reported the job as ${state}.`);
      if (Date.now() - began > timeout) throw new Error(`Still ${state} after ${Math.round(timeout / 60000)} minutes; the job id is ${id}.`);
      onTick && onTick(Math.round((Date.now() - began) / 1000), state);
      await new Promise(r => setTimeout(r, interval));
    }
  }

  return {
    probe, isReachable, onChange, OfflineError,
    ncbiSearch, ncbiFetch, ENTREZ_DBS,
    uniprotSearch, uniprotFasta, uniprotEntry,
    pdbEntry,
    blastParameters, blastSubmit, blastStatus, blastResult, blastResultTypes, blastWait, parseBlastJSON, PROGRAM_FOR,
    interproFor, alphafoldFor, literature, ensemblGene, ensemblSequence, ENSEMBL_SPECIES, stringPartners,
    ALIGN_TOOLS, alignSubmit, jobStatus, jobResult, jobWait,
  };
})();
