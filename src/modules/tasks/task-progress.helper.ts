/**
 * Completion percent of a task: the average progress of its assignees, rounded
 * to one decimal like `avgCompletion` in the tasks report. 0 without assignees.
 */
export function averageProgress(percentages: number[]): number {
  if (!percentages.length) {
    return 0;
  }
  const total = percentages.reduce((sum, value) => sum + value, 0);
  return Math.round((total / percentages.length) * 10) / 10;
}
