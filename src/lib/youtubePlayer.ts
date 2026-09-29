/**
 * The official YouTube IFrame Player API, loaded on demand.
 * https://developers.google.com/youtube/iframe_api_reference
 *
 * Nothing is fetched from YouTube until a shopper chooses to play a video.
 * No API key is involved: the IFrame API needs none.
 */

export interface YTPlayer {
  destroy(): void;
  getIframe(): HTMLIFrameElement;
  pauseVideo(): void;
}

interface YTPlayerEvent {
  target: YTPlayer;
  data: number;
}

interface YTPlayerOptions {
  host?: string;
  videoId: string;
  width?: string | number;
  height?: string | number;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: YTPlayerEvent) => void;
    onError?: (event: YTPlayerEvent) => void;
    onStateChange?: (event: YTPlayerEvent) => void;
  };
}

export interface YTNamespace {
  Player: new (element: HTMLElement, options: YTPlayerOptions) => YTPlayer;
}

declare global {
  interface Window {
    YT?: Partial<YTNamespace>;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';

let pending: Promise<YTNamespace> | null = null;

export function loadYouTubeIframeApi(timeoutMs = 15_000): Promise<YTNamespace> {
  if (typeof window.YT?.Player === 'function') return Promise.resolve(window.YT as YTNamespace);
  if (pending) return pending;

  pending = new Promise<YTNamespace>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = (reason: string) => {
      window.clearTimeout(timer);
      pending = null;
      script.remove();
      reject(new Error(reason));
    };
    const timer = window.setTimeout(() => fail('timeout'), timeoutMs);
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timer);
      previous?.();
      if (typeof window.YT?.Player === 'function') resolve(window.YT as YTNamespace);
      else fail('no-player');
    };
    script.src = IFRAME_API_SRC;
    script.async = true;
    script.onerror = () => fail('load');
    document.head.appendChild(script);
  });
  return pending;
}

export interface VideoErrorInfo {
  /** i18n key of the Bangla/English message. */
  messageKey: string;
  /** Offer "watch on YouTube" — only where YouTube itself can still play it. */
  watchLink: boolean;
  retry: boolean;
}

/**
 * Player error codes from the IFrame API reference (onError), plus our own
 * load failure. 101/150 mean the owner disabled embedding: that cannot be
 * worked around from this site, so the only honest option is YouTube itself.
 */
export function youtubeErrorInfo(code: number | 'load'): VideoErrorInfo {
  switch (code) {
    case 2:
      return { messageKey: 'video.errorInvalid', watchLink: false, retry: false };
    case 100:
      return { messageKey: 'video.errorUnavailable', watchLink: false, retry: false };
    case 101:
    case 150:
      return { messageKey: 'video.errorEmbedBlocked', watchLink: true, retry: false };
    case 153:
      // Missing referrer/identity — a configuration problem, not the viewer's.
      return { messageKey: 'video.errorConfig', watchLink: true, retry: true };
    case 'load':
      return { messageKey: 'video.errorLoad', watchLink: true, retry: true };
    default:
      return { messageKey: 'video.errorPlayback', watchLink: true, retry: true };
  }
}
