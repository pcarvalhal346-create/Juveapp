import { describe, expect, it } from 'vitest';
import { SAVE_KEY, SaveManager, defaultSave, sanitize } from '../src/save/SaveManager';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

describe('SaveManager', () => {
  it('guarda recordes e só os substitui quando são batidos', () => {
    const st = new MemoryStorage();
    const s = new SaveManager(st);
    expect(s.recordRun({ score: 500, distance: 320.7, credits: 12 })).toEqual({ newBestScore: true, newBestDistance: true });
    expect(s.recordRun({ score: 300, distance: 400, credits: 3 })).toEqual({ newBestScore: false, newBestDistance: true });
    const again = new SaveManager(st);
    expect(again.data.bestScore).toBe(500);
    expect(again.data.bestDistance).toBe(400);
    expect(again.data.totalCredits).toBe(15);
    expect(again.data.gamesPlayed).toBe(2);
  });

  it('persiste definições', () => {
    const st = new MemoryStorage();
    new SaveManager(st).updateSettings({ quality: 'low', music: false });
    const s = new SaveManager(st);
    expect(s.settings.quality).toBe('low');
    expect(s.settings.music).toBe(false);
    expect(s.settings.sfx).toBe(true);
  });

  it('recupera de dados corrompidos ou inválidos', () => {
    const st = new MemoryStorage();
    st.setItem(SAVE_KEY, '{not json');
    expect(new SaveManager(st).data).toEqual(defaultSave());
    const s = sanitize({ bestScore: -5, bestDistance: 'x', settings: { quality: 'ultra', sfx: 'yes', music: false } });
    expect(s.bestScore).toBe(0);
    expect(s.bestDistance).toBe(0);
    expect(s.settings.quality).toBe('auto');
    expect(s.settings.sfx).toBe(true);
    expect(s.settings.music).toBe(false);
  });

  it('funciona sem armazenamento e quando o armazenamento lança exceções', () => {
    const none = new SaveManager(null);
    expect(none.recordRun({ score: 10, distance: 10, credits: 0 }).newBestScore).toBe(true);
    const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } } as unknown as Storage;
    const s = new SaveManager(throwing);
    expect(s.save()).toBe(false);
    expect(s.data.bestScore).toBe(0);
  });

  it('apagar recordes mantém as definições', () => {
    const s = new SaveManager(new MemoryStorage());
    s.updateSettings({ haptics: false });
    s.recordRun({ score: 99, distance: 50, credits: 5 });
    s.resetRecords();
    expect(s.data.bestScore).toBe(0);
    expect(s.settings.haptics).toBe(false);
  });
});
