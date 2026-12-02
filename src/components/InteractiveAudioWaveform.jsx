import React, { useCallback, useEffect, useRef, useState } from 'react';

const MIN_CLIP_SEC = 0.1;

function round2(val) {
  return Math.round(val * 100) / 100;
}

export default function InteractiveAudioWaveform({
  audioData,
  trimStart,
  trimEnd,
  onChangeRange,
}) {
  const duration = Math.max(MIN_CLIP_SEC, audioData?.duration || 0);
  const containerRef = useRef(null);
  const audioCtxRef = useRef(null);
  const sourceRef = useRef(null);
  const rafRef = useRef(null);
  const playStartCtxTimeRef = useRef(0);
  const playStartOffsetRef = useRef(0);
  const playingRef = useRef(false);
  const loopRef = useRef(false);
  const rangeRef = useRef({ start: trimStart, end: trimEnd });

  const [isPlaying, setIsPlaying] = useState(false);
  const [loopSelection, setLoopSelection] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(trimStart);
  const [draggingKind, setDraggingKind] = useState(null); // 'start' | 'end' | 'scrub' | null

  useEffect(() => {
    rangeRef.current = { start: trimStart, end: trimEnd };
  }, [trimStart, trimEnd]);

  useEffect(() => {
    loopRef.current = loopSelection;
  }, [loopSelection]);

  const stopPlayback = useCallback((resetPlayheadTo = null) => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (sourceRef.current) {
      try {
        sourceRef.current.onended = null;
        sourceRef.current.stop();
        sourceRef.current.disconnect();
      } catch {
        // already stopped
      }
      sourceRef.current = null;
    }
    playingRef.current = false;
    setIsPlaying(false);
    if (resetPlayheadTo !== null) {
      setPlayheadSec(resetPlayheadTo);
    }
  }, []);

  // Stop playback when a new audio file is loaded or component unmounts
  useEffect(() => {
    stopPlayback(0);
    return () => {
      stopPlayback();
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [audioData, stopPlayback]);

  // Keep playhead clamped within [trimStart, trimEnd] when handles move while paused
  useEffect(() => {
    if (!isPlaying) {
      setPlayheadSec((prev) => {
        if (prev < trimStart || prev > trimEnd) return trimStart;
        return prev;
      });
    }
  }, [trimStart, trimEnd, isPlaying]);

  const startPlaybackAt = useCallback(
    async (offsetSec) => {
      if (!audioData?.audioBuffer) return;
      stopPlayback();

      const { start, end } = rangeRef.current;
      const clampedEnd = Math.min(duration, Math.max(start + MIN_CLIP_SEC, end));
      const clampedStart = Math.max(0, Math.min(start, clampedEnd - MIN_CLIP_SEC));
      let startOffset = offsetSec;
      if (startOffset < clampedStart || startOffset >= clampedEnd - 0.02) {
        startOffset = clampedStart;
      }

      const clipLen = Math.max(0.05, clampedEnd - startOffset);

      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const source = ctx.createBufferSource();
      source.buffer = audioData.audioBuffer;
      source.connect(ctx.destination);

      playStartCtxTimeRef.current = ctx.currentTime;
      playStartOffsetRef.current = startOffset;
      sourceRef.current = source;
      playingRef.current = true;
      setIsPlaying(true);
      setPlayheadSec(startOffset);

      source.onended = () => {
        if (!playingRef.current || sourceRef.current !== source) return;
        if (loopRef.current) {
          startPlaybackAt(rangeRef.current.start);
        } else {
          stopPlayback(rangeRef.current.start);
        }
      };

      source.start(0, startOffset, clipLen);

      const tick = () => {
        if (!playingRef.current || !audioCtxRef.current) return;
        const elapsed = audioCtxRef.current.currentTime - playStartCtxTimeRef.current;
        const current = playStartOffsetRef.current + elapsed;
        const { start: s, end: e } = rangeRef.current;
        if (current >= e) {
          if (loopRef.current) {
            startPlaybackAt(s);
            return;
          }
          stopPlayback(s);
          return;
        }
        setPlayheadSec(Math.min(e, Math.max(s, current)));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [audioData, duration, stopPlayback]
  );

  const togglePlayPause = useCallback(() => {
    if (playingRef.current) {
      stopPlayback();
    } else {
      startPlaybackAt(playheadSec);
    }
  }, [playheadSec, startPlaybackAt, stopPlayback]);

  // Spacebar shortcut (when not focused inside an editable input)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.code !== 'Space') return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) {
        return;
      }
      e.preventDefault();
      togglePlayPause();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlayPause]);

  const clientXToSeconds = useCallback(
    (clientX) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return round2(ratio * duration);
    },
    [duration]
  );

  const handlePointerDown = (kind) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingKind(kind);
    e.currentTarget.setPointerCapture?.(e.pointerId);

    if (kind === 'scrub') {
      const sec = clientXToSeconds(e.clientX);
      const clamped = Math.max(trimStart, Math.min(trimEnd, sec));
      setPlayheadSec(clamped);
      if (playingRef.current) {
        startPlaybackAt(clamped);
      }
    }
  };

  const handlePointerMove = (kind) => (e) => {
    if (draggingKind !== kind) return;
    const sec = clientXToSeconds(e.clientX);

    if (kind === 'start') {
      const nextStart = round2(Math.max(0, Math.min(sec, trimEnd - MIN_CLIP_SEC)));
      onChangeRange(nextStart, trimEnd);
      if (playheadSec < nextStart) setPlayheadSec(nextStart);
    } else if (kind === 'end') {
      const nextEnd = round2(Math.min(duration, Math.max(sec, trimStart + MIN_CLIP_SEC)));
      onChangeRange(trimStart, nextEnd);
      if (playheadSec > nextEnd) setPlayheadSec(nextEnd);
    } else if (kind === 'scrub') {
      const clamped = Math.max(trimStart, Math.min(trimEnd, sec));
      setPlayheadSec(clamped);
    }
  };

  const handlePointerUp = (kind) => (e) => {
    if (draggingKind !== kind) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setDraggingKind(null);
    if (kind === 'scrub' && playingRef.current) {
      startPlaybackAt(playheadSec);
    } else if ((kind === 'start' || kind === 'end') && playingRef.current) {
      startPlaybackAt(rangeRef.current.start);
    }
  };

  const handleResetSelection = () => {
    stopPlayback(0);
    onChangeRange(0, round2(duration));
  };

  const startPct = Math.max(0, Math.min(100, (trimStart / duration) * 100));
  const endPct = Math.max(0, Math.min(100, (trimEnd / duration) * 100));
  const playheadPct = Math.max(0, Math.min(100, (playheadSec / duration) * 100));
  const selectedDuration = Math.max(0, trimEnd - trimStart);

  return (
    <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-5 space-y-4">
      {/* Header Row + Live Selected Duration Badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h2 className="font-body-lg font-semibold text-on-surface">Decoded Audio Waveform</h2>
          <span className="px-2.5 py-0.5 rounded-full bg-primary-fixed text-primary font-label-sm font-semibold tabular-nums">
            Selected: {selectedDuration.toFixed(2)}s
          </span>
        </div>
        <span className="font-label-sm text-on-surface-variant tabular-nums">
          {duration.toFixed(2)}s • {audioData.sampleRate} Hz • {audioData.channels}ch
        </span>
      </div>

      {/* Interactive Waveform Container with Dimmed Outer Regions, Trim Handles & Playhead */}
      <div className="pt-6 pb-1">
        <div
          ref={containerRef}
          onPointerDown={handlePointerDown('scrub')}
          onPointerMove={handlePointerMove('scrub')}
          onPointerUp={handlePointerUp('scrub')}
          className="relative h-32 rounded-xl bg-surface-container-low px-2.5 py-3 flex items-center gap-[2px] select-none touch-none cursor-pointer"
        >
          {/* Waveform Bars */}
          {audioData.peaks.map((peak, idx) => {
            const barSec = ((idx + 0.5) / audioData.peaks.length) * duration;
            const inside = barSec >= trimStart && barSec <= trimEnd;
            return (
              <div
                key={idx}
                style={{ height: `${Math.max(8, Math.round(peak * 100))}%` }}
                className={`flex-1 rounded-full transition-colors duration-75 pointer-events-none ${
                  inside ? 'bg-primary-container' : 'bg-outline-variant/55'
                }`}
              />
            );
          })}

          {/* Left Trimmed-Out Dimmed Overlay */}
          {startPct > 0 && (
            <div
              style={{ width: `${startPct}%` }}
              className="absolute inset-y-0 left-0 rounded-l-xl bg-on-surface/[0.07] pointer-events-none"
            />
          )}

          {/* Right Trimmed-Out Dimmed Overlay */}
          {endPct < 100 && (
            <div
              style={{ width: `${100 - endPct}%` }}
              className="absolute inset-y-0 right-0 rounded-r-xl bg-on-surface/[0.07] pointer-events-none"
            />
          )}

          {/* Active Selected Region Highlight Frame */}
          <div
            style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
            className="absolute inset-y-0 border-y-2 border-primary-container/60 bg-primary-container/[0.05] pointer-events-none"
          />

          {/* Moving Vertical Playhead Line */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-tertiary pointer-events-none z-10"
          >
            <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-tertiary shadow-sm" />
          </div>

          {/* Left Draggable Trim Handle (Start) */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Trim start time"
            aria-valuemin={0}
            aria-valuemax={round2(trimEnd - MIN_CLIP_SEC)}
            aria-valuenow={round2(trimStart)}
            onPointerDown={handlePointerDown('start')}
            onPointerMove={handlePointerMove('start')}
            onPointerUp={handlePointerUp('start')}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                onChangeRange(round2(Math.min(trimStart + 0.5, trimEnd - MIN_CLIP_SEC)), trimEnd);
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onChangeRange(round2(Math.max(0, trimStart - 0.5)), trimEnd);
              }
            }}
            style={{ left: `${startPct}%` }}
            className="absolute inset-y-0 -translate-x-1/2 w-6 flex items-center justify-center cursor-ew-resize z-20 group focus:outline-none"
          >
            {/* Timestamp Tooltip */}
            <span
              className={`absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-primary-container text-on-primary font-label-sm text-[10px] font-medium whitespace-nowrap shadow-sm tabular-nums transition-transform ${
                draggingKind === 'start' ? 'scale-105' : ''
              }`}
            >
              {trimStart.toFixed(2)}s
            </span>
            {/* Vertical Line + Grabber Pill */}
            <div className="w-[3px] h-full bg-primary-container rounded-full relative flex items-center justify-center">
              <div
                className={`w-3.5 h-8 rounded-md bg-primary-container border border-white/80 shadow-md flex flex-col items-center justify-center gap-0.5 transition-transform ${
                  draggingKind === 'start' ? 'scale-110 ring-2 ring-primary/30' : 'group-hover:scale-105'
                }`}
              >
                <span className="w-0.5 h-3 bg-white/80 rounded-full" />
              </div>
            </div>
          </div>

          {/* Right Draggable Trim Handle (End) */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Trim end time"
            aria-valuemin={round2(trimStart + MIN_CLIP_SEC)}
            aria-valuemax={round2(duration)}
            aria-valuenow={round2(trimEnd)}
            onPointerDown={handlePointerDown('end')}
            onPointerMove={handlePointerMove('end')}
            onPointerUp={handlePointerUp('end')}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                onChangeRange(trimStart, round2(Math.min(duration, trimEnd + 0.5)));
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onChangeRange(trimStart, round2(Math.max(trimStart + MIN_CLIP_SEC, trimEnd - 0.5)));
              }
            }}
            style={{ left: `${endPct}%` }}
            className="absolute inset-y-0 -translate-x-1/2 w-6 flex items-center justify-center cursor-ew-resize z-20 group focus:outline-none"
          >
            {/* Timestamp Tooltip */}
            <span
              className={`absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-secondary text-on-secondary font-label-sm text-[10px] font-medium whitespace-nowrap shadow-sm tabular-nums transition-transform ${
                draggingKind === 'end' ? 'scale-105' : ''
              }`}
            >
              {trimEnd.toFixed(2)}s
            </span>
            {/* Vertical Line + Grabber Pill */}
            <div className="w-[3px] h-full bg-secondary rounded-full relative flex items-center justify-center">
              <div
                className={`w-3.5 h-8 rounded-md bg-secondary border border-white/80 shadow-md flex flex-col items-center justify-center gap-0.5 transition-transform ${
                  draggingKind === 'end' ? 'scale-110 ring-2 ring-secondary/30' : 'group-hover:scale-105'
                }`}
              >
                <span className="w-0.5 h-3 bg-white/80 rounded-full" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Compact In-Browser Audio Preview Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlayPause}
            className="px-3.5 py-1.5 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-sm font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] inline-flex items-center gap-1.5 transition-all active:scale-[0.99]"
          >
            <span className="material-symbols-outlined text-[18px]">
              {isPlaying ? 'pause' : 'play_arrow'}
            </span>
            <span>{isPlaying ? 'Pause Selection' : 'Play Selection'}</span>
          </button>

          <button
            type="button"
            onClick={() => setLoopSelection((v) => !v)}
            aria-pressed={loopSelection}
            className={`px-3 py-1.5 rounded-lg font-body-sm font-medium inline-flex items-center gap-1.5 transition-colors ${
              loopSelection
                ? 'bg-primary-fixed text-primary ring-1 ring-primary/30'
                : 'bg-surface-container-low hover:bg-surface-container text-on-surface-variant hover:text-on-surface'
            }`}
            title="Loop selected region"
          >
            <span className="material-symbols-outlined text-[17px]">repeat</span>
            <span>Loop</span>
          </button>

          <button
            type="button"
            disabled={trimStart === 0 && Math.abs(trimEnd - duration) < 0.02}
            onClick={handleResetSelection}
            className="px-3 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container disabled:opacity-40 text-on-surface-variant hover:text-on-surface font-body-sm font-medium inline-flex items-center gap-1.5 transition-colors"
            title="Reset trim range to full clip"
          >
            <span className="material-symbols-outlined text-[17px]">restart_alt</span>
            <span>Reset</span>
          </button>
        </div>

        <div className="flex items-center gap-3 font-label-sm text-on-surface-variant tabular-nums">
          <span>
            Playhead: <strong className="text-on-surface">{playheadSec.toFixed(2)}s</strong>
          </span>
          <span className="hidden sm:inline text-outline">Space to play/pause</span>
        </div>
      </div>
    </div>
  );
}
