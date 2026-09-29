import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, Loader2, Play } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { getConsentStatus } from '@/lib/cookieConsent';
import { YOUTUBE_EMBED_HOST, youtubeThumbnailUrl, youtubeWatchUrl, type YouTubeRef } from '@/lib/youtube';
import { loadYouTubeIframeApi, youtubeErrorInfo, type VideoErrorInfo, type YTPlayer } from '@/lib/youtubePlayer';

type Phase = 'idle' | 'loading' | 'ready' | 'error';

/** How long the player may take to report ready before we say so. */
const READY_TIMEOUT_MS = 20_000;

interface YouTubeVideoProps {
  video: YouTubeRef;
  title: string;
}

/**
 * A click-to-play YouTube player inside the product media frame.
 *
 * Nothing loads from YouTube until the shopper presses play (and the thumbnail
 * only loads with cookie consent), so the video can never delay the title,
 * price or buy buttons. Playback starts from that press — never on its own.
 * Unmounting (switching to a photo, another video or another page) destroys
 * the player, which stops playback.
 */
export default function YouTubeVideo({ video, title }: YouTubeVideoProps) {
  const { t } = useI18n();
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const timerRef = useRef<number>();
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<(VideoErrorInfo & { code: string }) | null>(null);
  const [remoteThumb] = useState(() => getConsentStatus() === 'accepted');

  const teardown = useCallback(() => {
    window.clearTimeout(timerRef.current);
    try {
      playerRef.current?.destroy();
    } catch {
      /* the iframe is already gone */
    }
    playerRef.current = null;
    mountRef.current?.replaceChildren();
  }, []);

  useEffect(() => teardown, [teardown]);

  const fail = useCallback((code: number | 'load') => {
    teardown();
    setError({ ...youtubeErrorInfo(code), code: String(code) });
    setPhase('error');
  }, [teardown]);

  const start = useCallback(async () => {
    setError(null);
    setPhase('loading');
    let api;
    try {
      api = await loadYouTubeIframeApi();
    } catch {
      fail('load');
      return;
    }
    const host = mountRef.current;
    if (!host) return;
    const target = document.createElement('div');
    host.replaceChildren(target);
    timerRef.current = window.setTimeout(() => fail('load'), READY_TIMEOUT_MS);
    playerRef.current = new api.Player(target, {
      host: YOUTUBE_EMBED_HOST,
      videoId: video.id,
      width: '100%',
      height: '100%',
      playerVars: {
        // The shopper just pressed play; this honours that press. Browsers may
        // still require a second tap on YouTube's own button, which is fine.
        autoplay: 1,
        playsinline: 1,
        rel: 0,
        origin: window.location.origin,
      },
      events: {
        onReady: (event) => {
          window.clearTimeout(timerRef.current);
          event.target.getIframe().setAttribute('title', title);
          setPhase('ready');
        },
        onError: (event) => fail(event.data),
      },
    });
  }, [video.id, title, fail]);

  // Shorts are portrait. Either way the player never drops below YouTube's
  // 200×200 minimum, and the frame around it keeps its size, so nothing moves.
  const box = video.format === 'short'
    ? 'h-full min-w-[200px] max-w-full aspect-[9/16]'
    : 'w-full min-h-[200px] max-h-full aspect-video';

  return (
    <div
      className="absolute inset-0 flex items-center justify-center bg-neutral-950"
      data-video-state={phase}
      data-video-error={error?.code}
    >
      <div className={`relative ${box}`}>
        <div ref={mountRef} className="absolute inset-0 [&>iframe]:h-full [&>iframe]:w-full" />

        {(phase === 'idle' || phase === 'loading') && (
          <button
            type="button"
            onClick={() => void start()}
            disabled={phase === 'loading'}
            aria-label={`${t('video.play')}: ${title}`}
            className="group absolute inset-0 flex flex-col items-center justify-center gap-2 overflow-hidden px-4 text-center text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-white"
          >
            {remoteThumb && (
              <img src={youtubeThumbnailUrl(video.id)} alt="" className="absolute inset-0 h-full w-full object-cover" decoding="async" />
            )}
            <span className="absolute inset-0 bg-black/45" aria-hidden="true" />
            <span className="relative inline-flex h-16 w-16 items-center justify-center rounded-full bg-white text-neutral-900 shadow-lg transition-transform group-hover:scale-105" aria-hidden="true">
              {phase === 'loading'
                ? <Loader2 className="h-7 w-7 animate-spin" />
                : <Play className="ml-1 h-7 w-7" fill="currentColor" />}
            </span>
            <span className="relative text-base font-semibold">{phase === 'loading' ? t('video.loading') : t('video.play')}</span>
            <span className="relative text-xs text-white/85">{t('video.privacyNote')}</span>
          </button>
        )}

        {phase === 'error' && error && (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-neutral-900 p-4 text-center text-white">
            <AlertCircle className="h-7 w-7 shrink-0" aria-hidden="true" />
            <p className="max-w-sm text-[15px] leading-relaxed">{t(error.messageKey)}</p>
            <div className="flex flex-wrap justify-center gap-2">
              {error.retry && (
                <button type="button" onClick={() => void start()} className="inline-flex min-h-11 items-center rounded-lg bg-white px-4 text-sm font-semibold text-neutral-900">
                  {t('video.retry')}
                </button>
              )}
              {error.watchLink && (
                <a
                  href={youtubeWatchUrl(video)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-white/70 px-4 text-sm font-semibold text-white"
                >
                  {t('video.watchOnYouTube')}
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
