import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Square } from 'lucide-react';

/**
 * Dictation into the Answer lab / Mock room scratchpads using the browser's
 * Web Speech API. Nothing is recorded or stored by the app: recognised final
 * phrases are appended to the local scratchpad text, and interim phrases are
 * shown only while the mic is listening.
 *
 * The API is not in TypeScript's DOM lib and is not available in every browser
 * (Firefox, for example, has no implementation), so the minimal surface is
 * typed here and detection gracefully disables the control.
 */

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
  readonly message?: string;
}

interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onstart: ((event: Event) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: ((event: Event) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

interface SpeechWindow extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const speechWindow = window as SpeechWindow;
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null;
}

function speechErrorMessage(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access is blocked. Allow mic permission in your browser, then tap Dictate again.';
    case 'audio-capture':
      return 'No microphone was found. Check your mic and try again.';
    case 'no-speech':
      return 'No speech was detected. Tap Dictate and try again.';
    case 'network':
      return 'Speech recognition needs a network connection in this browser.';
    case 'language-not-supported':
      return 'This browser can’t recognise your language for dictation.';
    case 'aborted':
      return 'Voice input stopped. Tap Dictate to continue.';
    default:
      return 'Voice input stopped unexpectedly. Tap Dictate to try again.';
  }
}

/** Add dictated text to existing scratchpad copy without doubling spaces. */
export function appendDictatedText(previous: string, dictation: string): string {
  const text = dictation.replace(/\s+/g, ' ').trim();
  if (!text) return previous;
  if (!previous) return text;
  return /\s$/.test(previous) ? `${previous}${text}` : `${previous} ${text}`;
}

function joinSpeechParts(parts: string[]): string {
  return parts
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim();
}

export interface VoiceInputController {
  /** Whether this browser exposes the Web Speech API. */
  supported: boolean;
  listening: boolean;
  /** Non-final words shown while the user is still speaking. */
  interim: string;
  error: string | null;
  /** Muted, non-error message (for example after the browser ends a session). */
  notice: string | null;
  start: () => void;
  stop: () => void;
  toggle: () => void;
}

interface UseVoiceInputOptions {
  onTranscript: (text: string) => void;
  /** BCP-47 language tag; defaults to the browser's language. */
  lang?: string;
}

export function useVoiceInput({ onTranscript, lang }: UseVoiceInputOptions): VoiceInputController {
  const [supported] = useState<boolean>(() => Boolean(getSpeechRecognitionConstructor()));
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const listeningRef = useRef(false);
  const stoppingRef = useRef(false);
  const startedRef = useRef(false);
  const ignoreStartUntilRef = useRef(0);
  const stopWatchdogRef = useRef<number | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  const langRef = useRef(lang);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const clearStopWatchdog = useCallback(() => {
    if (stopWatchdogRef.current !== null) {
      window.clearTimeout(stopWatchdogRef.current);
      stopWatchdogRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    clearStopWatchdog();
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    listeningRef.current = false;
    stoppingRef.current = false;
    startedRef.current = false;
    setListening(false);
    setInterim('');
    setNotice(null);
    setError(null);
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        // Recognition already ended; nothing left to stop.
      }
    }
  }, [clearStopWatchdog]);

  // User-initiated Stop: let the browser flush a pending final phrase before
  // ending, then go idle. Pending permission prompts are cancelled instead.
  const stopListening = useCallback(() => {
    clearStopWatchdog();
    const recognition = recognitionRef.current;
    listeningRef.current = false;
    setListening(false);
    setInterim('');
    setNotice(null);
    setError(null);
    if (!recognition) return;
    if (!startedRef.current) {
      recognitionRef.current = null;
      stoppingRef.current = false;
      startedRef.current = false;
      // Avoid an accidental double-click/cancel immediately restarting dictation.
      ignoreStartUntilRef.current = performance.now() + 300;
      try {
        recognition.abort();
      } catch {
        // Permission prompt was already gone.
      }
      return;
    }
    stoppingRef.current = true;
    try {
      recognition.stop();
      // Some browsers can stall before firing `end`; release the session so the
      // button does not stay inert if the flush never completes.
      stopWatchdogRef.current = window.setTimeout(() => {
        stopWatchdogRef.current = null;
        if (!stoppingRef.current) return;
        stoppingRef.current = false;
        startedRef.current = false;
        const stale = recognitionRef.current;
        recognitionRef.current = null;
        if (stale) {
          try {
            stale.abort();
          } catch {
            // Already finished; nothing to abort.
          }
        }
      }, 2000);
    } catch {
      recognitionRef.current = null;
      stoppingRef.current = false;
      startedRef.current = false;
    }
  }, [clearStopWatchdog]);

  const start = useCallback(() => {
    if (listeningRef.current || recognitionRef.current || stoppingRef.current) return;
    clearStopWatchdog();

    const SpeechRecognition = getSpeechRecognitionConstructor();
    if (!SpeechRecognition) {
      setError('Voice input isn’t available in this browser. Chrome, Edge or Safari works best.');
      setNotice(null);
      return;
    }

    setError(null);
    setNotice(null);
    setInterim('');

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.lang = langRef.current || (typeof navigator !== 'undefined' ? navigator.language : '') || 'en-US';

      recognition.onstart = () => {
        if (recognitionRef.current !== recognition) return;
        startedRef.current = true;
        listeningRef.current = true;
        setListening(true);
        setError(null);
        setNotice(null);
      };

      recognition.onresult = (event) => {
        if (recognitionRef.current !== recognition) return;
        const finalParts: string[] = [];
        const interimParts: string[] = [];
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          const transcript = result?.[0]?.transcript ?? '';
          if (!transcript) continue;
          if (result.isFinal) finalParts.push(transcript);
          else interimParts.push(transcript);
        }
        if (stoppingRef.current) {
          // The user tapped Stop; keep only a final phrase flushed by the stop.
          const cleanFlushed = joinSpeechParts(finalParts);
          setInterim('');
          if (cleanFlushed) onTranscriptRef.current(cleanFlushed);
          return;
        }
        setInterim(joinSpeechParts(interimParts));
        const cleanFinal = joinSpeechParts(finalParts);
        if (cleanFinal) onTranscriptRef.current(cleanFinal);
      };

      recognition.onerror = (event) => {
        if (recognitionRef.current !== recognition) return;
        clearStopWatchdog();
        const wasStopping = stoppingRef.current;
        recognitionRef.current = null;
        listeningRef.current = false;
        stoppingRef.current = false;
        startedRef.current = false;
        setListening(false);
        setInterim('');
        if (wasStopping) {
          setError(null);
          setNotice(null);
          return;
        }
        const message = speechErrorMessage(event.error);
        if (event.error === 'no-speech' || event.error === 'aborted') {
          setError(null);
          setNotice(message);
        } else {
          setError(message);
          setNotice(null);
        }
      };

      recognition.onend = () => {
        if (recognitionRef.current !== recognition) return;
        clearStopWatchdog();
        const wasStopping = stoppingRef.current;
        recognitionRef.current = null;
        listeningRef.current = false;
        stoppingRef.current = false;
        startedRef.current = false;
        setListening(false);
        setInterim('');
        if (!wasStopping) setNotice('Voice input stopped. Tap Dictate to continue.');
      };

      recognitionRef.current = recognition;
      stoppingRef.current = false;
      startedRef.current = false;
      // Show the listening state immediately: the browser may first show its
      // microphone permission prompt before firing `start`.
      listeningRef.current = true;
      setListening(true);
      recognition.start();
    } catch {
      recognitionRef.current = null;
      listeningRef.current = false;
      stoppingRef.current = false;
      startedRef.current = false;
      setListening(false);
      setInterim('');
      setError('Voice input couldn’t start. Check your microphone permission and try again.');
    }
  }, [clearStopWatchdog]);

  const toggle = useCallback(() => {
    if (listeningRef.current) stopListening();
    else if (!stoppingRef.current && performance.now() >= ignoreStartUntilRef.current) start();
  }, [start, stopListening]);

  // Stop an in-flight session when the scratchpad unmounts.
  useEffect(
    () => () => {
      const recognition = recognitionRef.current;
      clearStopWatchdog();
      recognitionRef.current = null;
      listeningRef.current = false;
      stoppingRef.current = false;
      startedRef.current = false;
      if (recognition) {
        try {
          recognition.abort();
        } catch {
          // Ignore teardown errors when the browser already closed recognition.
        }
      }
    },
    [clearStopWatchdog]
  );

  return { supported, listening, interim, error, notice, start, stop, toggle };
}

export const ScratchpadVoiceButton: React.FC<{
  voice: VoiceInputController;
  statusId: string;
}> = ({ voice, statusId }) => {
  const label = !voice.supported
    ? 'Voice input isn’t supported in this browser'
    : voice.listening
      ? 'Stop voice dictation'
      : 'Start voice dictation';
  const title = !voice.supported
    ? 'Voice input works in Chrome, Edge and Safari.'
    : voice.listening
      ? 'Stop dictating into the scratchpad'
      : 'Dictate into the scratchpad with your browser’s speech recognition';

  return (
    <button
      type="button"
      className={`scratchpad-voice-btn${voice.listening ? ' is-listening' : ''}`}
      onClick={voice.toggle}
      disabled={!voice.supported}
      aria-label={label}
      aria-pressed={voice.listening}
      aria-describedby={statusId}
      title={title}
    >
      {!voice.supported ? (
        <MicOff size={13} aria-hidden="true" />
      ) : voice.listening ? (
        <Square size={11} fill="currentColor" aria-hidden="true" />
      ) : (
        <Mic size={14} aria-hidden="true" />
      )}
      <span>{voice.listening ? 'Stop' : 'Dictate'}</span>
    </button>
  );
};

export const ScratchpadVoiceStatus: React.FC<{
  voice: VoiceInputController;
  id: string;
}> = ({ voice, id }) => {
  const message = voice.error
    ? voice.error
    : voice.listening
      ? 'Listening — speak naturally.'
      : voice.notice ?? (!voice.supported ? 'Voice input isn’t available in this browser. Chrome, Edge or Safari supports dictation.' : '');

  const tone = voice.error ? ' is-error' : voice.listening ? ' is-listening' : ' is-muted';

  return (
    <p id={id} className={`scratchpad-voice-status${message ? tone : ''}`} role="status" aria-live="polite">
      {voice.listening && <span className="scratchpad-voice-dot" aria-hidden="true" />}
      {message && <span className="scratchpad-voice-copy">{message}</span>}
      {voice.listening && voice.interim && (
        <span className="scratchpad-voice-interim" aria-hidden="true">
          {voice.interim}
        </span>
      )}
    </p>
  );
};
