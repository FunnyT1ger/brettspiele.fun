import { beacons, illuminate, side, totalMoves, winner } from './rules.js';

const boardElement = document.querySelector('#board');
const turnElement = document.querySelector('#turn');
const directionButtons = [...document.querySelectorAll('[data-direction]')];
const score = [document.querySelector('#sun-score'), document.querySelector('#moon-score')];
const names = ['sun', 'moon'];
const arrows = ['↑', '→', '↓', '←'];
const directionNames = ['north', 'east', 'south', 'west'];
const text = (key, values) => window.BFI18N.t(`lf.${key}`, values);
const playerName = player => text(names[player]);

let board = Array(side * side).fill(null);
let turn = 0;
let direction = 0;

const tiles = board.map((_, cell) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tile';
  button.dataset.cell = cell;
  button.addEventListener('click', () => {
    if (beacons.includes(cell) || board[cell] || turn === totalMoves) return;
    board[cell] = { player: turn % 2, direction };
    turn++;
    render();
  });
  boardElement.append(button);
  return button;
});

function paintTile(cell, tile, light) {
  const row = Math.floor(cell / side) + 1;
  const column = cell % side + 1;
  const position = { row, column };
  const piece = board[cell];
  const beacon = light.get(cell);
  tile.className = 'tile';
  tile.setAttribute('aria-disabled', String(Boolean(piece || beacon || turn === totalMoves)));
  tile.tabIndex = piece || beacon || turn === totalMoves ? -1 : 0;

  if (beacon) {
    const owner = Math.sign(beacon[0] - beacon[1]);
    tile.classList.add('beacon');
    if (owner) tile.classList.add(owner > 0 ? 'sun' : 'moon');
    tile.textContent = owner > 0 ? '☀' : owner < 0 ? '☾' : '◇';
    tile.setAttribute('aria-label', text('tower', { ...position, sun: beacon[0], moon: beacon[1] }));
    return;
  }
  if (piece) {
    tile.classList.add('occupied', names[piece.player]);
    tile.textContent = `${piece.player === 0 ? '☀' : '☾'}${arrows[piece.direction]}`;
    tile.setAttribute('aria-label', text('lamp', {
      ...position,
      player: playerName(piece.player),
      direction: text(directionNames[piece.direction]),
    }));
    return;
  }
  tile.textContent = '·';
  tile.setAttribute('aria-label', text('place', position));
}

function render() {
  const result = illuminate(board);
  tiles.forEach((tile, cell) => paintTile(cell, tile, result.light));
  score.forEach((element, player) => { element.textContent = result.towers[player]; });
  directionButtons.forEach((button, index) => {
    button.setAttribute('aria-pressed', String(index === direction));
    button.disabled = turn === totalMoves;
  });
  if (turn < totalMoves) {
    turnElement.textContent = text('turn', { player: playerName(turn % 2), remaining: totalMoves - turn });
    return;
  }
  const victor = winner(result);
  turnElement.textContent = victor === null ? text('tie') : text('wins', { player: playerName(victor) });
}

directionButtons.forEach((button, index) => {
  button.addEventListener('click', () => { direction = index; render(); });
});

document.querySelector('#reset').addEventListener('click', () => {
  board = Array(side * side).fill(null);
  turn = 0;
  direction = 0;
  render();
  directionButtons[0].focus();
});

window.addEventListener('brettspiele-language-change', render);
render();
