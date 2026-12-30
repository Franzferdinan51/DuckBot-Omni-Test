import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  ExternalLink,
  GitBranch,
  Maximize2,
  Mic,
  MicOff,
  PhoneOff,
  Play,
  Power,
  Radio,
  RefreshCw,
  Settings,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  WifiOff
} from 'lucide-react';
import { AvatarStage, type AvatarStageHandle } from './components/AvatarStage';
import { JunoStage } from './components/JunoStage';
import { SettingsSheet, type SessionPhase } from './components/SettingsSheet';
import type { AvatarState } from './avatar/VrmAvatarEngine';
import {
  getOmniStatus,
  getSettings,
  startManagedRuntime,
  stopManagedRuntime,
  type ManagedRuntimeStatus,
  type OmniStatus,
  type PublicAppSettings
} from './lib/api';
import { OmniAudioCapture, OmniAudioPlayer, listAudioInputs, type AudioInputDevice } from './lib/omniAudio';
import { OmniRealtimeClient } from './lib/omniClient';
import { OmniVideoCapture } from './lib/omniVideo';
import {
  DEFAULT_AVATAR_ID,
  FALLBACK_AVATARS,
  avatarUrl,
  fetchAvatars,
  initialAvatarId,
  type AvatarOption
} from './lib/avatars';

interface Turn {
  id: string;
  text: string;
  at: number;
}

const PROMPTS = [
  'Describe what you see in my room',
  'Give me a quick weather-style briefing',
  'Tell me something surprising about ducks',
  'Help me think through a project idea'
];

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function readStoredNumber(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function readStoredString(key: string, fallback: string): string {
  try {
    return window.localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === '1';
  } catch {
    return fallback;
  }
}

function friendlyError(err: unknown): string {
  if (err instanceof Error) {
    if (/NotAllowedError|Permission dismissed|denied/i.test(err.message)) {
      return 'Microphone or camera permission was denied. Allow it in your browser settings and try again.';
    }
    if (/NotFoundError|Requested device not found/i.test(err.message)) {
      return 'No microphone was found. Check your input device and try again.';
    }
    if (/NotReadableError|TrackStartError|Could not start audio source|busy|blocked by the system/i.test(err.message)) {
      return 'The microphone is busy or blocked. Close other apps using it, and check your system microphone privacy settings.';
    }
    if (/OverconstrainedError|ConstraintNotSatisfiedError/i.test(err.message)) {
      return 'That microphone could not be opened. Try System default or another input device in Settings.';
    }
    return err.message;
  }
  return String(err);
}

export default function App() {
  const [omni, setOmni] = useState<OmniStatus | null>(null);
  const [runtime, setRuntime] = useState<ManagedRuntimeStatus | null>(null);
  const [settings, setSettings] = useState<PublicAppSettings | null>(null);
  const [serverOnline, setServerOnline] = useState(true);
  const [phase, setPhase] = useState<SessionPhase>('offline');
  const [avatarState, setAvatarState] = useState<AvatarState>('idle');
  const [audioLevel, setAudioLevel] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [micDevices, setMicDevices] = useState<AudioInputDevice[]>([]);
  const [micDeviceId, setMicDeviceId] = useState(() => readStoredString('duckbot.micDeviceId', ''));
  const [micDeviceLabel, setMicDeviceLabel] = useState('');
  const [micTesting, setMicTesting] = useState(false);
  const [micTestLevel, setMicTestLevel] = useState(0);
  const [micTestError, setMicTestError] = useState('');
  const [transcript, setTranscript] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [engineBusy, setEngineBusy] = useState(false);
  const [error, setError] = useState('');
  const [avatarReady, setAvatarReady] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const [avatars, setAvatars] = useState<AvatarOption[]>(FALLBACK_AVATARS);
  const [avatarId, setAvatarId] = useState<string>(() => initialAvatarId());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() => prefersReducedMotion());
  const [volume, setVolume] = useState(() => readStoredNumber('duckbot.volume', 0.92));
  const [toast, setToast] = useState('');
  const [clock, setClock] = useState(() => new Date());

  const phaseRef = useRef<SessionPhase>('offline');
  const omniRef = useRef<OmniStatus | null>(null);
  const aloneRef = useRef(true);
  const stageRef = useRef<AvatarStageHandle | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const clientRef = useRef<OmniRealtimeClient | null>(null);
  const captureRef = useRef<OmniAudioCapture | null>(null);
  const micDeviceIdRef = useRef(micDeviceId);
  const micTestingRef = useRef(false);
  const micTesterRef = useRef<OmniAudioCapture | null>(null);
  const playerRef = useRef<OmniAudioPlayer | null>(null);
  const videoRef = useRef(new OmniVideoCapture());
  const modalityRef = useRef<'audio' | 'omni'>('audio');
  const textRef = useRef('');
  const speakingTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const finishingRef = useRef(false);
  const activeTurnRef = useRef<string | null>(null);
  const turnCloseTimerRef = useRef<number | null>(null);
  const speakingRef = useRef(false);
  const previewStreamRef = useRef<MediaStream | null>(null);

  phaseRef.current = phase;
  micDeviceIdRef.current = micDeviceId;
  omniRef.current = omni;
  previewStreamRef.current = previewStream;

  useEffect(() => {
    aloneRef.current = true;
    return () => {
      aloneRef.current = false;
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 4200);
  }, []);

  const ensurePlayer = useCallback(() => {
    if (!playerRef.current) {
      playerRef.current = new OmniAudioPlayer((rms) => {
        setAudioLevel(Math.min(1, rms * 2.6));
      }, readStoredNumber('duckbot.volume', 0.92));
    }
    return playerRef.current;
  }, []);

  useEffect(() => {
    let active = true;
    void fetchAvatars().then((list) => {
      if (!active) return;
      setAvatars(list);
      setAvatarId((current) =>
        list.some((item) => item.id === current) ? current : list[0]?.id || DEFAULT_AVATAR_ID
      );
    });
    return () => {
      active = false;
    };
  }, []);

  const selectedAvatar = useMemo(
    () => avatars.find((item) => item.id === avatarId) ?? avatars[0] ?? FALLBACK_AVATARS[0],
    [avatars, avatarId]
  );

  const selectAvatar = useCallback(
    (nextId: string) => {
      const next = avatars.find((item) => item.id === nextId);
      if (!next) return;
      if (next.id !== avatarId) {
        setAvatarReady(false);
        setAvatarError('');
      }
      setAvatarId(next.id);
      try {
        window.localStorage.setItem('duckbot.avatar', next.id);
      } catch {
        // ignore storage restrictions
      }
      showToast(`Avatar switched to ${next.name}`);
    },
    [avatars, avatarId, showToast]
  );

  useEffect(() => {
    try {
      window.localStorage.setItem('duckbot.volume', String(volume));
    } catch {
      // ignore storage restrictions
    }
    playerRef.current?.setVolume(volume);
  }, [volume]);

  useEffect(() => {
    try {
      window.localStorage.setItem('duckbot.calm', reducedMotion ? '1' : '0');
    } catch {
      // ignore
    }
  }, [reducedMotion]);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return;
    const stored = readStoredNumber('duckbot.calm', -1);
    if (stored === -1) setReducedMotion(media.matches);
  }, []);

  useEffect(() => {
    const video = previewVideoRef.current;
    if (!video) return;
    video.srcObject = previewStream;
    if (previewStream) {
      void video.play().catch(() => undefined);
    }
  }, [previewStream]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const stopMedia = useCallback(() => {
    if (speakingTimerRef.current) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (turnCloseTimerRef.current) {
      window.clearTimeout(turnCloseTimerRef.current);
      turnCloseTimerRef.current = null;
    }
    activeTurnRef.current = null;
    speakingRef.current = false;
    try {
      captureRef.current?.stop();
    } catch {
      // ignore capture teardown quirks
    }
    captureRef.current = null;
    try {
      videoRef.current.stop();
    } catch {
      // ignore
    }
    setPreviewStream(null);
    setMicLevel(0);
    setAudioLevel(0);
    setMuted(false);
  }, []);

  const finishCall = useCallback(
    (options: { message?: string; keepSelection?: boolean } = {}) => {
      if (finishingRef.current) return;
      finishingRef.current = true;
      stopMedia();
      const client = clientRef.current;
      clientRef.current = null;
      if (client) {
        try {
          client.close('client_closed');
        } catch {
          // ignore
        }
      }
      if (!options.keepSelection) {
        setCameraOn(false);
      }
      setPhase((current) => {
        if (options.message) return 'error';
        return current === 'live' || current === 'connecting' || current === 'starting' ? (omniRef.current?.connected ? 'ready' : 'offline') : current;
      });
      setAvatarState('idle');
      if (options.message) setError(options.message);
      window.setTimeout(() => {
        finishingRef.current = false;
      }, 400);
    },
    [stopMedia]
  );

  const refreshStatus = useCallback(async (silent = false) => {
    try {
      const [nextOmni, nextSettings] = await Promise.all([getOmniStatus(), getSettings()]);
      if (!aloneRef.current) return;
      setServerOnline(true);
      setOmni(nextOmni);
      setRuntime(nextOmni.runtime);
      setSettings(nextSettings);
      if (phaseRef.current === 'live' || phaseRef.current === 'connecting') return;
      if (nextOmni.connected) {
        setPhase('ready');
        setError('');
      } else if (nextOmni.runtime.running) {
        setPhase('starting');
      } else if (nextOmni.runtime.phase === 'error') {
        setPhase('error');
        setError(nextOmni.runtime.lastError || nextOmni.error || 'The local runtime reported an error.');
      } else {
        setPhase('offline');
      }
    } catch (err) {
      if (!aloneRef.current) return;
      setServerOnline(false);
      if (!silent && phaseRef.current !== 'live') {
        setPhase('offline');
      }
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    const timer = window.setInterval(() => {
      if (phaseRef.current !== 'live' && phaseRef.current !== 'connecting') {
        void refreshStatus(true);
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [refreshStatus]);

  useEffect(() => {
    return () => {
      try {
        captureRef.current?.stop();
        micTesterRef.current?.stop();
        videoRef.current.stop();
        clientRef.current?.disconnect();
      } catch {
        // ignore
      }
      if (speakingTimerRef.current) window.clearTimeout(speakingTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const startEngine = useCallback(async () => {
    if (engineBusy || phase === 'live' || phase === 'connecting') return;
    setEngineBusy(true);
    setError('');
    setPhase('starting');
    try {
      const status = await startManagedRuntime();
      setRuntime(status);
      const next = await getOmniStatus();
      if (!aloneRef.current) return;
      setOmni(next);
      setRuntime(next.runtime);
      if (next.connected) {
        setPhase('ready');
        setAvatarState('idle');
        showToast('MiniCPM-o 5.5 is awake.');
      } else {
        setPhase('error');
        setError(next.runtime.lastError || next.error || 'The engine started but has not reported ready yet.');
      }
    } catch (err) {
      if (!aloneRef.current) return;
      setPhase('error');
      setError(friendlyError(err));
    } finally {
      if (aloneRef.current) setEngineBusy(false);
    }
  }, [engineBusy, phase, showToast]);

  const stopEngine = useCallback(async () => {
    if (engineBusy || phase === 'live' || phase === 'connecting') return;
    setEngineBusy(true);
    setError('');
    try {
      const status = await stopManagedRuntime();
      setRuntime(status);
      await refreshStatus(true);
      showToast('Engine stopped.');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      if (aloneRef.current) setEngineBusy(false);
    }
  }, [engineBusy, phase, refreshStatus, showToast]);

  const ensureCapture = useCallback(() => {
    if (!captureRef.current) {
      captureRef.current = new OmniAudioCapture({
        onUnit: (audioBase64) => {
          const client = clientRef.current;
          if (!client || !client.isReady()) return;
          const modality = modalityRef.current;
          if (modality === 'omni') {
            const frame = videoRef.current.captureFrame();
            if (!frame) return;
            client.appendUnit({ audioBase64, videoFrameBase64: frame, modality });
          } else {
            client.appendUnit({ audioBase64, modality });
          }
        },
        onLevel: (rms) => {
          const next = Math.min(1, rms * 3.6);
          setMicLevel((prev) => Math.max(next, prev * 0.86));
        },
        onDevice: (label) => {
          setMicDeviceLabel(label);
        }
      });
    }
    return captureRef.current;
  }, []);

  const refreshMicDevices = useCallback(async () => {
    const devices = await listAudioInputs();
    if (aloneRef.current) setMicDevices(devices);
  }, []);

  useEffect(() => {
    void refreshMicDevices();
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    const onChange = () => {
      void refreshMicDevices();
    };
    mediaDevices.addEventListener('devicechange', onChange);
    return () => mediaDevices.removeEventListener('devicechange', onChange);
  }, [refreshMicDevices]);

  const selectMicDevice = useCallback(
    (nextId: string) => {
      const next = nextId || '';
      micDeviceIdRef.current = next;
      setMicDeviceId(next);
      try {
        if (next) window.localStorage.setItem('duckbot.micDeviceId', next);
        else window.localStorage.removeItem('duckbot.micDeviceId');
      } catch {
        // ignore storage restrictions
      }
      captureRef.current?.setDeviceId(next || null);
      setMicTestError('');
      const chosen = micDevices.find((device) => device.deviceId === next);
      showToast(next ? `Microphone: ${chosen?.label ?? 'selected'}` : 'Using system default microphone.');
    },
    [micDevices, showToast]
  );

  const testMic = useCallback(async () => {
    if (micTestingRef.current || phaseRef.current === 'live' || phaseRef.current === 'connecting') return;
    micTestingRef.current = true;
    setMicTesting(true);
    setMicTestError('');
    setMicTestLevel(0);
    const tester = new OmniAudioCapture({
      onUnit: () => {},
      onLevel: (rms) => {
        const next = Math.min(1, rms * 3.6);
        setMicTestLevel((prev) => Math.max(next, prev * 0.86));
      },
      onDevice: (label) => {
        if (label) setMicDeviceLabel(label);
      }
    });
    tester.setDeviceId(micDeviceIdRef.current || null);
    micTesterRef.current = tester;
    try {
      await tester.start();
      const active = tester.getActiveLabel();
      if (active) setMicDeviceLabel(active);
      await refreshMicDevices();
      await new Promise((resolve) => window.setTimeout(resolve, 2600));
    } catch (err) {
      setMicTestError(friendlyError(err));
    } finally {
      tester.stop();
      if (micTesterRef.current === tester) micTesterRef.current = null;
      micTestingRef.current = false;
      setMicTesting(false);
      setMicTestLevel(0);
    }
  }, [refreshMicDevices]);

  const startCapture = useCallback(async () => {
    const capture = ensureCapture();
    capture.setDeviceId(micDeviceIdRef.current || null);
    await capture.start();
    const active = capture.getActiveLabel();
    if (active) setMicDeviceLabel(active);
  }, [ensureCapture]);

  const clearTurnTimer = useCallback(() => {
    if (turnCloseTimerRef.current) {
      window.clearTimeout(turnCloseTimerRef.current);
      turnCloseTimerRef.current = null;
    }
  }, []);

  const scheduleTurnClose = useCallback(() => {
    clearTurnTimer();
    turnCloseTimerRef.current = window.setTimeout(() => {
      turnCloseTimerRef.current = null;
      activeTurnRef.current = null;
      speakingRef.current = false;
      if (phaseRef.current === 'live') setAvatarState('listening');
    }, 2800);
  }, [clearTurnTimer]);

  const beginCall = useCallback(async () => {
    if (!omniRef.current?.connected) {
      void startEngine();
      return;
    }
    if (phaseRef.current === 'connecting' || phaseRef.current === 'live') return;
    setError('');
    setTranscript('');
    textRef.current = '';
    activeTurnRef.current = null;
    speakingRef.current = false;
    clearTurnTimer();
    setAvatarState('thinking');
    setPhase('connecting');

    const modality: 'audio' | 'omni' = cameraOn ? 'omni' : 'audio';
    modalityRef.current = modality;

    try {
      const player = ensurePlayer();
      player.setVolume(volume);
      player.prime();
      // Prime capture inside the same tap gesture for iOS Safari.
      ensureCapture().prime();

      if (modality === 'omni' && !videoRef.current.getMediaStream()) {
        const stream = await videoRef.current.start('camera', {
          facing: cameraFacing,
          onEnded: () => {
            setCameraOn(false);
            setPreviewStream(null);
            if (phaseRef.current === 'live' || phaseRef.current === 'connecting') {
              finishCall({ message: 'Camera stopped — the live call ended.' });
            } else {
              showToast('Camera disconnected.');
            }
          }
        });
        setPreviewStream(stream);
      }

      // Open the microphone before the websocket so mic problems surface
      // immediately with a clear message instead of a half-open call.
      await startCapture();

      const client = new OmniRealtimeClient({
        onSessionCreated: () => {
          if (!aloneRef.current) return;
          setPhase('live');
          setAvatarState('listening');
          stageRef.current?.wave();
        },
        onTextDelta: (text) => {
          textRef.current += text;
          setTranscript(textRef.current);
          speakingRef.current = true;
          setAvatarState('speaking');
          scheduleTurnClose();
        },
        onAudioDelta: (audioBase64, sampleRate) => {
          ensurePlayer().enqueueBase64Pcm(audioBase64, sampleRate ?? 24_000);
          speakingRef.current = true;
          setAvatarState('speaking');
          scheduleTurnClose();
        },
        onListen: () => {
          ensurePlayer().endTurn();
          clearTurnTimer();
          activeTurnRef.current = null;
          speakingRef.current = false;
          setAvatarState('listening');
        },
        onResponseDone: (finalText) => {
          const text = (finalText || textRef.current).trim();
          if (text) {
            textRef.current = text;
            setTranscript(text);
            let id = activeTurnRef.current;
            if (!id) {
              id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
              activeTurnRef.current = id;
              const turnId = id;
              setTurns((prev) => [
                ...prev.slice(-19),
                { id: turnId, text, at: Date.now() }
              ]);
              if (/[!]|great|love|awesome|wonderful|happy/i.test(text)) {
                stageRef.current?.gesture('excited_bounce');
              }
            } else {
              const turnId = id;
              setTurns((prev) =>
                prev.map((turn) => (turn.id === turnId ? { ...turn, text, at: Date.now() } : turn))
              );
            }
          }
          // The duplex engine emits response.done for partial text units while
          // audio and more words are still arriving. Never finalize the turn
          // here: schedule a quiet-window close and reset it on every delta.
          scheduleTurnClose();
        },
        onError: (code, message) => {
          showToast(message || 'Live session error.');
          if (code !== 'tool_denied') {
            finishCall({ message: `${code ? `${code}: ` : ''}${message || 'Live session error.'}` });
          }
        },
        onClosed: (reason) => {
          if (reason === 'client_closed' || reason === 'force_closed_by_user' || reason === 'runtime_stopped') {
            return;
          }
          finishCall({ message: `Live session closed (${reason}).` });
        }
      });

      clientRef.current = client;
      await client.connect({ mode: modality, takeover: true, useTts: true });
    } catch (err) {
      finishCall({ message: friendlyError(err) });
    }
  }, [cameraFacing, cameraOn, clearTurnTimer, ensureCapture, ensurePlayer, finishCall, scheduleTurnClose, showToast, startCapture, startEngine, volume]);

  const endCall = useCallback(() => {
    finishCall();
  }, [finishCall]);

  const handleOrb = useCallback(() => {
    if (phase === 'live' || phase === 'connecting') {
      endCall();
    } else if (phase === 'starting' || engineBusy) {
      showToast('MiniCPM-o is still warming up.');
    } else if (phase === 'offline' || phase === 'error') {
      if (!serverOnline) {
        showToast('Backend server is unreachable. Start the local server.');
      } else {
        void startEngine();
      }
    } else {
      void beginCall();
    }
  }, [beginCall, endCall, engineBusy, phase, serverOnline, showToast, startEngine]);

  const toggleMute = useCallback(() => {
    if (phase !== 'live') return;
    setMuted((current) => {
      const next = !current;
      captureRef.current?.setMuted(next);
      return next;
    });
  }, [phase]);

  const toggleCamera = useCallback(async () => {
    if (phase === 'live' || phase === 'connecting') {
      showToast('End the call to change camera.');
      return;
    }
    if (cameraOn) {
      videoRef.current.stop();
      setPreviewStream(null);
      setCameraOn(false);
      return;
    }
    try {
      const stream = await videoRef.current.start('camera', {
        facing: cameraFacing,
        onEnded: () => {
          setCameraOn(false);
          setPreviewStream(null);
        }
      });
      setPreviewStream(stream);
      setCameraOn(true);
    } catch (err) {
      setError(friendlyError(err));
      showToast(friendlyError(err));
    }
  }, [cameraFacing, cameraOn, phase, showToast]);

  const flipCamera = useCallback(async () => {
    if (phase === 'live' || phase === 'connecting') {
      showToast('End the call to change camera.');
      return;
    }
    const next = cameraFacing === 'user' ? 'environment' : 'user';
    setCameraFacing(next);
    if (cameraOn) {
      try {
        const stream = await videoRef.current.start('camera', {
          facing: next,
          onEnded: () => {
            setCameraOn(false);
            setPreviewStream(null);
          }
        });
        setPreviewStream(stream);
      } catch (err) {
        showToast(friendlyError(err));
      }
    }
  }, [cameraFacing, cameraOn, phase, showToast]);

  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(target.tagName)) return;
      if (event.code === 'Space') {
        event.preventDefault();
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        handleOrb();
      }
      if (event.code === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        else if (phaseRef.current === 'live' || phaseRef.current === 'connecting') endCall();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [endCall, handleOrb, settingsOpen]);

  const live = phase === 'live';
  const busy = phase === 'starting' || phase === 'connecting' || engineBusy;
  const engineOn = Boolean(omni?.connected);
  const status = useMemo(() => {
    if (!serverOnline) return { label: 'Server down', tone: 'bad' };
    if (live) return { label: 'Live', tone: 'good' };
    if (phase === 'starting' || engineBusy) return { label: 'Warming', tone: 'warn' };
    if (phase === 'connecting') return { label: 'Linking', tone: 'warn' };
    if (phase === 'ready') return { label: 'Ready', tone: 'good' };
    if (phase === 'error') return { label: 'Error', tone: 'bad' };
    return { label: 'Offline', tone: 'neutral' };
  }, [engineBusy, live, phase, serverOnline]);

  const visualAvatarState: AvatarState = live ? avatarState : phase === 'starting' || phase === 'connecting' ? 'thinking' : 'idle';
  const energy = live ? Math.max(audioLevel, micLevel * 0.8) : 0.06;
  const statusCopy = (() => {
    if (!serverOnline) return 'Backend offline';
    if (phase === 'starting' || engineBusy) return 'Warming MiniCPM-o 5.5';
    if (phase === 'connecting') return 'Linking the live channel';
    if (phase === 'error') return 'Needs a look';
    if (live) {
      if (muted) return 'Microphone muted';
      if (avatarState === 'speaking') return 'DuckBot is speaking';
      if (avatarState === 'thinking') return 'Thinking';
      return 'Listening — go ahead';
    }
    if (phase === 'ready') return 'Tap the orb to start talking';
    return 'Wake the local model';
  })();
  const timeLabel = clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const isPhone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const modelLabel = omni?.model?.includes('MiniCPM') ? 'MiniCPM-o 5.5' : omni?.model || 'MiniCPM-o 5.5';

  return (
    <div className={`app-shell phase-${phase} ${live ? 'is-live' : ''} ${reducedMotion ? 'calm' : ''}`}>
      <div className="ambient" aria-hidden="true">
        <div className="aurora aurora-a" />
        <div className="aurora aurora-b" />
        <div className="aurora aurora-c" />
        <div className="grid-floor" />
        <div className="stage-glow" />
      </div>

      <div className="stage" aria-hidden="true">
        {selectedAvatar.format === 'glb' ? (
          <JunoStage
            ref={stageRef}
            modelUrl={avatarUrl(selectedAvatar)}
            onReady={() => {
              setAvatarReady(true);
              setAvatarError('');
            }}
            onError={(message) => {
              setAvatarReady(false);
              setAvatarError(message);
            }}
          />
        ) : (
          <AvatarStage
            ref={stageRef}
            state={visualAvatarState}
            audioLevel={live ? audioLevel : 0}
            avatarUrl={avatarUrl(selectedAvatar)}
            reducedMotion={reducedMotion}
            onReady={() => {
              setAvatarReady(true);
              setAvatarError('');
            }}
            onError={(message) => {
              setAvatarReady(false);
              setAvatarError(message);
            }}
          />
        )}
      </div>
      <div className="vignette" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />

      {!avatarReady && !avatarError ? (
        <div className="avatar-loader" role="status">
          <div className="spinner-ring" />
          <span>Summoning avatar</span>
        </div>
      ) : null}

      <header className="topbar">
        <div className="brand">
          <img src="/icon.svg" alt="" className="brand-mark" />
          <div className="brand-text">
            <div className="brand-name">DuckBot <span>Omni</span></div>
            <div className="brand-sub">MiniCPM-o 5.5 · real-time 3D</div>
          </div>
        </div>

        <div className={`status-pill tone-${status.tone}`} aria-live="polite">
          <span className="status-dot" />
          <span>{status.label}</span>
          {live ? <span className="status-time">{timeLabel}</span> : null}
        </div>

        <div className="top-actions">
          <button
            className={`icon-button ${cameraOn ? 'is-active' : ''}`}
            onClick={() => void toggleCamera()}
            title={cameraOn ? 'Turn camera off' : 'Turn camera on'}
            aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
            aria-pressed={cameraOn}
          >
            {cameraOn ? <Camera size={18} /> : <CameraOff size={18} />}
          </button>
          <button
            className="icon-button"
            onClick={fullscreen}
            title="Full screen"
            aria-label="Toggle full screen"
          >
            <Maximize2 size={17} />
          </button>
          <button
            className="icon-button"
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            aria-label="Open settings"
          >
            <Settings size={18} />
          </button>
        </div>
      </header>

      <aside className="hero-copy">
        <div className="eyebrow"><Sparkles size={12} /> Local omni presence</div>
        <h1>
          She can <em>hear</em> you,
          <br />
          <em>see</em> you, and
          <br />
          talk back.
        </h1>
        <p>
          A real-time 3D companion running completely on your local machine. No cloud voice,
          no text-only fallback — full duplex speech with optional vision.
        </p>
        <div className="hero-meta">
          <span><i className="meta-dot mint" /> {modelLabel}</span>
          <span><i className="meta-dot violet" /> Q4_K_M · local</span>
          <span><i className="meta-dot peach" /> {isPhone ? 'Mobile ready' : 'Desktop ready'}</span>
        </div>
        {live && transcript ? (
          <div className="live-note">
            <MessageGlyph />
            <span>Captions are live below.</span>
          </div>
        ) : null}
      </aside>

      <aside className="inspector" aria-label="Session inspector">
        <div className="panel">
          <div className="panel-head">
            <span className="eyebrow">Engine</span>
            <span className={`led ${engineOn ? 'on' : ''}`} />
          </div>
          <div className="engine-title">{engineOn ? 'MiniCPM-o 5.5' : busy ? 'Warming up…' : 'Standby'}</div>
          <div className="engine-sub">
            {engineOn ? 'Full-duplex omni · TTS ready' : busy ? 'Loading weights on local GPU' : 'Local llama-omni-server'}
          </div>
          <div className="meter-row">
            <span>Model pack</span>
            <strong>{omni?.modelPack ? `${omni.modelPack.presentFiles}/${omni.modelPack.totalFiles}` : '—'}</strong>
          </div>
          <div className="pack-bar">
            <span style={{ width: `${omni?.modelPack ? (omni.modelPack.presentFiles / Math.max(1, omni.modelPack.totalFiles)) * 100 : 0}%` }} />
          </div>
          <div className="engine-actions">
            {engineOn ? (
              <span className="chip"><Radio size={12} /> local · 127.0.0.1</span>
            ) : (
              <button className="mini-action" onClick={() => void startEngine()} disabled={busy || !serverOnline}>
                {busy ? <RefreshCw size={13} className="spin" /> : <Power size={13} />}
                {busy ? 'Starting…' : 'Start engine'}
              </button>
            )}
            {!engineOn && runtime?.running ? (
              <button className="mini-action subtle" onClick={() => void stopEngine()} disabled={busy}>Stop</button>
            ) : null}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <span className="eyebrow">Session</span>
            <span className="mono tiny">{turns.length ? `${turns.length} ${turns.length === 1 ? 'reply' : 'replies'}` : 'new'}</span>
          </div>
          <div className="session-row">
            <span>Voice</span>
            <strong>{live ? (muted ? 'Muted' : 'Open') : 'Idle'}</strong>
          </div>
          <div className="session-row">
            <span>Vision</span>
            <strong>{cameraOn ? (cameraFacing === 'user' ? 'Front cam' : 'Rear cam') : 'Off'}</strong>
          </div>
          <div className="session-row">
            <span>Transport</span>
            <strong>WebSocket · PCM 16k</strong>
          </div>
          <div className="session-row">
            <span>Speech</span>
            <strong>16 kHz in · 24 kHz out</strong>
          </div>
          {turns.length ? (
            <div className="turn-log">
              {turns.slice(-2).reverse().map((turn) => (
                <p key={turn.id}>{turn.text}</p>
              ))}
            </div>
          ) : (
            <p className="panel-hint">
              DuckBot remembers the last few turns. Interrupt at any time — listening stays open while she speaks.
            </p>
          )}
        </div>

        <div className="panel subtle-panel">
          <div className="panel-head">
            <span className="eyebrow">Try saying</span>
          </div>
          <ul className="prompt-list">
            {PROMPTS.slice(0, 3).map((prompt) => (
              <li key={prompt}>{prompt}</li>
            ))}
          </ul>
        </div>
      </aside>

      {previewStream ? (
        <div className={`camera-preview-wrap ${cameraFacing === 'user' ? 'mirror' : ''}`}>
          <video ref={previewVideoRef} className="camera-preview" autoPlay playsInline muted />
          <button className="preview-close" onClick={() => void toggleCamera()} aria-label="Turn camera off">
            ×
          </button>
          <span className="preview-label">Vision · {cameraFacing === 'user' ? 'front' : 'rear'}</span>
        </div>
      ) : null}

      <main className="dock-wrap">
        {error || avatarError ? (
          <div className="notice error-notice" role="alert">
            <span>{avatarError ? `Avatar failed to load: ${avatarError}` : error}</span>
            {serverOnline && (phase === 'error' || phase === 'offline') ? (
              <button className="notice-action" onClick={() => void startEngine()} disabled={busy}>
                {busy ? 'Warming…' : 'Try wake'}
              </button>
            ) : null}
          </div>
        ) : null}

        {!serverOnline ? (
          <div className="notice">
            <WifiOff size={15} />
            <span>Backend server is offline. Run <code>npm run dev:server</code> on the host.</span>
            <button className="notice-action" onClick={() => void refreshStatus()}>
              <RefreshCw size={12} /> Retry
            </button>
          </div>
        ) : null}

        {phase === 'offline' && serverOnline ? (
          <div className="wake-card">
            <div className="wake-copy">
              <span className="eyebrow">The model is sleeping</span>
              <strong>Wake MiniCPM-o 5.5</strong>
              <p>Local Q4_K_M omni model · 24.7 GB on disk · first load takes a moment on the local GPU.</p>
            </div>
            <button className="primary-button" onClick={() => void startEngine()} disabled={busy}>
              {busy ? <RefreshCw size={15} className="spin" /> : <Sparkles size={15} />}
              {busy ? 'Warming up…' : 'Start engine'}
            </button>
          </div>
        ) : null}

        {phase === 'starting' || phase === 'connecting' ? (
          <div className="warming-strip" role="status">
            <span className="spinner-ring small" />
            <div>
              <strong>{phase === 'starting' ? 'Waking the model' : 'Opening the live channel'}</strong>
              <span>{phase === 'starting' ? 'Loading MiniCPM-o 5.5 on the local GPU…' : 'Handshaking with llama-omni-server…'}</span>
            </div>
          </div>
        ) : null}

        {live || transcript ? (
          <div className={`caption-card ${transcript ? 'has-text' : ''}`} aria-live="polite">
            <div className="caption-top">
              <span className="speaker-tag">
                <span className="speaker-dot" /> DUCK BOT
              </span>
              <span className="mono tiny">{live ? (avatarState === 'speaking' ? 'speaking' : 'live') : 'last reply'}</span>
            </div>
            <p className="caption-text">
              {transcript || (live ? (avatarState === 'listening' ? 'I\'m listening.' : 'One moment…') : '')}
            </p>
          </div>
        ) : null}

        <section className="control-dock" aria-label="Voice controls">
          <div className="dock-side left">
            <button
              className={`dock-tool ${muted ? 'is-danger' : ''}`}
              onClick={toggleMute}
              disabled={!live}
              title={muted ? 'Unmute microphone' : 'Mute microphone'}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
              aria-pressed={muted}
            >
              {muted ? <MicOff size={18} /> : <Mic size={18} />}
            </button>
            <button
              className="dock-tool"
              onClick={() => void flipCamera()}
              disabled={live || phase === 'connecting'}
              title="Flip camera"
              aria-label="Flip camera"
            >
              {cameraFacing === 'user' ? <Camera size={18} /> : <CameraOff size={18} />}
            </button>
          </div>

          <button
            className={`orb-button ${live ? 'live' : ''} ${busy ? 'busy' : ''} ${phase === 'offline' || phase === 'error' ? 'sleeping' : ''}`}
            onClick={handleOrb}
            aria-label={live ? 'End call' : phase === 'ready' ? 'Start talking' : 'Start engine'}
            aria-pressed={live}
          >
            <span className="orb-rings" aria-hidden="true">
              <i /><i /><i />
            </span>
            <span className="orb-core">
              {live ? <PhoneOff size={24} /> : busy ? <Square size={20} /> : <Mic size={25} />}
            </span>
          </button>

          <div className="dock-side right">
            <div className="wave-bars" aria-hidden="true">
              {Array.from({ length: 16 }).map((_, index) => {
                const pattern = 0.25 + 0.75 * Math.abs(Math.sin(index * 1.71 + 0.6));
                const height = live ? 4 + energy * 32 * pattern : 4 + 3 * pattern;
                return <i key={index} style={{ height: `${height}px`, opacity: live ? 0.55 + energy * 0.45 : 0.35 }} />;
              })}
            </div>
          </div>
        </section>

        <div className="dock-status">
          <span className={`status-led ${status.tone}`} />
          <span>{statusCopy}</span>
          <span className="dock-hint">{live ? 'Space to end · Esc to close' : phase === 'ready' ? 'Space to talk' : ''}</span>
        </div>
      </main>

      <footer className="footer-links">
        <a href="https://github.com/Franzferdinan51/DuckBot-Omni-Test" target="_blank" rel="noreferrer">
          <GitBranch size={13} /> DuckBot-Omni-Test <ExternalLink size={11} />
        </a>
        <span className="footer-sep">·</span>
        <span>Local-first · MiniCPM-o 5.5 Q4_K_M</span>
      </footer>

      {toast ? <div className="toast" role="status">{toast}</div> : null}

      <SettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        phase={phase}
        avatars={avatars}
        selectedAvatarId={selectedAvatar.id}
        onSelectAvatar={selectAvatar}
        omni={omni}
        runtime={runtime}
        settings={settings}
        cameraOn={cameraOn}
        cameraFacing={cameraFacing}
        micDevices={micDevices}
        micDeviceId={micDeviceId}
        micDeviceLabel={micDeviceLabel}
        micTesting={micTesting}
        micTestLevel={micTestLevel}
        micTestError={micTestError}
        onSelectMicDevice={selectMicDevice}
        onRefreshMicDevices={refreshMicDevices}
        onTestMic={testMic}
        muted={muted || volume === 0}
        reducedMotion={reducedMotion}
        volume={volume}
        error={error || avatarError}
        engineBusy={busy}
        onStartEngine={() => void startEngine()}
        onStopEngine={() => void stopEngine()}
        onToggleCamera={() => void toggleCamera()}
        onToggleFacing={() => void flipCamera()}
        onSetReducedMotion={setReducedMotion}
        onSetVolume={setVolume}
        onRefresh={() => void refreshStatus()}
      />
    </div>
  );
}

function MessageGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-8 8H7l-4 3V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8Z" />
    </svg>
  );
}
