import './ui/styles.css';
import { Game } from './core/Game';

const game = new Game(document.getElementById('app')!);
game.start();

if (game.debug) (window as unknown as { __game: Game }).__game = game;
