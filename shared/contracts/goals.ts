import type { FinancialPlans, SavingsGoal } from "./financial-planning.js";
function toMonthIndex(month: string) {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
}
export function calculateSavingsGoalProgress(
  financialPlans: FinancialPlans,
  goal: SavingsGoal,
  month: string,
) {
  let balance = goal.opening,
    net = 0;
  for (const assignment of Object.values(financialPlans.assignments ?? {})) {
    const assignmentMonth = assignment.date.slice(0, 7);
    if (assignmentMonth > month) continue;
    const signedAllocationCents =
      (assignment.parts.find((allocation) => allocation.goal === goal.id)
        ?.cents ?? 0) * assignment.sign;
    balance += signedAllocationCents;
    if (month === assignmentMonth) net += signedAllocationCents;
  }
  const remaining = Math.max(0, goal.target - balance);
  const remainingContributionMonths = goal.deadline
    ? toMonthIndex(goal.deadline) - toMonthIndex(month) + 1
    : null;
  return {
    balance,
    net,
    remaining,
    required:
      remainingContributionMonths && remainingContributionMonths > 0
        ? Math.ceil(remaining / remainingContributionMonths)
        : null,
    late:
      remainingContributionMonths !== null &&
      remainingContributionMonths <= 0 &&
      remaining > 0,
  };
}
