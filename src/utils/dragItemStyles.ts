import { Platform } from 'react-native';
import { theme } from '../theme';

/** Class name for the web wrapper of a draggable card (projects, locations). */
export const DRAG_ITEM_CLASS = 'koord-drag-item';

let injected = false;

/**
 * Web only: grab cursor and a slightly darker outline on hover for draggable cards, so they
 * look like things you can pick up. Injected once; safe to call from every item.
 */
export function ensureDragItemStyles() {
  if (injected || Platform.OS !== 'web' || typeof document === 'undefined') return;
  injected = true;
  const style = document.createElement('style');
  style.setAttribute('data-koordinate', 'drag-items');
  style.textContent = `
    .${DRAG_ITEM_CLASS} { cursor: grab; }
    .${DRAG_ITEM_CLASS}:active { cursor: grabbing; }
    .${DRAG_ITEM_CLASS} > div { transition: border-color 0.15s ease, box-shadow 0.15s ease; }
    .${DRAG_ITEM_CLASS}:hover > div {
      border-color: ${theme.colors.borderColor} !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
    }
  `;
  document.head.appendChild(style);
}
