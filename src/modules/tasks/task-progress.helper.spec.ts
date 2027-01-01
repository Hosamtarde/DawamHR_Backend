import { averageProgress } from './task-progress.helper';

describe('averageProgress', () => {
  it.each([
    [[], 0],
    [[0, 0], 0],
    [[60], 60],
    [[60, 65], 62.5],
    [[100, 0, 0], 33.3],
    [[100, 100], 100],
  ])('averages %j to %d', (percentages, expected) => {
    expect(averageProgress(percentages)).toBe(expected);
  });
});
