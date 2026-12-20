import './ui/styles.css';
import { Engine } from './core/Engine';

const engine = new Engine();
// Acesso para os testes E2E
(window as unknown as { __game: Engine }).__game = engine;
void engine.boot();
