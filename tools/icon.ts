// Draws Aster's icon: a nautilus, wound the way a long song winds out from its core, with lines and stops for
// its chambers. aster.svg has all of it. tab.svg is the same shell with less in it, to be clear when it's tiny.

type Point = readonly [x: number, y: number];

const gold = "#f3d9a4", violet = "#a897e8", blue = "#7fb4f5", coral = "#ef7f86", white = "#eef1fb";
const night = "#0b1020";
/** How much bigger the shell gets each time round, and where its mouth is. */
const grow = 3, mouth = -0.05;
/** Half as wide as the lines are, where the whole shell is 1. */
const wide = { all: 0.05, little: 0.085 };

/** How big things are at a place in the shell. At its mouth, on the outside, that's 100. */
const size = (back: number, across: number) => 100 * grow ** (across - 1 - back);
/** A place so many turns back from the mouth, and so far across from the inside of the shell (0) to the outside (1). */
const at = (back: number, across: number): Point => {
  const turn = (mouth - back) * 2 * Math.PI, out = size(back, across);
  return [out * Math.cos(turn), out * Math.sin(turn)];
};

const short = (value: number) => String(Math.round(value * 10) / 10);
const middle = ([x, y]: Point, [u, v]: Point): Point => [(x + u) / 2, (y + v) / 2];
const pair = (point: Point) => point.map(short).join(" ");
/** A smooth band between two sides that go the same way. Its four corners stay sharp. */
function band(one: readonly Point[], other: readonly Point[], color: string): string {
  const points = [one, other.toReversed()].flatMap((side) => [side[0]!, ...side, side.at(-1)!]);
  const halfway = points.map((point, i) => middle(point, points[(i + 1) % points.length]!));
  const bends = points.map((point, i) => `Q${pair(point)} ${pair(halfway[i]!)}`);
  return `<path fill="${color}" d="M${pair(halfway.at(-1)!)}${bends.join("")}Z"/>`;
}
const dot = ([x, y]: Point, radius: number, color: string) =>
  `<circle cx="${short(x)}" cy="${short(y)}" r="${short(radius)}" fill="${color}"/>`;

/** A line along the shell, which gets narrower the way the shell does. */
function line(from: number, to: number, across: number, half: number, color: string): string {
  const steps = Math.ceil((to - from) * 48),
    backs = Array.from({ length: steps + 1 }, (_, i) => from + (to - from) * i / steps);
  const side = (by: number) => backs.map((back) => at(back, across + by));
  const ends = [from, to].map((back) => {
    const [outer, inner] = [at(back, across + half), at(back, across - half)];
    return dot(middle(outer, inner), Math.hypot(outer[0] - inner[0], outer[1] - inner[1]) / 2, color);
  });
  return band(side(half), side(-half), color) + ends.join("");
}

/** Where a chamber's wall crosses the shell. It leans back towards the middle, as a nautilus's do. */
const wall = (back: number, across: number) => back + 0.05 * Math.sin(across * Math.PI) + 0.03 * (1 - across);

function all(): string {
  const lines = [
    { across: 1, color: gold, from: 0 },
    { across: 0.74, color: violet, from: 1 },
    { across: 0.48, color: blue, from: 2 },
  ];
  const first = 0.11, apart = 0.11, chambers = 13;
  const back = (chamber: number) => first + chamber * apart;
  const tracks = lines.map(({ across, color, from }) =>
    line(from && wall(back(from), across), 2.6, across, wide.all, color)
  );
  const stops = Array.from({ length: chambers }, (_, chamber) => {
    const here = lines.filter(({ from }) => chamber >= from).map(({ across }) => across),
      inside = here.at(-1)!;
    const along = Array.from({ length: 9 }, (_, i) => 1 - (1 - inside) * i / 8);
    const thick = (across: number) => 0.005 * size(back(chamber), across) / 100;
    const side = (by: number) =>
      along.map((across) => at(wall(back(chamber), across) + by * (0.0025 + thick(across)), across));
    return (here.length > 1 ? band(side(1), side(-1), white) : "") +
      here.map((across) => {
        const place = at(wall(back(chamber), across), across), radius = size(back(chamber), across) * 0.065;
        return dot(place, radius, white) + dot(place, radius * 0.55, night);
      }).join("");
  });
  return [...tracks, ...stops, dot([0, 0], 8, gold)].join("");
}

function little(): string {
  const stops = [[0.13, violet], [0.34, blue], [0.55, coral]] as const;
  return [
    line(0, 1.5, 1, wide.little, gold),
    ...stops.map(([back, color]) =>
      dot(at(back, 1), size(back, 1) * 0.19, night) + dot(at(back, 1), size(back, 1) * 0.13, color)
    ),
    dot([0, 0], 11, gold),
  ].join("");
}

/** The square round a shell whose line is this wide, with some room on each side. */
function framed(drawing: string, half: number, room: number, behind = ""): string {
  const end = size(0, 1) * (grow ** half - 1), [x, y] = at(0, 1);
  const edge = [
    ...Array.from({ length: 200 }, (_, i) => at(i / 200, 1 + half)),
    [x + end, y] as const,
    [x, y + end] as const,
  ];
  const across = edge.map(([x]) => x), down = edge.map(([, y]) => y);
  const box = [Math.min(...across), Math.max(...across), Math.min(...down), Math.max(...down)] as const;
  const [west, east, north, south] = box, side = Math.max(east - west, south - north) + 2 * room;
  const corner = [(west + east - side) / 2, (north + south - side) / 2] as const;
  const back = behind &&
    `<rect x="${short(corner[0])}" y="${short(corner[1])}" width="${short(side)}" height="${
      short(side)
    }" fill="${behind}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${pair(corner)} ${short(side)} ${
    short(side)
  }">${back}${drawing}</svg>\n`;
}

const web = new URL("../web/", import.meta.url);
await Deno.writeTextFile(new URL("aster.svg", web), framed(all(), wide.all, 2));
await Deno.writeTextFile(new URL("tab.svg", web), framed(little(), wide.little, 16, night));
