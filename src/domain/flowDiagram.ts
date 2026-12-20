export type Flow = { steps: string[]; caption: string };
const start = '% Loom flow v1';
const end = '% End Loom flow';
export function flowError({ steps, caption }: Flow) {
  if (steps.length < 2 || steps.length > 8) return 'Use two to eight steps.';
  if ([...steps, caption].some((s) => !s.trim() || /[\\{}$&%#_^~\r\n]/.test(s)))
    return 'Enter plain text for every step and caption. Use the source editor for TeX commands or special characters.';
  if (steps.some((s) => s.length > 60 || /\S{17}/.test(s)))
    return 'Use at most 60 characters per step and split words longer than 16 characters.';
  if (caption.length > 240) return 'Shorten the caption to 240 characters.';
  return '';
}
export function flowSource(flow: Flow) {
  const error = flowError(flow);
  if (error) throw new Error(error);
  return [
    start,
    '\\begin{figure}[htbp]',
    '\\centering',
    '\\ifdefined\\tagstructbegin',
    '\\tagstructbegin{tag=Figure,alt={' + flow.steps.join(' then ') + '}}',
    '\\tagmcbegin{tag=Figure}',
    '\\fi',
    '\\begin{tikzpicture}[every node/.style={draw,rounded corners,align=center,text width=.72\\linewidth,inner sep=5pt}]',
    ...flow.steps.map(
      (s, i) =>
        '\\node' +
        (i ? '[anchor=north]' : '') +
        ' (step' +
        i +
        ')' +
        (i ? ' at ([yshift=-7mm]step' + (i - 1) + '.south)' : '') +
        ' {' +
        s +
        '};',
    ),
    ...flow.steps
      .slice(1)
      .map((_, i) => '\\draw[->] (step' + i + '.south) -- (step' + (i + 1) + '.north);'),
    '\\end{tikzpicture}',
    '\\ifdefined\\tagstructbegin\\tagmcend\\tagstructend\\fi',
    '\\caption{' + flow.caption + '}',
    '\\ifdefined\\Description\\Description{' + flow.steps.join(' then ') + '}\\fi',
    '\\end{figure}',
    end,
  ].join('\n');
}
// Only round-trip blocks we can reproduce exactly. Never discard hand edits.
export function findFlows(source: string) {
  return [...source.matchAll(/^% Loom flow v1\n[\s\S]{1,4096}?^% End Loom flow$/gm)].flatMap(
    (m) => {
      const steps = [...m[0].matchAll(/^\\node.*?\{([^{}]*)\};$/gm)].map((n) => n[1]);
      const caption = /^\\caption\{([^{}]*)\}$/m.exec(m[0])?.[1] ?? '';
      const flow = { steps, caption };
      return !flowError(flow) && flowSource(flow) === m[0]
        ? [{ flow, from: m.index!, to: m.index! + m[0].length }]
        : [];
    },
  );
}
