# Helix Workbench

A desktop-style molecular biology workbench that runs entirely in the browser — no server, no install.

## Run it

Open `index.html` in Chrome, Edge or Firefox (double-click works). Everything is stored in the browser's IndexedDB;
use **File → Back Up Data** to keep a copy and **File → Restore Backup** to load it on another machine.

## What it does

| Area | Features |
|---|---|
| Workspace | Folder tree with counts/unread, drag-and-drop moving, document table (sortable, resizable columns, filter), undo/redo, back/forward, deleted-items bin, backups |
| Import / export | FASTA, GenBank (with features), FASTQ, ABIF `.ab1` chromatograms, Newick, GFF3 / BED annotations, plain text, paste from clipboard, drag files onto the window; export FASTA, GenBank, FASTQ, Clustal, PHYLIP, NEXUS, Newick, GFF3, BED, CSV, PNG of the view |
| Viewers | Sequence view (zoom, wrap, complement, 3-frame translation, GC graph, annotation lanes, inline editing), **chromatogram view** for `.ab1` traces with quality bars and trim shading, circular plasmid map with unique cutters, linear map with staggered cut-site labels and packed feature lanes, contig view with coverage and disagreement highlighting, alignment view with identity graph, **sequence logo**, **dot plot**, annotations table, restriction-site table, composition and codon usage, protein properties, text view, info/notes, lengths graph, distance matrix, tree view, virtual gel |
| Align / assemble | Map to reference (k-mer seeding + banded semi-global Gotoh alignment), de novo assembly (greedy overlap), centre-star multiple alignment (optionally trying every sequence as the pivot and keeping the best sum-of-pairs score), pairwise alignment, consensus (majority, thresholded or IUPAC ambiguity coded), mask alignment, hand-editing of gaps in the alignment view, and removal of all-gap columns |
| Variants | Per-column allele counts against the contig reference, depth and frequency filters, coding effect (silent / missense / stop gained) read from the enclosing CDS, and one-click annotation |
| Cloning | 55 enzymes including four Type IIS, digests that track real 5′/3′ overhangs, ligation that joins only annealing ends in either orientation, PCR simulation, overlap-directed assembly, virtual gels, and an enzyme chooser that lists what cuts the vector but never the insert |
| Phylogenetics | Neighbor-joining and UPGMA, Jukes-Cantor or p-distance, non-parametric bootstrap support, midpoint and outgroup rooting, ladderising, rectangular and radial layouts |
| Profiles | Build a position-specific scoring matrix from an alignment and scan the workspace with it, so a column the family never varies counts for more than one that drifts; matches are listed, scored in bits above background, and can be annotated where they land |
| Coding sequences | Codon-aware alignment (translate, align the proteins, restore the codons, so every gap lands on a codon boundary), reading-frame detection, and Nei–Gojobori dN/dS with a Jukes-Cantor correction for every pair |
| Comparison | Sliding-window identity against a chosen reference, for spotting a stretch where one sequence alone drops away from the rest |
| Analysis | Primer design with nearest-neighbour Tm plus hairpin, self-dimer and cross-dimer checks, ORF finder, IUPAC motif search, dot plots, local similarity search, annotation transfer, quality trimming, translate / back-translate / reverse complement / extract / concatenate |
| Protein | Isoelectric point, molecular weight, extinction coefficient at 280 nm, GRAVY, aliphatic index, aromaticity, Kyte–Doolittle hydropathy profile, net charge against pH, residue composition, Chou–Fasman secondary structure with a ribbon diagram and propensity plots |
| Structure | Two folding methods for a nucleic region — a Zuker recursion over a nearest-neighbour energy model reporting kcal/mol, or Nussinov maximum weighted pairing for longer stretches — drawn as an arc diagram with dot-bracket notation and a hairpin summary |
| Repeats | Tandem arrays, inverted pairs and dispersed copies, each reported separately because each means something different, with one-click annotation |
| Auto-annotation | Scans both strands for 24 standard cloning elements — promoters, operators, ribosome binding sites, purification and epitope tags, protease sites, recombinase sites, sequencing primer sites |
| Genetic codes | Twelve NCBI translation tables (standard, bacterial, several mitochondrial and nuclear variants), stored per document and used by translation, ORF finding and codon usage |
| Reports | A standalone HTML report of any document — its properties, annotations, unique cutters, protein properties or alignment makeup — styled for the page and for print |
| Online databases | Ten public services, with results rendered in the app's own views rather than handed to a browser tab: **BLAST** and the **Clustal Omega / MUSCLE / MAFFT / Kalign** aligners through the EBI Job Dispatcher; **NCBI Entrez** fetch and search; **UniProt** search and import, features and all; **Ensembl** gene lookup down to a chosen transcript's cDNA, CDS, protein or genomic span; **InterPro** domains and families, which can be written onto the protein as annotations; **AlphaFold** model summaries with their confidence bands; **RCSB PDB** structure metadata; **STRING** interaction partners; **Europe PMC** literature with abstracts |
| Appearance | Light, dark, or follow-system theme (button in the top-right, **View → Theme**, or Ctrl+Shift+L) |

## Files

- `index.html` – layout and icons
- `js/examples.js` – the example project's reference sequences
- `js/online.js` – the public database services
- `app.css` – styles and light/dark colour tokens
- `js/bio.js` – sequence algorithms (parsers, alignment, trees, enzymes, primers)
- `js/store.js` – IndexedDB storage, undo, example data
- `js/viewer.js` – canvas sequence/contig viewer, plasmid map, tree/gel/length SVGs
- `js/ui.js` – application shell (menus, tree, table, tabs, dialogs, shortcuts)
- `js/actions.js` – every menu command and workflow

No build step and no dependencies: the only external resource is the web font, and the app works without it.

## Example project

The workspace opens on a small project built from public reference records in the NCBI
Nucleotide database:

| Document | Source |
|---|---|
| pUC19 | `L09137.2`. That record carries no feature table, so its landmarks — the M13 primer sites, the lac operator and promoter, the polylinker's unique cutters and the open reading frames — are found by this application and labelled as computed. |
| pBR322 | `J01749.1`, with the 48 features of the record itself. |
| GFP coding sequence and protein | the CDS feature of `M62653.1`, *Aequorea victoria*. |
| pUC19-GFP | assembled here: pUC19 and a flanked GFP coding sequence are each cut with EcoRI and BamHI, and the fragments whose overhangs anneal are joined. |
| Sanger reads and the chromatogram | simulated from that construct, and labelled as simulated. |
| 16S rRNA genes | seven RefSeq targeted-loci records — *Escherichia coli*, *Pseudomonas aeruginosa*, *Bacillus subtilis*, *Bacillus cereus*, *Staphylococcus aureus*, *Enterococcus casseliflavus* and the archaeon *Archaeoglobus fulgidus*, which roots the tree. |

## Online tools and where they work

Only services that send CORS headers can be called from a browser. NCBI's own BLAST CGI
sends none, so sequence searching goes through the **EBI Job Dispatcher**, which runs the
same NCBI BLAST binaries and does. EBI asks every caller for a contact address so they can
reach you about heavy use; the app asks you for one, sends it to EBI with the job, and
keeps it in your browser.

Two of the ten — BLAST and the aligners — submit a job and poll for it. The other eight are
plain lookups that answer at once.

**These tools need a page that is allowed to call other sites.** Open `index.html`
yourself, or serve it from your own machine, and they work. Inside a sandboxed frame — a
shared artifact link, for instance — the browser blocks the request before it leaves, and
the app says so rather than failing silently. Everything else works offline either way.

## Limits

- Alignments are center-star (not iterative refinement); multiple alignment is capped at 9,000 residues per sequence.
- SCF traces are not read; `.ab1` is.
- Six-base library elements such as the polyadenylation signal turn up by chance roughly every four kilobases, so element detection leaves anything under eight bases out unless asked.
- Bootstrap resamples columns and rebuilds the whole tree, so a thousand replicates on a large alignment takes a while.
- Free-energy folding is simplified against full Turner 2004: no tetraloop bonuses, dangling ends or coaxial stacking, and wobble stacks use one averaged value. Treat the kcal/mol as an estimate. It is capped at 420 bases; maximum pairing goes to 700.
- Chou–Fasman is a propensity method from the 1970s; treat its output as a first sketch, not a structure.
- dN/dS assumes the alignment is in frame from its first column; run Codon Align first if it is not.
- BLAST and the aligners run on a shared public service under a fair-use policy. Heavy or automated use is throttled at EBI's end, and the app reports what EBI says.
- AlphaFold refuses direct requests for its model files from another page, so the per-residue confidence cannot be charted here. The summary's banded fractions are shown instead, and the model links open at AlphaFold.
- The instability index is not computed — it needs a dipeptide table that is not bundled.
- Similarity search is a local k-mer-seeded Smith–Waterman over the documents in this browser, not a remote database search.
