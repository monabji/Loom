export const sampleChoices = [
  'sample',
  'sample-biber',
  'sample-bibtex',
  'sample-ambiguous',
  'sample-broken',
  'sample-missing-package',
  'sample-multi-file-bibliography',
] as const;
export type SampleChoice = (typeof sampleChoices)[number];
export type SampleEntry = { folder: string; title: string };
export const sampleCatalog = {
  sample: { folder: 'multi-file', title: 'Sample paper' },
  'sample-biber': { folder: 'biber', title: 'References with Biber' },
  'sample-bibtex': { folder: 'bibtex', title: 'References with BibTeX' },
  'sample-ambiguous': { folder: 'ambiguous', title: 'Choose a paper' },
  'sample-broken': { folder: 'broken', title: 'Practice fixing an error' },
  'sample-missing-package': { folder: 'missing-package', title: 'Missing package example' },
  'sample-multi-file-bibliography': {
    folder: 'multi-file-bibliography',
    title: 'Multi-file paper with bibliography',
  },
} as const satisfies Record<SampleChoice, SampleEntry>;
export function sampleForChoice(choice: string): SampleEntry | undefined {
  return Object.hasOwn(sampleCatalog, choice) ? sampleCatalog[choice as SampleChoice] : undefined;
}
