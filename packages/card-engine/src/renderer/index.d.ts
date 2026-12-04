import { CardTemplateJSON } from '../schema';
import { EmployeeResolutionContext } from '../resolver';
export interface RenderCardOptions {
    scale?: number;
    pixelRatio?: number;
    showGuides?: boolean;
    showBleed?: boolean;
    showSafeMargin?: boolean;
    baseUrl?: string;
    signal?: AbortSignal;
}
/**
 * Pure 2D Canvas Renderer for Card Templates.
 * Can be used in browser HTMLCanvasElement or Three.js CanvasTexture.
 * Uses an isolated offscreen buffer + per-canvas render token so concurrent
 * async renders (e.g. React StrictMode or rapid template updates) can NEVER
 * corrupt each other's 2D context transform stack (ctx.scale / ctx.restore).
 */
export declare function renderCardToCanvas(canvas: HTMLCanvasElement, template: CardTemplateJSON, side: 'front' | 'back', employee: EmployeeResolutionContext, options?: RenderCardOptions): Promise<HTMLCanvasElement>;
