/* Everything you can tune about the cursor, in one place.
 * Colours are not here: they come from the page's own tokens (--then, --now, --ink). */

export const CURSOR = {
  enabled: true,

  effects: {
    trail: true,       // the two inks separate when the pointer moves fast
    ripple: true,      // two rings that come into register on click
    magnetic: true,    // elements marked data-magnetic lean towards the pointer
    lens: true,        // elements marked data-lens-src show the other screenshot under the pointer
    breathing: true,   // a few slow breaths after the pointer stops, then rendering stops
  },

  // Seconds each part takes to catch up. The small dot has no delay: it is the exact hot spot.
  follow: { body: 0.075, then: 0.15, now: 0.23, shape: 0.17 },

  trail: { gain: 0.8, max: 20 },          // pixels
  magnet: { pull: 0.14, max: 4 },         // pixels
  ripple: { seconds: 0.5, reach: 22 },
  restAfter: 2600,                        // ms of stillness before the loop stops
  lensZoom: 1.5,

  // bead: radius of the glass bead. ring: radius and thickness once it opens up. All in pixels.
  shapes: {
    default: { open: 0, bead: 8.5, ring: 13, tube: 2.0 },
    link: { open: 1, bead: 8, ring: 14, tube: 1.9 },
    button: { open: 1, bead: 8, ring: 20, tube: 2.3 },
    orbit: { open: 1, bead: 8, ring: 17, tube: 2.0, label: "Drag to turn" },
    slide: { open: 1, bead: 8, ring: 16, tube: 2.2 },
    lens: { open: 1, bead: 10, ring: 62, tube: 2.4 },
  },
};
