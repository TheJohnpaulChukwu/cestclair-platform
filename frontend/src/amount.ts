export const money = (n: number) =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(
    n / 100,
  );
export function amount(v: string) {
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(v))
    throw Error("Enter a CAD amount with up to two decimals.");
  const [whole, part = ""] = v.split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
}
