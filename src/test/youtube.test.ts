import { describe, it, expect } from 'vitest';
import { parseYouTubeUrl, youtubeWatchUrl } from '../lib/youtube';
import { parseVimeoId, safeVideoFileUrl, toGalleryVideos } from '../lib/productMedia';
import { youtubeErrorInfo } from '../lib/youtubePlayer';

const ID = 'M7lc1UVf-VE';

describe('parseYouTubeUrl: every supported link shape yields the validated ID', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s`,
    `https://www.youtube.com/watch?si=abc123&v=${ID}`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `http://www.youtube.com/watch?v=${ID}`,
    `www.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=xyz&t=5`,
    `youtu.be/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}?rel=0`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube.com/v/${ID}`,
    `  https://www.youtube.com/watch?v=${ID}  `,
  ])('%s', (url) => {
    expect(parseYouTubeUrl(url)).toEqual({ id: ID, format: 'video' });
  });

  it('recognises Shorts as portrait', () => {
    expect(parseYouTubeUrl(`https://www.youtube.com/shorts/${ID}`)).toEqual({ id: ID, format: 'short' });
    expect(youtubeWatchUrl({ id: ID, format: 'short' })).toBe(`https://www.youtube.com/shorts/${ID}`);
    expect(youtubeWatchUrl({ id: ID, format: 'video' })).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });
});

describe('parseYouTubeUrl: deceptive, malformed and non-YouTube input is rejected', () => {
  it.each([
    `https://evil.example/?youtube.com/watch?v=${ID}`,
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `https://evilyoutube.com/watch?v=${ID}`,
    `https://www.youtube.com@evil.example/watch?v=${ID}`,
    `https://evil.example\\@www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com:8443/watch?v=${ID}`,
    `javascript:alert(1)//youtube.com/watch?v=${ID}`,
    `data:text/html,<iframe src=https://www.youtube.com/embed/${ID}>`,
    `<iframe src="https://www.youtube.com/embed/${ID}"></iframe>`,
    `ftp://www.youtube.com/watch?v=${ID}`,
    'https://www.youtube.com/watch?v=short',
    `https://www.youtube.com/watch?v=${ID}X`,
    'https://www.youtube.com/watch?v=M7lc1UVf-V!',
    'https://www.youtube.com/watch',
    'https://www.youtube.com/playlist?list=PL123',
    'https://www.youtube.com/@channel',
    `https://www.youtube.com/embed/${ID}/extra`,
    'https://youtu.be/',
    `https://www.youtube-nocookie.com/watch?v=${ID}`,
    `https://xn--yutube-wqf.com/watch?v=${ID}`,
    '',
  ])('%s', (url) => {
    expect(parseYouTubeUrl(url)).toBeNull();
  });
});

describe('toGalleryVideos: only validated media reaches the player', () => {
  it('prefers the stored videoId and keeps legacy URL-only rows working', () => {
    const out = toGalleryVideos([
      { type: 'youtube', videoId: ID, format: 'short', url: 'ignored' },
      { type: 'youtube', url: `https://youtu.be/${ID}` },
    ]);
    expect(out.map((v) => v.kind === 'youtube' && v.video)).toEqual([{ id: ID, format: 'short' }, { id: ID, format: 'video' }]);
  });

  it('drops hostile or unknown items instead of rendering them', () => {
    expect(toGalleryVideos([
      { type: 'youtube', url: `https://evil.example/?youtube.com/watch?v=${ID}` },
      { type: 'youtube', videoId: '<script>' },
      { type: 'mp4', url: 'javascript:alert(1)' },
      { type: 'mp4', url: '/uploads/../api/config.local.php' },
      { type: 'html', url: '<iframe src=//evil>' },
      null,
      'nonsense',
    ])).toEqual([]);
    expect(toGalleryVideos('not an array')).toEqual([]);
  });

  it('keeps existing Vimeo and uploaded video files', () => {
    expect(parseVimeoId('https://vimeo.com/76979871')).toBe('76979871');
    expect(parseVimeoId('https://player.vimeo.com/video/76979871')).toBe('76979871');
    expect(parseVimeoId('https://vimeo.com.evil.example/76979871')).toBeNull();
    expect(safeVideoFileUrl('uploads/videos/a.mp4')).toBe('/uploads/videos/a.mp4');
    expect(safeVideoFileUrl('https://cdn.example.com/v.webm')).toBe('https://cdn.example.com/v.webm');
    expect(safeVideoFileUrl('http://cdn.example.com/v.mp4')).toBeNull();
    expect(safeVideoFileUrl('//evil.example/v.mp4')).toBeNull();
  });
});

describe('youtubeErrorInfo: honest messages, and YouTube only where it can still play', () => {
  it('sends embedding-disabled videos to YouTube without offering a pointless retry', () => {
    expect(youtubeErrorInfo(101)).toEqual({ messageKey: 'video.errorEmbedBlocked', watchLink: true, retry: false });
    expect(youtubeErrorInfo(150)).toEqual({ messageKey: 'video.errorEmbedBlocked', watchLink: true, retry: false });
  });

  it('offers no YouTube link for removed/private or invalid videos', () => {
    expect(youtubeErrorInfo(100)).toMatchObject({ messageKey: 'video.errorUnavailable', watchLink: false });
    expect(youtubeErrorInfo(2)).toMatchObject({ messageKey: 'video.errorInvalid', watchLink: false });
  });

  it('lets a failed load be retried', () => {
    expect(youtubeErrorInfo('load')).toMatchObject({ messageKey: 'video.errorLoad', retry: true, watchLink: true });
  });
});
