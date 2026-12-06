export type TemplateCategory = 'journal' | 'conference' | 'thesis' | 'accessible' | 'general';
export type TemplateFile = { path: string; text: string };
export type TemplateDefinition = {
  id: string;
  name: string;
  venue: string;
  category: TemplateCategory;
  description: string;
  engine: 'pdflatex' | 'xelatex' | 'lualatex';
  bibliography: 'bibtex' | 'biber' | 'none';
  classFile: string | null;
  classPackage: string | null;
  pageLimit: number | null;
  accessibility: boolean;
  compliance: string[];
  files: TemplateFile[];
  source: string;
};

const BIB = `@article{example2026,
  author = {Example, Ada and Researcher, Grace},
  title = {A Reproducible Starter Reference},
  journal = {Journal of Reproducible Research},
  year = {2026},
  volume = {1},
  number = {1},
  pages = {1--10},
  doi = {10.1000/example.2026.1}
}
`;

const INTRO = `\\section{Introduction}
\\label{sec:introduction}

State the problem, the gap in existing work, and the contribution of this paper.
Cite sources with the citation command required by your venue.

\\section{Method}
\\label{sec:method}

Describe the method so another researcher could reproduce it. Define notation
before using it and keep claims proportional to the evidence.

\\section{Results}
\\label{sec:results}

Report results with uncertainty, sample sizes and the exact procedure used.

\\section{Discussion}
\\label{sec:discussion}

Explain what the results mean, what they do not establish, and the next test.
`;

function article(): TemplateFile[] {
  return [
    {
      path: 'main.tex',
      text: `\\documentclass[11pt]{article}
\\usepackage[T1]{fontenc}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{hyperref}
\\usepackage{booktabs}
\\usepackage{natbib}

\\title{A Clear and Reproducible Title}
\\author{Ada Example \\\\ Example University \\\\ \\texttt{ada@example.edu}}
\\date{\\today}

\\begin{document}
\\maketitle

\\begin{abstract}
Write the question, method, main result and limitation in one paragraph.
\\end{abstract}

\\input{sections/introduction}

\\bibliographystyle{plainnat}
\\bibliography{references}

\\end{document}
`,
    },
    { path: 'sections/introduction.tex', text: INTRO },
    { path: 'references.bib', text: BIB },
  ];
}

function ieee(): TemplateFile[] {
  return [
    {
      path: 'main.tex',
      text: `% !TEX program = pdflatex
% IEEE conference starter. Install IEEEtran from CTAN or your TeX distribution.
\\documentclass[conference]{IEEEtran}
\\IEEEoverridecommandlockouts
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{booktabs}
\\usepackage{cite}

\\title{A Concise Title for an IEEE Conference Paper}
\\author{\\IEEEauthorblockN{Ada Example}
\\IEEEauthorblockA{Example University\\\\
Email: ada@example.edu}}

\\begin{document}
\\maketitle

\\begin{abstract}
The abstract states the problem, approach, quantitative result and conclusion in
150--250 words. Do not cite references here.
\\end{abstract}

\\begin{IEEEkeywords}
reproducibility, scientific writing, LaTeX
\\end{IEEEkeywords}

\\input{sections/introduction}

\\bibliographystyle{IEEEtran}
\\bibliography{references}

\\end{document}
`,
    },
    { path: 'sections/introduction.tex', text: INTRO },
    { path: 'references.bib', text: BIB },
  ];
}

function acm(): TemplateFile[] {
  return [
    {
      path: 'main.tex',
      text: `% ACM SIGCONF starter. Install acmart from CTAN.
\\documentclass[sigconf,nonacm]{acmart}
\\usepackage{booktabs}

\\title{A Concise Title for an ACM Paper}
\\author{Ada Example}
\\affiliation{%
  \\institution{Example University}
  \\city{City}
  \\country{Country}}
\\email{ada@example.edu}

\\begin{document}
\\begin{abstract}
State the problem, the approach and the main result. Keep the abstract factual.
\\end{abstract}

\\keywords{reproducibility, scientific writing, LaTeX}

\\maketitle

\\input{sections/introduction}

\\bibliographystyle{ACM-Reference-Format}
\\bibliography{references}

\\end{document}
`,
    },
    { path: 'sections/introduction.tex', text: INTRO },
    { path: 'references.bib', text: BIB },
  ];
}

function elsevier(): TemplateFile[] {
  return [
    {
      path: 'main.tex',
      text: `% Elsevier preprint starter. Install elsarticle from CTAN.
\\documentclass[preprint,12pt]{elsarticle}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{booktabs}

\\journal{Journal Name}

\\begin{document}
\\begin{frontmatter}

\\title{A Concise Title for an Elsevier Submission}
\\author[1]{Ada Example}
\\affiliation[1]{organization={Example University},
  addressline={Street},
  city={City},
  postcode={00000},
  country={Country}}
\\ead{ada@example.edu}

\\begin{abstract}
State the question, method, principal finding and limitation.
\\end{abstract}

\\begin{keyword}
reproducibility \\sep scientific writing \\sep LaTeX
\\end{keyword}

\\end{frontmatter}

\\input{sections/introduction}

\\bibliographystyle{elsarticle-num}
\\bibliography{references}

\\end{document}
`,
    },
    { path: 'sections/introduction.tex', text: INTRO },
    { path: 'references.bib', text: BIB },
  ];
}

function springer(): TemplateFile[] {
  return [
    {
      path: 'main.tex',
      text: `% Springer Nature starter. Install sn-jnl from CTAN or the journal template pack.
\\documentclass[sn-mathphys-num]{sn-jnl}
\\usepackage{graphicx}
\\usepackage{amsmath,amssymb}
\\usepackage{booktabs}

\\title{A Concise Title for a Springer Nature Submission}
\\author*[1]{\\fnm{Ada}\\sur{Example}}
\\affil*[1]{\\orgname{Example University}, \\orgaddress{\\street{Street}, \\city{City}, \\country{Country}}}
\\email{ada@example.edu}

\\abstract{State the question, method, principal finding and limitation.}

\\keywords{Reproducibility, Scientific writing, LaTeX}

\\begin{document}
\\maketitle

\\input{sections/introduction}

\\backmatter
\\bmhead{Acknowledgements}
Thank collaborators and funders here.

\\bibliography{references}

\\end{document}
`,
    },
    { path: 'sections/introduction.tex', text: INTRO },
    { path: 'references.bib', text: BIB },
  ];
}

function nature(): TemplateFile[] {
  return [
    {
      path: 'main.tex',
      text: `% Nature-style starter. Nature does not publish a general LaTeX class; this
% article-class layout follows the public formatting guidance. Always check the
% current guide for authors before submission.
\\documentclass[11pt]{article}
\\usepackage[T1]{fontenc}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{booktabs}
\\usepackage[numbers,sort&compress]{natbib}
\\usepackage{hyperref}

\\title{A Nature-Style Manuscript}
\\author{Ada Example\\textsuperscript{1} \\and Grace Researcher\\textsuperscript{2}}
\\date{}
\\begin{document}
\\maketitle
\\begin{center}\\small
\\textsuperscript{1}Example University \\quad \\textsuperscript{2}Second Institute
\\end{center}

\\section*{Abstract}
One paragraph: the question, what was done, the principal result and why it matters.
\\section*{Main}
\\input{sections/introduction}

\\section*{Methods}
Describe materials, procedures, statistics and reproducibility.

\\section*{Data availability}
State where data and code are available.

\\bibliographystyle{naturemag}
\\bibliography{references}
\\end{document}
`,
    },
    { path: 'sections/introduction.tex', text: INTRO },
    { path: 'references.bib', text: BIB },
  ];
}

function thesisReport(): TemplateFile[] {
  return [
    {
      path: 'main.tex',
      text: `\\documentclass[12pt,oneside]{report}
\\usepackage[T1]{fontenc}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{booktabs}
\\usepackage{hyperref}
\\usepackage{natbib}

\\title{Thesis Title}
\\author{Ada Example}
\\date{\\today}

\\begin{document}
\\maketitle
\\tableofcontents
\\listoffigures
\\listoftables

\\include{chapters/introduction}
\\include{chapters/methods}
\\include{chapters/results}
\\include{chapters/conclusion}

\\bibliographystyle{plainnat}
\\bibliography{references}
\\end{document}
`,
    },
    {
      path: 'chapters/introduction.tex',
      text: `\\chapter{Introduction}
\\label{ch:introduction}
Motivate the thesis, define the research questions and summarise contributions.
`,
    },
    {
      path: 'chapters/methods.tex',
      text: `\\chapter{Methods}
\\label{ch:methods}
Describe the design so another researcher can reproduce it.
`,
    },
    {
      path: 'chapters/results.tex',
      text: `\\chapter{Results}
\\label{ch:results}
Report results, uncertainty and the analysis procedure.
`,
    },
    {
      path: 'chapters/conclusion.tex',
      text: `\\chapter{Conclusion}
\\label{ch:conclusion}
Answer the research questions and state the limitations.
`,
    },
    { path: 'references.bib', text: BIB },
  ];
}

function thesisMemoir(): TemplateFile[] {
  const report = thesisReport();
  const main = report[0]!;
  return [
    {
      ...main,
      text: main.text
        .replace('\\documentclass[12pt,oneside]{report}', '\\documentclass[12pt,oneside]{memoir}')
        .replace('\\tableofcontents', '\\tableofcontents*')
        .replace('\\include{chapters/', '\\include{chapters/'),
    },
    ...report.slice(1),
  ];
}

function accessible(): TemplateFile[] {
  return [
    {
      path: 'main.tex',
      text: `% Accessible PDF preset: LuaLaTeX, TeX Live 2025+, tagged PDF/UA-2.
% !TEX program = lualatex
\\DocumentMetadata{
  lang=en-US,
  pdfversion=2.0,
  pdfstandard=ua-2,
  tagging=on,
  testphase={phase-III,math,table,title}
}
\\documentclass[11pt]{article}
\\usepackage{fontspec}
\\usepackage{unicode-math}
\\usepackage{graphicx}
\\usepackage{hyperref}
\\usepackage{booktabs}
\\usepackage{natbib}

\\title{An Accessible Research Article}
\\author{Ada Example}
\\date{\\today}

\\begin{document}
\\maketitle
\\begin{abstract}
Every figure needs alt text and every heading must be a real section command.
\\end{abstract}

\\section{Introduction}
\\label{sec:introduction}
Write clear prose. Avoid using color alone to convey meaning.

% Add your figure here. The alt key is read by the tagging project and is
% required for an accessible PDF. Replace the path with a real file.
% \\begin{figure}
%   \\centering
%   \\includegraphics[width=0.6\\linewidth,alt={A bar chart showing the treatment effect rising from left to right.}]{figures/example.pdf}
%   \\caption{A figure with descriptive alt text.}
%   \\label{fig:example}
% \\end{figure}

\\bibliographystyle{plainnat}
\\bibliography{references}
\\end{document}
`,
    },
    { path: 'references.bib', text: BIB },
    {
      path: 'figures/README.md',
      text: `Add a vector PDF or high-resolution PNG here, update the comment block in
main.tex, and write alt text that conveys the same information as the figure.
`,
    },
  ];
}

const DEFS: TemplateDefinition[] = [
  {
    id: 'article',
    name: 'Clean article',
    venue: 'General',
    category: 'general',
    description: 'A minimal, compilable article with sections and a bibliography.',
    engine: 'pdflatex',
    bibliography: 'bibtex',
    classFile: null,
    classPackage: null,
    pageLimit: null,
    accessibility: false,
    compliance: ['Uses standard article class', 'Bibliography included'],
    files: article(),
    source: 'Loom',
  },
  {
    id: 'ieee-conference',
    name: 'IEEE conference',
    venue: 'IEEE',
    category: 'conference',
    description: 'IEEEtran conference layout with abstract, index terms and IEEE bibliography.',
    engine: 'pdflatex',
    bibliography: 'bibtex',
    classFile: 'IEEEtran.cls',
    classPackage: 'IEEEtran',
    pageLimit: 8,
    accessibility: false,
    compliance: [
      'IEEEtran class installed',
      'Abstract 150–250 words',
      'Index Terms present',
      'Biographies for final submission',
      'PDF checked with IEEE PDF eXpress',
    ],
    files: ieee(),
    source: 'IEEE author guidance (public template structure)',
  },
  {
    id: 'acm-sigconf',
    name: 'ACM SIGCONF',
    venue: 'ACM',
    category: 'conference',
    description: 'acmart sigconf layout with structured authors, abstract and keywords.',
    engine: 'pdflatex',
    bibliography: 'bibtex',
    classFile: 'acmart.cls',
    classPackage: 'acmart',
    pageLimit: null,
    accessibility: false,
    compliance: [
      'acmart class installed',
      'Abstract and CCS concepts added for final submission',
      'ACM Reference Format present',
      'PDF checked with ACM e-Rights',
    ],
    files: acm(),
    source: 'ACM Primary Article Template (public structure)',
  },
  {
    id: 'elsevier',
    name: 'Elsevier preprint',
    venue: 'Elsevier',
    category: 'journal',
    description: 'elsarticle preprint with front matter, keywords and numeric references.',
    engine: 'pdflatex',
    bibliography: 'bibtex',
    classFile: 'elsarticle.cls',
    classPackage: 'elsarticle',
    pageLimit: null,
    accessibility: false,
    compliance: [
      'elsarticle class installed',
      'Highlights and graphical abstract prepared in the submission system',
      'Declaration of interest statement added',
      'CRediT author statement added',
    ],
    files: elsevier(),
    source: 'Elsevier LaTeX template (public structure)',
  },
  {
    id: 'springer-nature',
    name: 'Springer Nature',
    venue: 'Springer Nature',
    category: 'journal',
    description: 'sn-jnl layout with structured authors, abstract and back matter.',
    engine: 'pdflatex',
    bibliography: 'bibtex',
    classFile: 'sn-jnl.cls',
    classPackage: 'sn-jnl',
    pageLimit: null,
    accessibility: false,
    compliance: [
      'sn-jnl class installed',
      'Journal-specific option selected',
      'Author ORCIDs supplied where required',
      'Declarations and data availability completed',
    ],
    files: springer(),
    source: 'Springer Nature LaTeX template (public structure)',
  },
  {
    id: 'nature-style',
    name: 'Nature-style manuscript',
    venue: 'Nature portfolio',
    category: 'journal',
    description:
      'Article layout following Nature formatting guidance; Nature does not publish a general class.',
    engine: 'pdflatex',
    bibliography: 'bibtex',
    classFile: null,
    classPackage: null,
    pageLimit: null,
    accessibility: false,
    compliance: [
      'Check the current guide for authors',
      'Abstract is one paragraph',
      'Methods section present',
      'Data and code availability statements present',
      'Reporting summary completed',
    ],
    files: nature(),
    source: 'Nature formatting guidance',
  },
  {
    id: 'thesis-report',
    name: 'Thesis (report)',
    venue: 'University thesis',
    category: 'thesis',
    description: 'Chapter-based report class with front matter and per-chapter files.',
    engine: 'pdflatex',
    bibliography: 'bibtex',
    classFile: null,
    classPackage: null,
    pageLimit: null,
    accessibility: false,
    compliance: [
      'Replace with your university class if one is required',
      'Check margin, font and binding rules',
      'Add declaration and acknowledgements pages',
    ],
    files: thesisReport(),
    source: 'Loom',
  },
  {
    id: 'thesis-memoir',
    name: 'Thesis (memoir)',
    venue: 'University thesis',
    category: 'thesis',
    description: 'Memoir class for longer theses with flexible front matter.',
    engine: 'pdflatex',
    bibliography: 'bibtex',
    classFile: 'memoir.cls',
    classPackage: 'memoir',
    pageLimit: null,
    accessibility: false,
    compliance: [
      'memoir class installed',
      'Check your university’s required class and margins',
      'Add declaration and acknowledgements pages',
    ],
    files: thesisMemoir(),
    source: 'Loom',
  },
  {
    id: 'accessible-article',
    name: 'Accessible article (PDF/UA-2)',
    venue: 'Accessibility first',
    category: 'accessible',
    description:
      'LuaLaTeX, TeX Live 2025+, \\DocumentMetadata, tagged PDF/UA-2 and alt-text examples.',
    engine: 'lualatex',
    bibliography: 'bibtex',
    classFile: null,
    classPackage: null,
    pageLimit: null,
    accessibility: true,
    compliance: [
      'TeX Live 2025 or newer',
      'LuaLaTeX engine',
      '\\DocumentMetadata with tagging enabled',
      'Alt text on every figure',
      'veraPDF PDF/UA-2 check',
    ],
    files: accessible(),
    source: 'LaTeX tagging project guidance',
  },
];

export const TEMPLATES: TemplateDefinition[] = DEFS;

export function templateById(id: string): TemplateDefinition | undefined {
  return TEMPLATES.find((template) => template.id === id);
}

export function templateMetadata() {
  return TEMPLATES.map(({ files, source: _source, ...template }) => ({
    ...template,
    fileCount: files.length,
    filePaths: files.map((file) => file.path),
  }));
}

export type TemplateMetadata = ReturnType<typeof templateMetadata>[number];
