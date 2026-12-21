import { debit, cardReference } from "./december.js";
// Fixed synthetic source crops are separate from editable fields.
const crops = [
  ["Chequing", "Apr 15", "Pine Market", "95.00"],
  ["Receipt 02", "Apr 16", "Maple Books", "28.00"],
  ["Credit card", "Apr 13", "City Rail", "30.00"],
  ["Receipt 04", "Apr 17", "Cedar Supply", "67.00"],
  ["Credit card", "Apr 13", "Juniper Café", "10.00"],
  ["Card · capture 1", "Dec 04", "Apple", "84.99"],
  ["Card · capture 1", "Dec 05", "North Tech", "249.00"],
  ["Card · capture 2", "Dec 07", "Card payment", "+500.00"],
  ["Chequing · capture 3", "Dec 07", "Card payment", "500.00"],
  ["Card · capture 2", "Dec 08", "North Tech", "+49.00"],
  ["Card · capture 2", "Dec 09", "Music plan", "12.00"],
  ["Card · capture 2", "Dec 05", "North Tech", "249.00"],
  ["Card · separate statement", "Dec 08", "Payment DK42", "+500.00"],
];
export function Evidence({ index }: { index: number }) {
  const source = debit(index);
  const crop = source
    ? [
        source.account,
        "Dec " + source.day,
        "Card payment",
        (source.amount / 100).toFixed(2),
      ]
    : crops[index];
  if (!crop) return <p>Source unavailable</p>;
  const [account, date, merchant, amount] = crop;
  return (
    <details className="source">
      <summary>View source · {account}</summary>
      <svg
        viewBox="0 0 330 96"
        width="100%"
        role="img"
        aria-label={crop.join(" · ")}
      >
        <rect width="330" height="96" fill="#fafbfc" rx="6" />
        <rect width="330" height="34" fill="#23415a" rx="4" />
        <g fontFamily="system-ui" fontSize="15" fill="#183142">
          <text fill="white" x="14" y="22">
            {account}
          </text>
          <text x="14" y="69">
            {date}
          </text>
          <text x="85" y="69" fontWeight="600">
            {merchant}
          </text>
          <text x="316" textAnchor="end" y="69">
            {amount}
          </text>
        </g>
      </svg>
      <small>
        Synthetic source crop · CAD{" "}
        {index === 7
          ? "· Ref " + cardReference
          : source
            ? "· " +
              (source.reference ? "Ref " + source.reference : "No reference")
            : ""}
      </small>
    </details>
  );
}
