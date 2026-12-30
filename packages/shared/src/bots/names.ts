/** Cute names for the bots. Swimmer id n gets names[n % names.length]. */
export const BOT_NAMES: readonly string[] = [
  'Bablu', 'Mishti', 'Pip', 'Noodle', 'Zuzu', 'Fizz', 'Tiko', 'Momo', 'Bean', 'Pixel',
  'Dot', 'Rumi', 'Kiko', 'Lulu', 'Gogo', 'Nori', 'Ziggy', 'Tofu', 'Biscuit', 'Mango',
  'Chai', 'Pickle', 'Waffle', 'Sprout', 'Jelly', 'Boba', 'Pudding', 'Bubbles', 'Taffy', 'Muffin',
];

export function swimmerName(id: number, playerId: number, asObject = false): string {
  if (id === playerId) return asObject ? 'you' : 'You';
  return BOT_NAMES[id % BOT_NAMES.length]!;
}
