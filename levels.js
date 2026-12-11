// Course data. The play field is 960 x 600 logical units.
// Every shape is plain data so holes are easy to tweak or add.
(() => {
  'use strict';

  // Rectangle -> polygon
  const R = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const RIGHT = 0, DOWN = Math.PI / 2, LEFT = Math.PI, UP = -Math.PI / 2;

  window.GOLF_LEVELS = [
    {
      name: 'WARM UP',
      par: 2,
      tee: [190, 300],
      hole: [770, 300],
      outlines: [R(120, 200, 720, 200)],
      blocks: [[[480, 238], [542, 300], [480, 362], [418, 300]]],
    },

    {
      name: 'DOGLEG',
      par: 3,
      tee: [170, 255],
      hole: [780, 480],
      outlines: [[[100, 140], [760, 140], [860, 240], [860, 540], [700, 540], [700, 300], [100, 300]]],
      blocks: [R(430, 140, 30, 95)],
      sand: [R(700, 340, 70, 90)],
    },

    {
      name: 'BUMPER CARS',
      par: 3,
      tee: [170, 320],
      hole: [790, 320],
      outlines: [R(100, 130, 760, 380)],
      lava: [R(470, 130, 60, 70), R(470, 440, 60, 70)],
      bumpers: [[400, 240, 22], [400, 400, 22], [560, 320, 26], [680, 220, 20], [680, 420, 20]],
    },

    {
      name: 'MEAT GRINDER',
      par: 3,
      tee: [160, 300],
      hole: [800, 300],
      outlines: [R(100, 220, 760, 160)],
      spinners: [
        { x: 380, y: 300, len: 62, speed: 1.5, phase: 0 },
        { x: 610, y: 300, len: 62, speed: -2.0, phase: 1 },
      ],
    },

    {
      name: 'LAVA BRIDGE',
      par: 3,
      tee: [170, 440],
      hole: [790, 440],
      outlines: [R(100, 130, 760, 380)],
      lava: [R(380, 130, 200, 160), R(380, 350, 200, 160)],
      bumpers: [[650, 315, 18]],
      sand: [R(770, 130, 90, 90)],
    },

    {
      name: 'WORMHOLE',
      par: 3,
      tee: [160, 400],
      hole: [800, 210],
      outlines: [R(100, 150, 300, 300), R(560, 150, 300, 300)],
      blocks: [R(215, 285, 100, 22)],
      lava: [R(685, 275, 60, 50)],
      portals: [{ a: [340, 205], b: [620, 395] }],
    },

    {
      name: 'LASER TAG',
      par: 4,
      tee: [160, 180],
      hole: [170, 440],
      outlines: [[
        [100, 120], [780, 120], [860, 200], [860, 420], [780, 500],
        [100, 500], [100, 380], [740, 380], [740, 240], [100, 240],
      ]],
      sand: [R(330, 440, 110, 60)],
      boosts: [{ x: 765, y: 260, w: 70, h: 70, dir: DOWN }],
      lasers: [
        { x1: 380, y1: 120, x2: 380, y2: 240, on: 1.2, off: 1.3, phase: 0 },
        { x1: 600, y1: 120, x2: 600, y2: 240, on: 1.2, off: 1.3, phase: 1.25 },
        { x1: 560, y1: 380, x2: 560, y2: 500, on: 1.0, off: 1.4, phase: 0.6 },
      ],
    },

    {
      name: 'EVENT HORIZON',
      par: 3,
      tee: [170, 320],
      hole: [790, 320],
      outlines: [R(100, 130, 760, 380)],
      lava: [R(400, 130, 160, 24), R(400, 486, 160, 24)],
      wells: [{ x: 480, y: 320, r: 150, s: 1400 }],
    },

    {
      name: 'THE GAUNTLET',
      par: 5,
      tee: [120, 470],
      hole: [150, 170],
      outlines: [R(60, 100, 840, 440)],
      blocks: [R(60, 380, 660, 20), R(560, 100, 20, 190)],
      lava: [R(620, 470, 70, 70), R(60, 320, 90, 60)],
      sliders: [
        { x: 290, y: 440, w: 24, h: 60, ax: 0, ay: 22, period: 2.4, phase: 0 },
        { x: 470, y: 440, w: 24, h: 60, ax: 0, ay: 22, period: 2.4, phase: 0.5 },
      ],
      boosts: [{ x: 770, y: 430, w: 70, h: 70, dir: UP }],
      spinners: [{ x: 740, y: 220, len: 68, speed: 1.7, phase: 0.4 }],
      lasers: [{ x1: 570, y1: 290, x2: 570, y2: 380, on: 1.1, off: 1.5, phase: 0 }],
      wells: [{ x: 360, y: 250, r: 105, s: 1300 }],
      bumpers: [[240, 150, 18], [160, 270, 18]],
    },
  ];

  // Unused directions are kept for anyone adding holes.
  window.GOLF_DIRS = { RIGHT, DOWN, LEFT, UP };
})();
