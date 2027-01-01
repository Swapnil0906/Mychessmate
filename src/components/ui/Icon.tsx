const paths = {
  stats: "M3 20h18M5 16v-5h2v5zM11 16V4h2v12zM17 16V8h2v8z",
  home: "M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z",
  train: "M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 7-7m-3 3V5l4-4v3h3l-4 4Z",
  play: "M6 4.8a1.5 1.5 0 0 1 2.3-1.3l12 7.2a1.5 1.5 0 0 1 0 2.6l-12 7.2A1.5 1.5 0 0 1 6 19.2Z",
  analysis: "M3 3v17h18M7 15l4-5 3 2 6-7m-5 0h5v5",
  tournaments: "M7 3h10v6c0 8-10 8-10 0ZM7 5H3c0 5 1 7 5 7m9-7h4c0 5-1 7-5 7m-4 3v5m-4 1h8",
  lessons: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  more: "M5 11a1 1 0 1 0 .01 0M12 11a1 1 0 1 0 .01 0M19 11a1 1 0 1 0 .01 0",
  settings: "M10 2h4l.6 2.4 2 .9 2.2-1.2 2.1 3.5-1.7 1.9.3 2.5-.3 2.5 1.7 1.9-2.1 3.5-2.2-1.2-2 .9L14 22h-4l-.6-2.4-2-.9-2.2 1.2-2.1-3.5 1.7-1.9-.3-2.5.3-2.5-1.7-1.9 2.1-3.5 2.2 1.2 2-.9ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0",
  arrow: "M3 12h17m-7-7 7 7-7 7",
  next: "M9 6l6 6-6 6",
  rating: "M4 20v-3m5 3v-8m5 8V8m5 12V4",
  check: "M4 12l5 5L20 6",
  reset: "M3 4v6h6M3.5 10a9 9 0 1 1 1 7",
  light: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  dark: "M21 14a9 9 0 0 1-11-11A9.2 9.2 0 1 0 21 14Z",
  system: "M2 4h20v13H2Zm10 13v4m-4 0h8",
};

export function Icon({ name, size = 22 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}

// Original knight mark shared by the masthead and dashboard illustration.
export function Knight() {
  return (
    <svg aria-hidden="true" viewBox="0 0 128 128" fill="currentColor">
      <path d="M18 110h94l4 10H14zM22 104c1-15 11-24 26-34 12-8 16-16 16-27-6 10-13 13-22 14l-10 9-15-9 3-9 22-25L39 6l15 9 9-10 4 12c32 6 43 40 40 87H93c3-32-3-61-18-72 12 17 13 44 8 72Z"/>
      <path d="m39 38 12-8-4 9zM23 51l7-3-4 6z" fill="var(--surface)"/>
    </svg>
  );
}
