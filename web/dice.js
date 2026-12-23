import { $, pick, reduceMotion } from './util.js';

const FLIP_MS = 110;
const MIN_ROLL_MS = 550;
const LEFT = 8.5;
const MID = 12;
const RIGHT = 15.5;
const DIAGONAL = [[LEFT, LEFT], [RIGHT, RIGHT]];
const CORNERS = [...DIAGONAL, [RIGHT, LEFT], [LEFT, RIGHT]];
const CENTER = [[MID, MID]];
const FACES = [
  CENTER,
  DIAGONAL,
  [...DIAGONAL, ...CENTER],
  CORNERS,
  [...CORNERS, ...CENTER],
  [...CORNERS, [LEFT, MID], [RIGHT, MID]],
];

function showFace(svg, face) {
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.innerHTML = `<rect x="4" y="4" width="16" height="16" rx="3.5"/>${
    face.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="0.7" fill="currentColor"/>`).join('')}`;
}

export function rollDice(buttons) {
  const dice = [...buttons].map((b) => $('svg', b));
  let face = null;
  const flip = () => {
    face = pick(FACES.filter((f) => f !== face));
    dice.forEach((svg) => showFace(svg, face));
  };
  flip();
  if (reduceMotion.matches) return { rolled: Promise.resolve(), land() {} };
  dice.forEach((svg) => {
    svg.classList.remove('is-landed');
    svg.classList.add('is-rolling');
  });
  const timer = setInterval(flip, FLIP_MS);
  return {
    rolled: new Promise((r) => { setTimeout(r, MIN_ROLL_MS); }),
    land() {
      clearInterval(timer);
      dice.forEach((svg) => svg.classList.replace('is-rolling', 'is-landed'));
    },
  };
}
