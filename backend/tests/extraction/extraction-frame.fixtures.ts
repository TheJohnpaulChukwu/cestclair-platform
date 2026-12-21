const ids = {
  job: "a".repeat(32),
  source: "b".repeat(32),
  attempt: "c".repeat(32),
};
const base = { version: 1, ...ids };
const job = { ...base, type: "job", storageKey: "d".repeat(32), format: "png" };
const row = {
  page: 1,
  box: [0, 5, 10000, 900],
  description: "Café du Lac",
  amount: "24,50",
  issues: ["direction", "date"],
};
const result = {
  ...base,
  type: "result",
  pages: 1,
  engine: "fixture-1",
  rows: [row],
  gaps: [],
};
const error = { ...base, type: "error", code: "unreadable" };
const encode = (x: unknown) => JSON.stringify(x);
// Both peers consume the same complete frames. The first row must never
// survive a rejected second row, even when the invalid field is optional.
const evidenceFields = [
  "description",
  "amount",
  "date",
  "posted",
  "heading",
  "currency",
  "status",
  "originalAmount",
  "originalCurrency",
  "rate",
  "balance",
];
function textBoundaryFrames(values: string[]) {
  return evidenceFields.flatMap((field) =>
    values.map((value) => ({
      ...result,
      rows: [row, { ...row, [field]: value }],
    })),
  );
}
const mixedBoundary = "é食".repeat(128) + "😀".repeat(128);
const validExtractionFrames = [
  job,
  ...textBoundaryFrames([
    "x".repeat(511),
    "x".repeat(512),
    "😀".repeat(256),
    mixedBoundary,
    "Café · Łódź · 東京 · تحويل · ₦ · e\u0301",
  ]),
  { ...job, format: "pdf" },
  { ...job, format: "jpeg" },
  {
    ...result,
    layout: "generic-1",
    accountHint: "card",
    rows: [
      {
        ...row,
        confidenceBps: 8200,
        date: "Dec 1",
        heading: "Debit",
        issues: [],
      },
    ],
  },
  {
    ...result,
    rows: [
      {
        page: 1,
        box: row.box,
        amount: "50",
        issues: ["description", "date", "direction"],
      },
    ],
  },
  result,
  error,
  { ...result, pages: 3, gaps: [2] },
  { ...result, rows: [row, row] },
].map(encode);
const invalidExtractionFrames = [
  ...textBoundaryFrames([
    "x".repeat(513),
    "😀".repeat(256) + "x",
    "😀".repeat(257),
    "😀".repeat(512),
    mixedBoundary + "x",
  ]),
  { ...job, version: 2 },
  { ...job, version: 0 },
  { ...result, layout: "x".repeat(65) },
  { ...result, accountHint: "arbitrary" },
  { ...result, rows: [{ ...row, confidenceBps: 10001 }] },
  { ...result, rows: [{ ...row, description: "  " }] },
  { ...result, rows: [{ ...row, description: String.fromCharCode(55296) }] },
  { ...job, owner: ids.job },
  { ...job, storageKey: "../private" },
  { ...job, format: "exe" },
  { ...job, version: true },
  { ...error, code: "internal path" },
  { ...result, attempt: ids.source },
  { ...result, source: ids.job },
  { ...result, job: ids.source },
  { ...result, pages: 0 },
  { ...result, rows: [] },
  { ...result, gaps: [1] },
  { ...result, gaps: [2] },
  { ...result, pages: 2, gaps: [2, 2] },
  { ...result, rows: Array(1001).fill(row) },
  ...[
    { page: 2 },
    { description: String.fromCharCode(0xfeff) },
    { description: String.fromCharCode(0x85) },
    { description: "ab" + String.fromCharCode(0) },
    { box: [5, 0, 4, 10] },
    { box: [0, 0, 1, 10001] },
    { amount: "" },
    { description: "x".repeat(513) },
    { issues: [] },
    { issues: ["guess"] },
    { currency: null },
    { page: true },
  ].map((p) => ({ ...result, rows: [{ ...row, ...p }] })),
]
  .map(encode)
  .concat([
    "{",
    "null",
    encode(job).replace("{", '{ "version":1,'),
    encode(job).replace("{", '{"version":1,'),
    encode(job) + " ".repeat(1048576),
  ]);

export {
  ids,
  job,
  result,
  error,
  encode,
  validExtractionFrames,
  invalidExtractionFrames,
};
