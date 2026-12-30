import React from 'react';
import {
  Camera,
  CameraOff,
  ChevronRight,
  Cpu,
  ExternalLink,
  GitBranch,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RefreshCw,
  Settings2,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import type { ManagedRuntimeStatus, OmniStatus, PublicAppSettings } from '../lib/api';
import { avatarThumbUrl, type AvatarOption } from '../lib/avatars';

export type SessionPhase = 'offline' | 'ready' | 'starting' | 'connecting' | 'live' | 'error';

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  phase: SessionPhase;
  avatars: AvatarOption[];
  selectedAvatarId: string;
  onSelectAvatar: (id: string) => void;
  omni: OmniStatus | null;
  runtime: ManagedRuntimeStatus | null;
  settings: PublicAppSettings | null;
  cameraOn: boolean;
  cameraFacing: 'user' | 'environment';
  muted: boolean;
  reducedMotion: boolean;
  volume: number;
  error: string;
  engineBusy: boolean;
  onStartEngine: () => void;
  onStopEngine: () => void;
  onToggleCamera: () => void;
  onToggleFacing: () => void;
  onSetReducedMotion: (value: boolean) => void;
  onSetVolume: (value: number) => void;
  onRefresh: () => void;
}

function statusLabel(phase: SessionPhase): { label: string; tone: string } {
  switch (phase) {
    case 'live':
      return { label: 'Live now', tone: 'good' };
    case 'ready':
      return { label: 'Engine ready', tone: 'good' };
    case 'starting':
      return { label: 'Loading model', tone: 'warn' };
    case 'connecting':
      return { label: 'Connecting', tone: 'warn' };
    case 'error':
      return { label: 'Needs attention', tone: 'bad' };
    default:
      return { label: 'Engine offline', tone: 'neutral' };
  }
}

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  open,
  onClose,
  phase,
  avatars,
  selectedAvatarId,
  onSelectAvatar,
  omni,
  runtime,
  settings,
  cameraOn,
  cameraFacing,
  muted,
  reducedMotion,
  volume,
  error,
  engineBusy,
  onStartEngine,
  onStopEngine,
  onToggleCamera,
  onToggleFacing,
  onSetReducedMotion,
  onSetVolume,
  onRefresh
}) => {
  if (!open) return null;
  const status = statusLabel(phase);
  const live = phase === 'live' || phase === 'connecting';
  const runtimeLogs = runtime?.logsTail?.slice(-4) ?? [];

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="settings-sheet" role="dialog" aria-modal="true" aria-label="DuckBot Omni settings">
        <header className="sheet-header">
          <div>
            <div className="eyebrow">Control room</div>
            <h2>Settings</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close settings">
            <X size={18} />
          </button>
        </header>

        <div className="sheet-scroll">
          <section className="settings-section avatar-section">
            <div className="section-title">
              <Sparkles size={15} />
              <span>Avatar</span>
              <span className="mini-pill tone-good">
                {avatars.find((item) => item.id === selectedAvatarId)?.name ?? selectedAvatarId}
              </span>
            </div>
            <div className="avatar-grid" role="radiogroup" aria-label="Choose avatar">
              {avatars.map((avatar) => {
                const selected = avatar.id === selectedAvatarId;
                return (
                  <button
                    key={avatar.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`Use avatar ${avatar.name}`}
                    className={`avatar-card ${selected ? 'is-selected' : ''}`}
                    onClick={() => onSelectAvatar(avatar.id)}
                    disabled={live}
                    title={live ? 'End the call to switch avatars' : (avatar.description || avatar.name)}
                  >
                    <span className="avatar-thumb">
                      <img
                        src={avatarThumbUrl(avatar)}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.visibility = 'hidden';
                        }}
                      />
                    </span>
                    <span className="avatar-card-name">{avatar.name}</span>
                    {avatar.description ? (
                      <span className="avatar-card-meta">{avatar.description}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <p className="fine-print avatar-note">
              {live
                ? 'End the call to switch avatars.'
                : 'All avatars are CC0 and load locally. Your pick is remembered on this device.'}
            </p>
          </section>

          <section className="settings-section">
            <div className="section-title">
              <Cpu size={15} />
              <span>MiniCPM-o 5.5 runtime</span>
              <span className={`mini-pill tone-${status.tone}`}>{status.label}</span>
            </div>
            <div className="kv-grid">
              <div><span>Model</span><strong>Q4_K_M · omni + speech</strong></div>
              <div><span>Engine</span><strong>{runtime?.binaryPath ? runtime.binaryPath.split('/').pop() : 'llama-omni-server'}</strong></div>
              <div><span>Model dir</span><strong className="truncate" title={settings?.omniModelDir ?? ''}>{settings?.omniModelDir ?? '—'}</strong></div>
              <div><span>Context</span><strong>{settings?.omniContextSize ? `${Math.round(settings.omniContextSize / 1024)}K` : '—'}</strong></div>
              <div><span>Mode</span><strong>{omni?.mode ?? settings?.runtimeMode ?? 'managed'}</strong></div>
              <div><span>Endpoint</span><strong className="truncate">{runtime?.url ?? omni?.targetUrl ?? 'local managed'}</strong></div>
            </div>
            {omni?.modelPack ? (
              <div className="pack-row">
                <div className="pack-bar"><span style={{ width: `${Math.round((omni.modelPack.presentFiles / Math.max(1, omni.modelPack.totalFiles)) * 100)}%` }} /></div>
                <span className="mono small">{omni.modelPack.presentFiles}/{omni.modelPack.totalFiles} model files</span>
              </div>
            ) : null}
            <div className="button-row">
              {phase === 'offline' || phase === 'error' ? (
                <button className="primary-button" onClick={onStartEngine} disabled={engineBusy || live}>
                  <Sparkles size={15} /> {engineBusy ? 'Warming up…' : 'Start MiniCPM-o'}
                </button>
              ) : null}
              {runtime?.running ? (
                <button className="ghost-button" onClick={onStopEngine} disabled={engineBusy || live}>
                  <Square size={13} /> Stop engine
                </button>
              ) : null}
              <button className="ghost-button" onClick={onRefresh} disabled={engineBusy}>
                <RefreshCw size={13} /> Refresh
              </button>
            </div>
            {error ? <p className="inline-error">{error}</p> : null}
            {runtime?.lastError ? <p className="inline-error">{runtime.lastError}</p> : null}
            {runtimeLogs.length > 0 ? (
              <pre className="log-tail">{runtimeLogs.join('\n')}</pre>
            ) : null}
          </section>

          <section className="settings-section">
            <div className="section-title">
              <Radio size={15} />
              <span>Presence</span>
            </div>
            <div className="setting-row">
              <div>
                <strong>Camera vision</strong>
                <span>Send a frame each second with your voice. Applies on the next call.</span>
              </div>
              <button
                className={`toggle ${cameraOn ? 'on' : ''}`}
                role="switch"
                aria-checked={cameraOn}
                aria-label="Camera vision"
                disabled={live}
                onClick={onToggleCamera}
              >
                <span />
              </button>
            </div>
            <div className="setting-row">
              <div>
                <strong>Camera facing</strong>
                <span>{cameraFacing === 'user' ? 'Front camera' : 'Rear camera'} — used for vision on phones.</span>
              </div>
              <button className="ghost-button compact" onClick={onToggleFacing} disabled={live || !cameraOn}>
                {cameraFacing === 'user' ? <Camera size={14} /> : <CameraOff size={14} />}
                Flip
              </button>
            </div>
            <div className="setting-row">
              <div>
                <strong>Calm motion</strong>
                <span>Reduce orbit animation and post-processing.</span>
              </div>
              <button
                className={`toggle ${reducedMotion ? 'on' : ''}`}
                role="switch"
                aria-checked={reducedMotion}
                aria-label="Calm motion"
                onClick={() => onSetReducedMotion(!reducedMotion)}
              >
                <span />
              </button>
            </div>
            <div className="setting-row">
              <div>
                <strong>Voice volume</strong>
                <span>{volume === 0 ? 'Muted' : `${Math.round(volume * 100)}%`}</span>
              </div>
              <div className="volume-control">
                {volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  aria-label="Voice volume"
                  onChange={(event) => onSetVolume(Number(event.target.value))}
                />
              </div>
            </div>
          </section>

          <section className="settings-section">
            <div className="section-title">
              <Mic size={15} />
              <span>How it works</span>
            </div>
            <ul className="tips-list">
              <li>Tap the orb or press Space to start a full-duplex call. DuckBot listens while speaking, so you can interrupt naturally.</li>
              <li>Speech runs locally through the local GPU. No cloud voice service is used.</li>
              <li>Camera frames stay on your local network and are sent only while a call is live.</li>
              <li>Install this page to your home screen on iOS or Android for a full-screen app.</li>
            </ul>
          </section>

          <section className="settings-section about-section">
            <div className="section-title">
              <GitBranch size={15} />
              <span>DuckBot Omni</span>
            </div>
            <p className="about-copy">
              A real-time 3D companion for MiniCPM-o 5.5. Built on the shoulders of
              <strong> llama.cpp-omni</strong>, <strong>three-vrm</strong>, <strong>open-annie</strong> and the
              <strong> CPM-o Desktop</strong> harness.
            </p>
            <div className="link-row">
              <a className="text-link" href="https://github.com/Franzferdinan51/DuckBot-Omni-Test" target="_blank" rel="noreferrer">
                github.com/Franzferdinan51/DuckBot-Omni-Test <ExternalLink size={12} />
              </a>
            </div>
            <p className="fine-print">
              Avatars: VRoid Project sample models, CC0. Motion: open-annie CC0 pack. Code: MIT.
            </p>
          </section>
        </div>
        <button className="sheet-close-hint" onClick={onClose}>
          Done <ChevronRight size={14} />
        </button>
      </section>
    </div>
  );
};
