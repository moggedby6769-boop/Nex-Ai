// Procedural Web Audio API sound generator and HTML5 audio engine for NEX messaging, stories, and profile music.

export interface StoryAudioTrackInput {
  preset?: string;
  audioUrl?: string;
  clipStartSec?: number;
  durationSec?: number;
  volume?: number;
}

class NexAudioEngine {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private progressTimer: number | null = null;
  private gain: GainNode | null = null;
  private htmlAudio: HTMLAudioElement | null = null;
  private currentPreset: string | null = null;
  private masterVolume = 0.55;
  private muted = false;
  private elapsedSec = 0;

  public ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.htmlAudio) {
      this.htmlAudio.muted = muted;
      this.htmlAudio.volume = muted ? 0 : this.masterVolume;
    }
  }

  public setVolume(vol: number) {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.htmlAudio) {
      this.htmlAudio.volume = this.muted ? 0 : this.masterVolume;
    }
  }

  // Natural Telegram/iOS-style delicate outgoing message pop
  public playSendSound() {
    try {
      const ctx = this.ensureContext();
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.065);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.048, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);
    } catch {
      // Ignore browser autoplay restrictions
    }
  }

  // Gentle incoming message chime
  public playReceiveSound() {
    try {
      const ctx = this.ensureContext();
      const now = ctx.currentTime;
      const notes = [698.46, 932.33];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.055);
        g.gain.setValueAtTime(0.001, now + idx * 0.055);
        g.gain.linearRampToValueAtTime(0.042, now + idx * 0.055 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0008, now + idx * 0.055 + 0.17);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + idx * 0.055);
        osc.stop(now + idx * 0.055 + 0.19);
      });
    } catch {
      // Ignore browser autoplay restrictions
    }
  }

  public playChime(type: 'message' | 'ring' | 'gift' = 'message') {
    try {
      const ctx = this.ensureContext();
      const now = ctx.currentTime;
      if (type === 'gift') {
        const freqs = [523.25, 659.25, 783.99, 1046.5];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now + idx * 0.07);
          g.gain.setValueAtTime(0.001, now + idx * 0.07);
          g.gain.linearRampToValueAtTime(0.07, now + idx * 0.07 + 0.03);
          g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.35);
          osc.connect(g);
          g.connect(ctx.destination);
          osc.start(now + idx * 0.07);
          osc.stop(now + idx * 0.07 + 0.38);
        });
        return;
      }

      if (type === 'message') {
        this.playReceiveSound();
        return;
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(now + 0.3);
    } catch {
      // Ignore autoplay blocks
    }
  }

  public async playStoryTrack(
    track: StoryAudioTrackInput | null,
    onProgress?: (currentSec: number, durationSec: number) => void
  ): Promise<boolean> {
    this.stop();
    if (!track) return false;

    if (typeof track.volume === 'number') {
      this.masterVolume = Math.max(0, Math.min(1, track.volume));
    }

    if (track.audioUrl) {
      try {
        const audio = new Audio(track.audioUrl);
        audio.loop = true;
        audio.muted = this.muted;
        audio.volume = this.muted ? 0 : this.masterVolume;
        const startAt = Math.max(0, Number(track.clipStartSec || 0));
        audio.addEventListener(
          'loadedmetadata',
          () => {
            if (startAt > 0 && audio.duration > startAt + 1) {
              audio.currentTime = startAt;
            }
          },
          { once: true }
        );
        if (onProgress) {
          audio.addEventListener('timeupdate', () => {
            const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : track.durationSec || 45;
            onProgress(audio.currentTime, dur);
          });
        }
        this.htmlAudio = audio;
        await audio.play();
        return true;
      } catch {
        // Fallback to built-in synth if HTML5 audio fails or autoplay blocked
      }
    }

    const preset = track.preset || 'obsidian';
    const totalDur = Math.max(10, Number(track.durationSec) || 45);
    this.elapsedSec = Math.max(0, Math.min(totalDur, Number(track.clipStartSec || 0)));
    this.currentPreset = preset;

    const scales: Record<string, number[]> = {
      obsidian: [220, 261.63, 329.63, 392.0, 440],
      violet: [246.94, 293.66, 369.99, 440, 493.88],
      cyan: [261.63, 329.63, 392.0, 493.88, 523.25],
      velvet: [196.0, 246.94, 293.66, 369.99, 440],
      dawn: [220, 277.18, 329.63, 415.3, 440],
    };
    const notes = scales[preset] || scales.obsidian;
    let step = Math.floor((track.clipStartSec || 0) % notes.length);

    const triggerNote = () => {
      if (this.currentPreset !== preset || this.muted) return;
      try {
        const ctx = this.ensureContext();
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const noteGain = ctx.createGain();
        this.gain = noteGain;

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(notes[step % notes.length], ctx.currentTime);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(950, ctx.currentTime);

        const peak = Math.max(0.005, 0.08 * this.masterVolume);
        noteGain.gain.setValueAtTime(0.001, ctx.currentTime);
        noteGain.gain.linearRampToValueAtTime(peak, ctx.currentTime + 0.16);
        noteGain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.12);

        osc.connect(filter);
        filter.connect(noteGain);
        noteGain.connect(ctx.destination);

        osc.start();
        osc.stop(ctx.currentTime + 1.15);
        step += 1;
      } catch {
        // Ignore
      }
    };

    triggerNote();
    this.timer = window.setInterval(triggerNote, 920);
    if (onProgress) {
      onProgress(this.elapsedSec, totalDur);
      this.progressTimer = window.setInterval(() => {
        this.elapsedSec = (this.elapsedSec + 0.25) % totalDur;
        onProgress(this.elapsedSec, totalDur);
      }, 250);
    }
    return true;
  }

  public seek(sec: number) {
    this.elapsedSec = Math.max(0, sec);
    if (this.htmlAudio && Number.isFinite(this.htmlAudio.duration)) {
      this.htmlAudio.currentTime = Math.max(0, Math.min(this.htmlAudio.duration, sec));
    }
  }

  public stop() {
    this.currentPreset = null;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.progressTimer !== null) {
      clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
    if (this.htmlAudio) {
      this.htmlAudio.pause();
      this.htmlAudio.src = '';
      this.htmlAudio = null;
    }
    if (this.gain && this.ctx) {
      try {
        this.gain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      } catch {}
    }
  }
}

export const nexAudio = new NexAudioEngine();
