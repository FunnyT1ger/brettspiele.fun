export const side = 5;
export const beacons = [6, 8, 12, 16, 18];
export const directions = [[-1, 0], [0, 1], [1, 0], [0, -1]];
export const totalMoves = 14;

export function illuminate(board) {
  const light = new Map(beacons.map(cell => [cell, [0, 0]]));
  board.forEach((piece, cell) => {
    if (!piece) return;
    const [dr, dc] = directions[piece.direction];
    let row = Math.floor(cell / side) + dr;
    let col = cell % side + dc;
    while (row >= 0 && row < side && col >= 0 && col < side) {
      const target = row * side + col;
      if (light.has(target)) {
        light.get(target)[piece.player]++;
        break;
      }
      if (board[target]) break;
      row += dr;
      col += dc;
    }
  });
  const towers = [0, 0];
  const rays = [0, 0];
  for (const hits of light.values()) {
    rays[0] += hits[0];
    rays[1] += hits[1];
    if (hits[0] > hits[1]) towers[0]++;
    if (hits[1] > hits[0]) towers[1]++;
  }
  return { light, towers, rays };
}

export function winner({ towers, rays }) {
  const difference = towers[0] - towers[1] || rays[0] - rays[1];
  return difference === 0 ? null : difference > 0 ? 0 : 1;
}
