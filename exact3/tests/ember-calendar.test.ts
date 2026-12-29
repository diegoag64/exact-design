import { expect, test } from 'bun:test';
import { loadBoard, loadDay } from '../ember/app';

test('Ember keeps English date labels across leap days and the Unix epoch', () => {
  const leapDay = Date.UTC(2024, 1, 29) / 86400000;
  const board = loadBoard('', leapDay);
  expect(board.label).toBe('Thursday, February 29');
  expect(board.week.at(-1)).toMatchObject({ weekday: 'Thu', date: '29' });
  expect(board.weights.at(-1)?.label).toBe('Feb 29');
  expect(loadDay('', leapDay, '2024-02-23').label).toBe('Friday, Feb 23');
  expect(loadBoard('', -1).label).toBe('Wednesday, December 31');
});
