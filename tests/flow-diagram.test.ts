import { it, expect } from 'vitest';
import { flowSource, findFlows } from '../src/domain/flowDiagram';
const flow = { steps: ['Control', 'Test group', 'Measure results'], caption: 'Protocol' };
it('round trips only unchanged templates and never rewrites manual TikZ', () => {
  const block = flowSource(flow);
  expect(findFlows(block + '\n' + block).map((m) => m.flow)).toEqual([flow, flow]);
  expect(findFlows(block.replace('7mm', '8mm'))).toEqual([]);
  expect(() => flowSource({ ...flow, steps: ['one', '\\input{other}'] })).toThrow();
});
it('includes the step sequence as a source alternative for tagged papers', async () => {
  const { figureAlternatives } = await import('../src/domain/latexLint');
  expect(figureAlternatives([{ path: 'main.tex', text: flowSource(flow) }])).toMatchObject([
    { alt: 'Control then Test group then Measure results' },
  ]);
});
