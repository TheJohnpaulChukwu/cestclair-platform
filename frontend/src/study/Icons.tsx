const shapes = {
  Overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  Upload: "M3 15v5h18v-5 M12 15V3m-6 6 6-6 6 6",
  Transactions: "M2 7h19l-5-5 M22 17H3l5 5",
  Budget: "M3 5h18v15H3z M3 10h18 M7 15h3",
  More: "M4 12h.1 M12 12h.1 M20 12h.1",
  Income:
    "M2 5h20v14H2zM2 9q4 0 4-4m12 0q0 4 4 4M2 15q4 0 4 4m12 0q0-4 4-4M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  Spent: "M5 2h14v20l-3.5-2-3.5 2-3.5-2L5 22zM9 7h6m-6 4h6m-6 4h3",
  Forecast: "M3 19l6-7 4 3 2-3 M17 9l.1-.1 M19 6l.1-.1 M21 3h.1",
  Purchases: "M4 8h16l1 13H3z M8 10V6a4 4 0 0 1 8 0v4",
  Refunds: "M9 3 3 9l6 6M4 9h10a7 7 0 0 1 0 14",
  Adjustments:
    "M20 9a9 9 0 0 0-16-2L2 10m0-6v6h6m-4 5a9 9 0 0 0 16 2l2-3m0 6v-6h-6",
  Housing: "M2 11 12 3l10 8M5 9v12h14V9M10 21v-7h4v7",
  Transport: "M3 10l3-6h12l3 6v9H3zM3 11h18M6 15h2m8 0h2M5 19v2m14-2v2",
  Dining: "M4 3v6q3 5 6 0V3M7 3v18M19 21V3q-6 4-5 11h5",
  Groceries: "M2 10h20l-3 10H5zM6 10l4-7m8 7-4-7m-5 11v2m6-2v2",
  Other: "M3 4h18v16H3zM3 9h18m-11 4h4",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 6v6l4 2",
  flag: "M5 22V3q4-2 8 0t8 0v10q-4 2-8 0t-8 0",
  spark: "M10 3q1 9 9 10-8 1-9 9-1-8-9-9 8-1 9-10ZM19 2v6m-3-3h6",
  next: "M9 5l7 7-7 7",
  down: "M5 9l7 7 7-7",
  close: "M5 5l14 14M5 19 19 5",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
  moon: "M21 14A10 10 0 0 1 10 3a9 9 0 1 0 11 11Z",
  menu: "M2 6h20M2 12h20M2 18h20",
  check: "M3 12l6 6L21 5",
};
export function Icon({ name }: { name: keyof typeof shapes }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "More" ? 3.5 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={shapes[name]} />
    </svg>
  );
}
