// The month, day by day, for the chart beside the claim.

/**
 * Each day of a month, with how many of its logged meals count and how many do not.
 *
 * :param month: "YYYY-MM".
 * :param meals: The month's meals as they count, each with `date` and `reimbursable`.
 * :return: One entry a day, in order: {date, day, counted, lost}.
 */
export function daysOf(month, meals) {
  const [year, number] = month.split("-").map(Number);
  const length = new Date(year, number, 0).getDate();
  return Array.from({ length }, (_, at) => {
    const date = `${month}-${String(at + 1).padStart(2, "0")}`;
    const logged = meals.filter((meal) => meal.date === date);
    const counted = logged.filter((meal) => meal.reimbursable).length;
    return { date, day: at + 1, counted, lost: logged.length - counted };
  });
}
