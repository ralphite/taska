// Mermaid's settings, the page's and tools/check_diagrams.mjs's (which loads this file as it is: no imports here).

/** As Nota: classic shapes with ELK routing, pinned so an upgrade can't rearrange a diagram; words that are not a
 * diagram reject (the block says why) instead of leaving Mermaid's error picture on the page. A sequence diagram's
 * long messages and notes wrap (T893: a note over two lanes ran out of its box, and long messages made the diagram
 * far wider than its lanes; a little more room inside a note, as WebKit measures words a little wider). */
export const mermaidConfig = (theme: 'dark' | 'neutral') => ({
  startOnLoad: false,
  suppressErrorRendering: true,
  securityLevel: 'strict' as const,
  theme,
  look: 'classic' as const,
  layout: 'elk',
  elk: { nodePlacementStrategy: 'LINEAR_SEGMENTS' as const },
  sequence: { wrap: true, wrapPadding: 16 },
  fontSize: 16,
  themeVariables: { fontSize: '16px' },
})
