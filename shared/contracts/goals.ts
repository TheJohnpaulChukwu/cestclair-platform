import type { FinancialPlans, Goal } from "./financial-planning.js";
function index(s: string) {
  return Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7));
}
export function progress(p: FinancialPlans, g: Goal, month: string) {
  let balance = g.opening,
    net = 0;
  for (const a of Object.values(p.assignments ?? {})) {
    const m = a.date.slice(0, 7);
    if (m > month) continue;
    const value = (a.parts.find((s) => s.goal === g.id)?.cents ?? 0) * a.sign;
    balance += value;
    if (month === m) net += value;
  }
  const remaining = Math.max(0, g.target - balance);
  const slots = g.deadline ? index(g.deadline) - index(month) + 1 : null;
  return {
    balance,
    net,
    remaining,
    required: slots && slots > 0 ? Math.ceil(remaining / slots) : null,
    late: slots !== null && slots <= 0 && remaining > 0,
  };
}
