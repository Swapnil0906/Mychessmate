type Hex = `#${string}`;
type Palette = readonly [background: Hex, surface: Hex, border: Hex, accent: Hex, text: Hex];
interface Theme {
  name: string;
  dark: Palette;
  light: Palette;
  board: readonly [light: Hex, dark: Hex];
}

export const themes = {
  forest: {
    name: "Forest",
    dark: ["#101914", "#192820", "#293C30", "#83B69A", "#E3ECDF"],
    light: ["#E3EADE", "#F0F4EB", "#CDDBC9", "#386849", "#203B2B"],
    board: ["#E5E9D3", "#77956C"],
  },
  walnut: {
    name: "Walnut",
    dark: ["#211711", "#302219", "#493426", "#C99C71", "#EFDFCC"],
    light: ["#E8D9C5", "#F4E9D8", "#D8C1A5", "#8C5E39", "#473020"],
    board: ["#EED5B0", "#A47750"],
  },
  monochrome: {
    name: "Monochrome",
    dark: ["#000000", "#141414", "#292929", "#FFFFFF", "#EDEDED"],
    light: ["#DEDEDE", "#EBEBEB", "#C5C5C5", "#202020", "#171717"],
    board: ["#FFFFFF", "#000000"],
  },
  ocean: {
    name: "Midnight Ocean",
    dark: ["#0E1724", "#182638", "#263B52", "#83ACD5", "#DCE7F4"],
    light: ["#DCE5ED", "#EDF2F7", "#C2D2E2", "#40678E", "#233B55"],
    board: ["#DCE5ED", "#6887A7"],
  },
  amethyst: {
    name: "Royal Amethyst",
    dark: ["#1A1423", "#281F35", "#3C2E4D", "#B9A0D8", "#E9DFF4"],
    light: ["#E6DFEE", "#F0EAF5", "#D4C6E2", "#775593", "#39294B"],
    board: ["#E8DEED", "#947DA9"],
  },
  terracotta: {
    name: "Terracotta",
    dark: ["#241714", "#35231E", "#50362D", "#D49A80", "#F0DFD5"],
    light: ["#EEDDD1", "#F6EAE1", "#DDC0AE", "#A35C43", "#56352A"],
    board: ["#F0D8C4", "#B77D64"],
  },
} as const satisfies Record<string, Theme>;

export type ThemeId = keyof typeof themes;
export const themeIds = Object.keys(themes) as ThemeId[];
export const modes = ["light", "dark", "system"] as const;
export interface Preferences {
  theme: ThemeId;
  mode: (typeof modes)[number];
  board: ThemeId | "match";
}
export const defaults: Preferences = { theme: "forest", mode: "dark", board: "match" };

function tokens([bg, surface, border, accent, text]: Palette, dark: boolean) {
  return `color-scheme:${dark ? "dark" : "light"};
    --bg:${bg};--surface:${surface};--border:${border};--accent:${accent};--text:${text};
    --on-accent:${dark ? bg : "#fff"};
    --success:${dark ? "#9bdfb3" : "#205c35"};
    --warning:${dark ? "#ffce81" : "#754400"};
    --error:${dark ? "#ffaba7" : "#982533"};`;
}

// CSS handles OS changes even before React hydrates.
export const themeStyles = themeIds.map(id => {
  const theme = themes[id];
  const root = `html[data-theme="${id}"]`;
  const light = tokens(theme.light, false);
  return `${root}{${tokens(theme.dark, true)}}
    ${root}[data-mode="light"]{${light}}
    @media(prefers-color-scheme:light){${root}[data-mode="system"]{${light}}}
    ${root}[data-board="match"],html[data-board="${id}"]{
      --board-light:${theme.board[0]};--board-dark:${theme.board[1]};
    }`;
}).join("\n");
