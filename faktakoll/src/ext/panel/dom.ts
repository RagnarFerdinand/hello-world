import { parseHttpUrl } from '../../core/url';

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | boolean | undefined>;

const FORBIDDEN_ATTRIBUTES = new Set(['href', 'src', 'srcdoc', 'style', 'action', 'formaction']);

/**
 * Enda sättet att bygga DOM i tillägget. All text sätts som textnoder –
 * aldrig som HTML – så opålitligt innehåll kan inte bli uppmärkning eller skript.
 * Länkar får bara skapas via externalLink().
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    const lower = name.toLowerCase();
    if (lower.startsWith('on') || FORBIDDEN_ATTRIBUTES.has(lower)) {
      throw new Error(`otillåtet attribut: ${name}`);
    }
    if (name === 'class') node.className = String(value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  append(node, ...children);
  return node;
}

export function append(parent: Node, ...children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
}

export function clear(node: Element): void {
  node.replaceChildren();
}

/**
 * Klickbar länk till en extern källa. Adressen valideras igen här (endast
 * http/https). Länken öppnas i ny flik utan opener och utan referrer.
 * Returnerar null om adressen inte är giltig – då visas ingen länk alls.
 */
export function externalLink(rawUrl: string, label: string, newTabHint: string): HTMLAnchorElement | null {
  const url = parseHttpUrl(rawUrl);
  if (!url) return null;
  const link = document.createElement('a');
  link.href = url.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer nofollow';
  link.referrerPolicy = 'no-referrer';
  link.textContent = label;
  link.appendChild(el('span', { class: 'visually-hidden' }, ` ${newTabHint}`));
  return link;
}
