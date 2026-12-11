import { describe, expect, it } from 'vitest';
import { emptyInput } from '../src/game/types';
import { InputState } from '../src/input/InputManager';

describe('InputState', () => {
  it('um toque rápido entre dois passos não se perde', () => {
    const s = new InputState();
    s.press('jump', 'finger1');
    s.release('jump', 'finger1');
    const f = s.takeFrame(emptyInput());
    expect(f.jumpPressed).toBe(true);
    expect(f.jumpHeld).toBe(false);
    expect(s.takeFrame(emptyInput()).jumpPressed).toBe(false);
  });

  it('multitouch: segurar o salto enquanto outro dedo faz dash', () => {
    const s = new InputState();
    s.press('jump', 'f1');
    s.takeFrame(emptyInput());
    s.press('dash', 'f2');
    const f = s.takeFrame(emptyInput());
    expect(f.jumpHeld).toBe(true);
    expect(f.jumpPressed).toBe(false);
    expect(f.dashPressed).toBe(true);
  });

  it('a ação só termina quando todas as fontes a largam', () => {
    const s = new InputState();
    s.press('jump', 'key');
    s.press('jump', 'finger');
    s.release('jump', 'key');
    expect(s.held('jump')).toBe(true);
    s.releaseSource('finger');
    expect(s.held('jump')).toBe(false);
  });

  it('carregar com uma segunda fonte enquanto a primeira segura não gera novo "premido"', () => {
    const s = new InputState();
    s.press('jump', 'a');
    s.takeFrame(emptyInput());
    s.press('jump', 'b');
    expect(s.takeFrame(emptyInput()).jumpPressed).toBe(false);
  });

  it('clear limpa tudo (perda de foco)', () => {
    const s = new InputState();
    s.press('slide', 'a');
    s.clear();
    const f = s.takeFrame(emptyInput());
    expect(f.slidePressed).toBe(false);
    expect(f.slideHeld).toBe(false);
  });
});
