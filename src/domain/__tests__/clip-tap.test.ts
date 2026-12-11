import { clipIcon, clipTap } from '../clipTap';

describe('clipTap', () => {
  it('starts a clip that is not loaded', () => {
    expect(clipTap(null, false, 'a')).toBe('start');
    expect(clipTap('b', true, 'a')).toBe('start');
  });
  it('pauses the clip that is playing', () => {
    expect(clipTap('a', true, 'a')).toBe('pause');
  });
  it('resumes a paused clip', () => {
    expect(clipTap('a', false, 'a')).toBe('resume');
  });
  it('starts again after a clip ended (current cleared)', () => {
    expect(clipTap(null, false, 'a')).toBe('start');
  });
});

describe('clipIcon', () => {
  it('shows ⏸ only on the playing clip', () => {
    expect(clipIcon('a', true, 'a')).toBe('pause');
    expect(clipIcon('a', true, 'b')).toBe('play');
    expect(clipIcon('a', false, 'a')).toBe('play');
    expect(clipIcon(null, false, null)).toBe('play');
  });
});

describe('loader until the clip starts', () => {
  it('the tapped clip shows the loader while it loads', () => {
    expect(clipIcon('a', false, 'a', true)).toBe('loading');
    expect(clipIcon('a', false, 'b', true)).toBe('play');
  });
  it('once it plays the loader goes', () => {
    expect(clipIcon('a', true, 'a', true)).toBe('pause');
  });
  it('a second tap on the loading clip does nothing', () => {
    expect(clipTap('a', false, 'a', true)).toBe('wait');
  });
  it('another clip can still be tapped while one loads', () => {
    expect(clipTap('a', false, 'b', true)).toBe('start');
  });
});
