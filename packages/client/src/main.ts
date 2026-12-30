import Phaser from 'phaser';
import { MatchScene } from './scenes/MatchScene';

// Portrait-first: 720x1280 is always visible; EXPAND grows the wider side to fill the screen.
const game = new Phaser.Game({
  type: Phaser.AUTO,
  backgroundColor: '#070b1a',
  scale: {
    parent: 'game',
    mode: Phaser.Scale.EXPAND,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: 720,
    height: 1280,
  },
  input: {
    activePointers: 2,
  },
  disableContextMenu: true,
  scene: [MatchScene],
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => game.destroy(true));
}
