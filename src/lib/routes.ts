export const routes = {
  home: { label: "Home", href: "/" },
  train: { label: "Train", href: "/train" },
  play: { label: "Play", href: "/play" },
  analysis: { label: "Analysis", href: "/analysis" },
  tournaments: { label: "Tournaments", href: "/tournaments" },
  lessons: { label: "Lessons", href: "/lessons" },
  more: { label: "More", href: "/more" },
  settings: { label: "Settings", href: "/settings" },
} as const;

export const upcoming = {
  train: "Coordinate and algebraic notation practice is in development.",
  play: "Games against computer opponents are coming soon.",
  analysis: "Game reviews and move analysis are coming soon.",
  tournaments: "Knockouts, leagues and championship matches are coming soon.",
  lessons: "Interactive chess lessons are coming soon.",
};
export type Feature = keyof typeof upcoming;
