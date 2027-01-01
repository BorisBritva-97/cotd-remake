import { it, expect } from 'vitest';
import { bosses, buildBossDeck } from '../bossData.js';
it('all boss decks build', () => {
  for (const b of bosses) {
    const d = buildBossDeck(b);
    // +2 for the hidden attack/defense awakening cards kept in reserve.
    expect(d.length).toBe(b.deck.size + 2);
    console.log(b.id, d.length);
  }
});
