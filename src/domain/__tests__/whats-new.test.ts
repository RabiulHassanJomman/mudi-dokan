import { SMALL_FIXES, WHATS_NEW, readSeen, seenNow, whatsNew, whatsNewWords, type NewThing } from '../whatsNew';

const n = (id: number): NewThing => ({ id, icon: 'check', title: `ত${id}`, text: 'ক।' });
const all = [1, 2, 3, 4, 5, 6].map(n);
const ids = (t: NewThing[]) => t.map((x) => x.id);

it('after an update: only what came since, newest first; phones that skipped updates get all they missed', () => {
  expect(ids(whatsNew({ code: 100, id: 5 }, 101, all))).toEqual([6]);
  expect(ids(whatsNew({ code: 90, id: 3 }, 101, all))).toEqual([6, 5, 4]);
});
it('same version again: nothing, even with something new in the list', () => expect(whatsNew({ code: 101, id: 5 }, 101, all)).toEqual([]));
it('an update with nothing to tell: the short line', () => expect(whatsNew({ code: 100, id: 6 }, 101, all)).toEqual([SMALL_FIXES]));
it('from an app that did not have this notice: the newest few', () => expect(ids(whatsNew(null, 101, all))).toEqual([6, 5, 4, 3]));
it('ঠিক আছে: not shown again until the next update', () => {
  const seen = seenNow(101, all);
  expect(seen).toEqual({ code: 101, id: 6 });
  expect(whatsNew(seen, 101, all)).toEqual([]);
});
it('saved text', () => {
  expect(readSeen(JSON.stringify({ code: 7, id: 2 }))).toEqual({ code: 7, id: 2 });
  for (const t of [null, '', 'x', '{}', '{"code":"a","id":1}']) expect(readSeen(t)).toBeNull();
});
it('the real list: ids go up by one, each short, read aloud in full', () => {
  expect(WHATS_NEW.map((x) => x.id)).toEqual(WHATS_NEW.map((_, k) => k + 1));
  for (const x of WHATS_NEW) {
    expect(x.text.length).toBeLessThanOrEqual(110);
    expect(whatsNewWords(WHATS_NEW)).toContain(x.text);
  }
});
