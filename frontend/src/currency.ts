export const formatCadFromCents = (cents: number) =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(
    cents / 100,
  );
export function parseCadToCents(amountText: string) {
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(amountText))
    throw Error("Enter a CAD amount with up to two decimals.");
  const [dollars, fraction = ""] = amountText.split(".");
  return Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
}
