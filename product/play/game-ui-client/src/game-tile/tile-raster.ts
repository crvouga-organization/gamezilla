import { assert } from '@platform/assert-shared/singleton';

const PAINT_PROPERTIES = [
  'fill',
  'stroke',
  'stop-color',
  'flood-color',
  'lighting-color',
  'color',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'stroke-width',
] as const;

function isSvgElement(node: Element): node is SVGElement {
  return node instanceof SVGElement;
}

function resolveCssPaint(value: string): string {
  if (!value.includes('var(')) return value;
  const probe = document.createElement('span');
  probe.style.color = value;
  document.body.append(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  return resolved !== '' ? resolved : value;
}

function paintedValue(
  original: string | null,
  computed: string
): string | undefined {
  if (original?.startsWith('url(') === true) return original;
  const candidate = computed !== '' ? computed : (original ?? '');
  if (candidate === '') return original ?? undefined;
  return resolveCssPaint(candidate);
}

function inlinePaint(source: SVGSVGElement, clone: SVGSVGElement): void {
  const sourceNodes = [source, ...source.querySelectorAll('*')];
  const cloneNodes = [clone, ...clone.querySelectorAll('*')];
  assert.ok(
    sourceNodes.length === cloneNodes.length,
    'painted SVG clone keeps the same node count'
  );
  for (const [index, sourceNode] of sourceNodes.entries()) {
    const cloneNode = cloneNodes[index];
    if (cloneNode === undefined || !isSvgElement(sourceNode)) continue;
    if (!isSvgElement(cloneNode)) continue;
    const computed = getComputedStyle(sourceNode);
    for (const property of PAINT_PROPERTIES) {
      const next = paintedValue(
        sourceNode.getAttribute(property),
        computed.getPropertyValue(property)
      );
      if (next !== undefined) cloneNode.setAttribute(property, next);
    }
  }
}

export function serializePaintedSvg(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true);
  assert.ok(
    clone instanceof SVGSVGElement,
    'painted SVG clone must stay an SVG element'
  );
  inlinePaint(svg, clone);
  if (!clone.hasAttribute('xmlns'))
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return new XMLSerializer().serializeToString(clone);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('game tile picture failed to load'));
    image.src = url;
  });
}

export async function rasterizePaintedSvg(
  svg: SVGSVGElement
): Promise<string | undefined> {
  const box = svg.getBoundingClientRect();
  const cssWidth = Math.max(1, Math.round(box.width));
  const cssHeight = Math.max(1, Math.round(box.height));
  if (box.width <= 0 || box.height <= 0) return undefined;
  const markup = serializePaintedSvg(svg);
  const image = await loadImage(
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  );
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(cssWidth, 128);
  canvas.height = Math.max(cssHeight, 128);
  const context = canvas.getContext('2d');
  if (context === null) return undefined;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}
