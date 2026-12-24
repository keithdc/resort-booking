// @vitest-environment jsdom
/**
 * @file apps/web/src/features/houses/components/search-results-map-inner.test.tsx
 * @feature houses
 */

import { act, cleanup, render, screen } from '@testing-library/react';
import { setWorkerUrl } from 'maplibre-gl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapPinView } from '../utils/map-pins';
import { MAX_VISIBLE_CHIPS, SearchResultsMapInner } from './search-results-map-inner';

const maplibre = vi.hoisted(() => {
  const state = {
    mapOptions: null as Record<string, unknown> | null,
    elements: [] as HTMLElement[],
    handlers: [] as string[],
    rotationDisabled: 0,
    eased: [] as Record<string, unknown>[],
    popups: [] as { lngLat: number[]; removed: boolean; offset: unknown }[],
  };
  class FakeMap {
    public touchZoomRotate = { disableRotation: (): void => { state.rotationDisabled += 1; } };
    public constructor(options: Record<string, unknown>) {
      state.mapOptions = options;
    }
    public on(type: string): this {
      state.handlers.push(type);
      return this;
    }
    public addControl(): this {
      return this;
    }
    public fitBounds(): this {
      return this;
    }
    public resize(): void {
      return;
    }
    public easeTo(options: Record<string, unknown>): this {
      state.eased.push(options);
      return this;
    }
    public remove(): void {
      return;
    }
  }
  class FakeMarker {
    private readonly element: HTMLElement;
    private readonly preview: { lngLat: number[]; removed: boolean; offset: unknown } | null;
    public constructor(options: { element: HTMLElement; anchor?: string; offset?: unknown }) {
      this.element = options.element;
      // The preview card is the only marker anchored at its top edge (price pills sit above their pin).
      this.preview = options.anchor === 'top' ? { lngLat: [], removed: false, offset: options.offset } : null;
      if (this.preview === null) {
        state.elements.push(options.element);
      } else {
        state.popups.push(this.preview);
      }
    }
    public setLngLat(lngLat: number[]): this {
      if (this.preview !== null) {
        this.preview.lngLat = lngLat;
      }
      return this;
    }
    public addTo(): this {
      if (this.preview !== null) {
        document.body.appendChild(this.element);
      }
      return this;
    }
    public remove(): void {
      if (this.preview !== null) {
        this.preview.removed = true;
        this.element.remove();
      }
    }
  }
  class FakeBounds {
    public extend(): this {
      return this;
    }
  }
  class FakePopup {
    public setDOMContent(): this {
      return this;
    }
    public setLngLat(): this {
      return this;
    }
    public addTo(): this {
      return this;
    }
  }
  class FakeNavigationControl {}
  return { state, FakeMap, FakeMarker, FakeBounds, FakePopup, FakeNavigationControl };
});

vi.mock('maplibre-gl', () => ({
  Map: maplibre.FakeMap,
  Marker: maplibre.FakeMarker,
  LngLatBounds: maplibre.FakeBounds,
  Popup: maplibre.FakePopup,
  NavigationControl: maplibre.FakeNavigationControl,
  setWorkerUrl: vi.fn<(url: string) => void>(),
}));
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));

function pin(count: number): MapPinView {
  return {
    key: 'p',
    latitude: 45.9,
    longitude: 6.1,
    stays: Array.from({ length: count }, (_, index) => ({
      houseId: `h${String(index)}`,
      name: `Stay ${String(index)}`,
      priceLabel: `${String(100 + index)},00 €`,
      href: `/properties/p/stays/s${String(index)}`,
      city: 'Annecy',
      capacity: 4,
      coverPhotoUrl: null,
      nightsLabel: 'for 2 nights',
    })),
  };
}

function chips(): HTMLAnchorElement[] {
  return maplibre.state.elements.flatMap((element) => Array.from(element.querySelectorAll('a')));
}

describe('SearchResultsMapInner', () => {
  beforeEach(() => {
    maplibre.state.mapOptions = null;
    maplibre.state.elements = [];
    maplibre.state.handlers = [];
    maplibre.state.rotationDisabled = 0;
    maplibre.state.eased = [];
    maplibre.state.popups = [];
  });
  afterEach(cleanup);

  it('points MapLibre at the web worker served from /maplibre/ before it draws', () => {
    render(<SearchResultsMapInner pins={[pin(1)]} activeHouseId={null} onHoverHouse={vi.fn<(id: string | null) => void>()} />);

    expect(setWorkerUrl).toHaveBeenCalledWith(expect.stringMatching(/\/maplibre\/maplibre-gl-worker\.mjs$/));
  });

  it('uses the light vector basemap, no rotation, and the raster fallback', () => {
    render(<SearchResultsMapInner pins={[pin(1)]} activeHouseId={null} onHoverHouse={vi.fn<(id: string | null) => void>()} />);

    expect(maplibre.state.mapOptions?.style).toBe('https://tiles.openfreemap.org/styles/liberty');
    expect(maplibre.state.mapOptions?.attributionControl).toEqual({ compact: true });
    expect(maplibre.state.mapOptions?.dragRotate).toBe(false);
    expect(maplibre.state.rotationDisabled).toBe(1);
    expect(maplibre.state.handlers).toContain('error');
  });

  it('draws each stay as a white pill with its name and price, linking to the stay', () => {
    render(<SearchResultsMapInner pins={[pin(2)]} activeHouseId={null} onHoverHouse={vi.fn<(id: string | null) => void>()} />);

    const [first] = chips();
    expect(first?.textContent).toBe('Stay 0100,00 €');
    // Named by its own text (name, then price), so what a screen reader says is what is shown.
    expect(first?.hasAttribute('aria-label')).toBe(false);
    expect(first?.getAttribute('href')).toBe('/properties/p/stays/s0');
    expect(first?.style.borderRadius).toBe('999px');
    expect(first?.style.fontWeight).toBe('700');
    expect(first?.dataset.active).toBe('false');
  });

  it('turns only the active stay dark and slightly larger', () => {
    render(<SearchResultsMapInner pins={[pin(2)]} activeHouseId="h1" onHoverHouse={vi.fn<(id: string | null) => void>()} />);

    const [first, second] = chips();
    expect(first?.dataset.active).toBe('false');
    expect(second?.dataset.active).toBe('true');
    expect(second?.style.transform).toBe('scale(1.18)');
    expect(second?.style.boxShadow).toContain('20px');
    expect(first?.style.transform).toBe('none');
    expect(second?.style.background).not.toBe(first?.style.background);
  });

  it('collapses a crowded place into a "+N more" pill', () => {
    render(<SearchResultsMapInner pins={[pin(MAX_VISIBLE_CHIPS + 2)]} activeHouseId={null} onHoverHouse={vi.fn<(id: string | null) => void>()} />);

    expect(chips()).toHaveLength(MAX_VISIBLE_CHIPS - 1);
    const more = maplibre.state.elements[0]?.querySelector('button');
    expect(more?.textContent).toBe('+3 more');
  });

  it('tells the page which stay is under the mouse', () => {
    const onHover = vi.fn<(id: string | null) => void>();
    render(<SearchResultsMapInner pins={[pin(1)]} activeHouseId={null} onHoverHouse={onHover} />);

    const [chip] = chips();
    chip?.dispatchEvent(new MouseEvent('mouseenter'));
    chip?.dispatchEvent(new MouseEvent('mouseleave'));

    expect(onHover).toHaveBeenNthCalledWith(1, 'h0');
    expect(onHover).toHaveBeenNthCalledWith(2, null);
  });

  it('opens a preview card with the stay\'s details when its pill is clicked, instead of leaving the map', () => {
    render(<SearchResultsMapInner pins={[pin(2)]} activeHouseId={null} onHoverHouse={vi.fn<(id: string | null) => void>()} />);
    expect(screen.queryByLabelText('Stay 1 preview')).toBeNull();

    const [, second] = chips();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    act(() => {
      second?.dispatchEvent(click);
    });

    expect(click.defaultPrevented).toBe(true);
    const card = screen.getByLabelText('Stay 1 preview');
    expect(card.textContent).toContain('Annecy · Sleeps 4');
    expect(card.textContent).toContain('101,00 € for 2 nights');
    expect(card.querySelector('a')?.getAttribute('href')).toBe('/properties/p/stays/s1');
    expect(chips()[1]?.dataset.active).toBe('true');
    expect(chips()[0]?.dataset.active).toBe('false');
  });

  it('on desktop hangs the card under the pin at the stay\'s coordinates and centres the map there', () => {
    render(<SearchResultsMapInner pins={[pin(1)]} activeHouseId={null} onHoverHouse={vi.fn<(id: string | null) => void>()} />);
    act(() => {
      chips()[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });

    expect(maplibre.state.popups.at(-1)?.lngLat).toEqual([6.1, 45.9]);
    expect(maplibre.state.popups.at(-1)?.offset).toEqual([0, 16]);
    expect(maplibre.state.eased.at(-1)).toMatchObject({ center: [6.1, 45.9] });

    act(() => {
      screen.getByRole('button', { name: 'Close preview' }).click();
    });
    expect(maplibre.state.popups.at(-1)?.removed).toBe(true);
  });

  it('lets a modifier-click still open the stay in a new tab', () => {
    render(<SearchResultsMapInner pins={[pin(1)]} activeHouseId={null} onHoverHouse={vi.fn<(id: string | null) => void>()} />);

    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
    act(() => {
      chips()[0]?.dispatchEvent(click);
    });

    expect(click.defaultPrevented).toBe(false);
    expect(screen.queryByLabelText('Stay 0 preview')).toBeNull();
  });

  it('closes the preview card with its close button and with Escape', () => {
    render(<SearchResultsMapInner pins={[pin(1)]} activeHouseId={null} onHoverHouse={vi.fn<(id: string | null) => void>()} />);
    const open = (): void => {
      act(() => {
        chips()[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      });
    };

    open();
    act(() => {
      screen.getByRole('button', { name: 'Close preview' }).click();
    });
    expect(screen.queryByLabelText('Stay 0 preview')).toBeNull();

    open();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(screen.queryByLabelText('Stay 0 preview')).toBeNull();
  });

  it('on a phone opens the preview as a bottom sheet (a dialog on top of the page), not inside the map', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn<() => void>(),
      removeEventListener: vi.fn<() => void>(),
      addListener: vi.fn<() => void>(),
      removeListener: vi.fn<() => void>(),
    }));
    try {
      const { container } = render(<SearchResultsMapInner pins={[pin(1)]} activeHouseId={null} onHoverHouse={vi.fn<(id: string | null) => void>()} />);
      act(() => {
        chips()[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      });

      const sheet = screen.getByLabelText('Stay 0 preview');
      expect(container.contains(sheet)).toBe(false);
      expect(screen.getByRole('link', { name: 'View this stay' }).getAttribute('href')).toBe('/properties/p/stays/s0');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
