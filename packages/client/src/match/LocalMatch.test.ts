import { describe, expect, it } from 'vitest';
import { IDLE_INPUT, SIM_DT } from '@youexist/shared';
import { LocalMatch, type Pose } from './LocalMatch';

const up = { ...IDLE_INPUT, angle: -Math.PI / 2, throttle: 1 };

describe('LocalMatch', () => {
  it('steps the sim at the fixed rate regardless of frame rate', () => {
    const match = new LocalMatch(1);
    for (let i = 0; i < 144; i++) match.update(1 / 144);
    expect(match.state.tick).toBeGreaterThanOrEqual(29);
    expect(match.state.tick).toBeLessThanOrEqual(30);
  });

  it('applies the latest input to the player only', () => {
    const match = new LocalMatch(1, 'idle');
    const bot = match.state.swimmers[1]!;
    const botStart = { x: bot.x, y: bot.y };
    const startY = match.state.swimmers[0]!.y;

    match.setInput(up);
    match.update(0.5);

    expect(match.state.swimmers[0]!.y).toBeLessThan(startY);
    expect({ x: bot.x, y: bot.y }).toEqual(botStart);
  });

  it('sanitises bad input instead of breaking the sim', () => {
    const match = new LocalMatch(1);
    match.setInput({ ...up, angle: Number.NaN, throttle: 50 });
    match.update(0.5);
    const p = match.state.swimmers[0]!;
    expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    expect(Math.hypot(p.vx, p.vy)).toBe(0);
  });

  it('interpolates poses between the previous and current tick', () => {
    const match = new LocalMatch(1, 'idle');
    match.setInput(up);
    match.update(SIM_DT * 10);
    const previousY = match.state.swimmers[0]!.y;
    match.update(SIM_DT);
    const currentY = match.state.swimmers[0]!.y;
    const pose = (alpha: number): Pose => match.pose(0, alpha, { x: 0, y: 0, angle: 0 });

    expect(currentY).toBeLessThan(previousY); // swimming up the track
    expect(pose(0).y).toBeCloseTo(previousY, 9);
    expect(pose(1).y).toBeCloseTo(currentY, 9);
    expect(pose(0.5).y).toBeCloseTo((previousY + currentY) / 2, 9);
  });

  it('delivers a dash press to exactly one tick, even across frames with no tick', () => {
    const match = new LocalMatch(1, 'idle');
    match.update(SIM_DT * 0.5); // part-way into a tick
    match.setInput({ ...up, dash: true });
    match.update(SIM_DT * 0.1); // no tick this frame: press must survive
    match.setInput({ ...up, dash: false });
    match.update(SIM_DT * 3);
    const dashes = match.drainEvents().filter((e) => e.type === 'dash');
    expect(dashes).toEqual([{ type: 'dash', id: 0 }]);
    expect(match.drainEvents()).toEqual([]);
  });

  it('delivers an item press to exactly one tick', () => {
    const match = new LocalMatch(1, 'idle');
    match.state.swimmers[0]!.item = 'shield';
    match.update(SIM_DT * 0.5);
    match.setInput({ ...up, useItem: true });
    match.update(SIM_DT * 0.1); // no tick: press must survive
    match.setInput({ ...up, useItem: false });
    match.update(SIM_DT * 3);
    expect(match.drainEvents().filter((e) => e.type === 'itemUsed')).toEqual([{ type: 'itemUsed', id: 0, kind: 'shield' }]);
    expect(match.state.swimmers[0]!.shield).toBe(true);
  });
});
