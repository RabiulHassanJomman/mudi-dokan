import {
  IDLE,
  pauseAt,
  readIcon,
  readLabel,
  readWaiting,
  resumeReading,
  voiceStarted,
  readTap,
  splitSentences,
  startReading,
  stepDone,
  type Reading,
} from '../readAloud';

describe('splitSentences', () => {
  it('splits at । ? ! followed by a space, keeping the mark', () => {
    expect(splitSentences('আজ বিক্রি ৫০০ টাকা। বাকি ২০০ টাকা। ঠিক আছে?')).toEqual([
      'আজ বিক্রি ৫০০ টাকা।',
      'বাকি ২০০ টাকা।',
      'ঠিক আছে?',
    ]);
  });
  it('does not split a decimal number', () => {
    expect(splitSentences('চাল ১.৫ কেজি, 2.5 টাকা।')).toEqual(['চাল ১.৫ কেজি, 2.5 টাকা।']);
  });
  it('splits at a full stop followed by a space', () => {
    expect(splitSentences('Drive চালু হয়েছে. অডিও যাচ্ছে')).toEqual(['Drive চালু হয়েছে.', 'অডিও যাচ্ছে']);
  });
  it('one sentence with no mark stays whole; blanks are dropped', () => {
    expect(splitSentences('৫০ টাকা')).toEqual(['৫০ টাকা']);
    expect(splitSentences('  ')).toEqual([]);
    expect(splitSentences('এক।   দুই।  ')).toEqual(['এক।', 'দুই।']);
  });
});

const playing = (owner: string | null, index = 0): Reading => ({
  ...startReading('এক। দুই। তিন।', owner),
  index,
});

describe('readTap', () => {
  it('starts when nothing is speaking', () => {
    expect(readTap(IDLE, 'a', false)).toBe('start');
    expect(readTap(IDLE, 'a', true)).toBe('start');
  });
  it('pauses its own speech', () => {
    expect(readTap(playing('a'), 'a', false)).toBe('pause');
  });
  it('a row button starts its own text over another button\'s speech', () => {
    expect(readTap(playing('b'), 'a', false)).toBe('start');
    expect(readTap(playing(null), 'a', false)).toBe('start');
  });
  it('the page button also pauses speech nobody owns (auto-read, "রাখা হয়েছে")', () => {
    expect(readTap(playing(null), 'page', true)).toBe('pause');
    expect(readTap(playing('row'), 'page', true)).toBe('start');
  });
  it('resumes what it paused; another button starts its own', () => {
    const p = pauseAt(playing(null, 1), 'page');
    expect(readTap(p, 'page', true)).toBe('resume');
    expect(readTap(p, 'row', false)).toBe('start');
    expect(readTap(p, 'other', true)).toBe('start');
  });
});

describe('readIcon / readLabel', () => {
  it('🔊 when idle or someone else is speaking', () => {
    expect(readIcon(IDLE, 'a', true)).toBe('speaker');
    expect(readIcon(playing('b'), 'a', true)).toBe('speaker');
    expect(readIcon(playing(null), 'a', false)).toBe('speaker');
  });
  it('⏸ while its speech plays, ▶️ while paused', () => {
    expect(readIcon(playing('a'), 'a', false)).toBe('pause');
    expect(readIcon(playing(null), 'a', true)).toBe('pause');
    expect(readIcon(pauseAt(playing('a'), 'a'), 'a', false)).toBe('play');
    expect(readIcon(pauseAt(playing('a'), 'a'), 'b', true)).toBe('speaker');
  });
  it('labels in Bangla', () => {
    expect(readLabel('speaker')).toBe('শুনুন');
    expect(readLabel('pause')).toBe('থামান');
    expect(readLabel('play')).toBe('চালান');
  });
});

describe('reading steps', () => {
  it('starts at the first sentence', () => {
    const r = startReading('এক। দুই।', 'a');
    expect(r).toEqual({ status: 'playing', owner: 'a', sentences: ['এক।', 'দুই।'], index: 0, waiting: true });
  });
  it('empty text is nothing to read', () => {
    expect(startReading(' ', 'a')).toEqual(IDLE);
  });
  it('each finished sentence moves on; after the last it is idle', () => {
    let r = startReading('এক। দুই।', 'a');
    r = stepDone(r);
    expect(r.index).toBe(1);
    expect(r.status).toBe('playing');
    expect(stepDone(r)).toEqual(IDLE);
  });
  it('pause keeps the sentence it was on (resume says it again from its start)', () => {
    const p = pauseAt(playing(null, 2), 'page');
    expect(p).toMatchObject({ status: 'paused', owner: 'page', index: 2 });
  });
  it('pausing when nothing plays changes nothing', () => {
    expect(pauseAt(IDLE, 'a')).toBe(IDLE);
  });
});

describe('loader before the voice starts', () => {
  it('a new reading waits until the phone starts speaking', () => {
    const r = startReading('এক। দুই।', 'a');
    expect(readWaiting(r, 'a', false)).toBe(true);
    expect(readWaiting(voiceStarted(r), 'a', false)).toBe(false);
  });
  it('only the button that plays shows the loader (page button also for screen speech)', () => {
    const r = startReading('এক।', 'a');
    expect(readWaiting(r, 'b', true)).toBe(false);
    expect(readWaiting(startReading('এক।', null), 'page', true)).toBe(true);
    expect(readWaiting(startReading('এক।', null), 'row', false)).toBe(false);
  });
  it('no loader between sentences once the voice has started', () => {
    expect(stepDone(voiceStarted(startReading('এক। দুই।', 'a'))).waiting).toBe(false);
  });
  it('resume waits again until the voice starts', () => {
    const p = pauseAt(voiceStarted(startReading('এক। দুই।', 'a')), 'a');
    const r = resumeReading(p);
    expect(r).toMatchObject({ status: 'playing', waiting: true, owner: 'a' });
    expect(readWaiting(p, 'a', false)).toBe(false);
  });
  it('resume does nothing unless paused', () => {
    expect(resumeReading(IDLE)).toBe(IDLE);
  });
});
