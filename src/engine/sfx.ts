// Procedural 16-Bit Retro WebAudio Sound Synthesizer (Zero external assets required)
import { platformAudio, type WebAudioLikeContext } from '../platform';

export type CosmeticAudioPreset = 'standard' | 'plasma' | 'waaagh' | 'imperial' | 'soulfire';
export type CosmeticAudioKind = 'hit' | 'crit' | 'roll';

class PixelSoundEngine {
  public muted = false;

  private ensureCtx(): WebAudioLikeContext | null {
    if (this.muted) return null;
    const ctx = platformAudio.getContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  public playClick() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(260, ctx.currentTime + 0.045);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.05);
  }

  public playDiceClatter(count = 4) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const bounces = Math.min(8, Math.max(3, count + 2));
    for (let i = 0; i < bounces; i++) {
      const t0 = ctx.currentTime + i * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = 320 + ((i * 137) % 340);
      osc.frequency.setValueAtTime(baseFreq, t0);
      osc.frequency.exponentialRampToValueAtTime(140, t0 + 0.042);
      gain.gain.setValueAtTime(0.08, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.045);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.05);
    }
  }

  public playCritChime() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const notes = [660, 880, 1180];
    notes.forEach((freq, idx) => {
      const t0 = ctx.currentTime + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.06, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.13);
    });
  }

  public playMove() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(310, ctx.currentTime + 0.09);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.11);
  }

  public playShoot(isPlasma = false) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isPlasma ? 'sawtooth' : 'square';
    osc.frequency.setValueAtTime(isPlasma ? 880 : 380, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(65, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.11, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.19);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
  }

  public playSlash() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(110, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.1, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.16);
  }

  public playParry() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1420, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.09, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.13);
  }

  public playStormOrBuff() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(640, ctx.currentTime + 0.22);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  }

  public playExplosion() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(28, ctx.currentTime + 0.32);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.34);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  }

  private playSynthVoice(
    ctx: WebAudioLikeContext,
    opts: {
      type: OscillatorType;
      startTime: number;
      duration: number;
      freqStart: number;
      freqEnd: number;
      gainPeak: number;
      slideMode?: 'exp' | 'linear';
      filterFreq?: number;
    }
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = opts.type;
    const f0 = Math.max(20, opts.freqStart);
    const f1 = Math.max(20, opts.freqEnd);
    osc.frequency.setValueAtTime(f0, opts.startTime);
    if (opts.slideMode === 'linear') {
      osc.frequency.linearRampToValueAtTime(f1, opts.startTime + opts.duration);
    } else {
      osc.frequency.exponentialRampToValueAtTime(f1, opts.startTime + opts.duration);
    }

    gain.gain.setValueAtTime(Math.max(0.002, opts.gainPeak), opts.startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, opts.startTime + opts.duration);

    if (opts.filterFreq && typeof ctx.createBiquadFilter === 'function') {
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(opts.filterFreq, opts.startTime);
      filter.Q.setValueAtTime(2.4, opts.startTime);
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(ctx.destination);
    osc.start(opts.startTime);
    osc.stop(opts.startTime + opts.duration + 0.01);
  }

  public playCosmeticAccent(
    preset: CosmeticAudioPreset,
    kind: CosmeticAudioKind = 'hit'
  ): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (preset === 'plasma') {
      if (kind === 'roll') {
        this.playSynthVoice(ctx, {
          type: 'sawtooth',
          startTime: now,
          duration: 0.075,
          freqStart: 960,
          freqEnd: 1680,
          gainPeak: 0.055,
        });
        this.playSynthVoice(ctx, {
          type: 'sine',
          startTime: now + 0.045,
          duration: 0.06,
          freqStart: 1320,
          freqEnd: 1980,
          gainPeak: 0.045,
        });
      } else if (kind === 'crit') {
        this.playSynthVoice(ctx, {
          type: 'sawtooth',
          startTime: now,
          duration: 0.19,
          freqStart: 1640,
          freqEnd: 220,
          gainPeak: 0.085,
        });
        this.playSynthVoice(ctx, {
          type: 'sine',
          startTime: now + 0.03,
          duration: 0.17,
          freqStart: 2280,
          freqEnd: 640,
          gainPeak: 0.055,
        });
      } else {
        this.playSynthVoice(ctx, {
          type: 'sawtooth',
          startTime: now,
          duration: 0.14,
          freqStart: 1240,
          freqEnd: 180,
          gainPeak: 0.075,
        });
      }
      return;
    }

    if (preset === 'waaagh') {
      if (kind === 'roll') {
        this.playSynthVoice(ctx, {
          type: 'square',
          startTime: now,
          duration: 0.08,
          freqStart: 190,
          freqEnd: 82,
          gainPeak: 0.075,
        });
        this.playSynthVoice(ctx, {
          type: 'square',
          startTime: now + 0.055,
          duration: 0.07,
          freqStart: 250,
          freqEnd: 95,
          gainPeak: 0.065,
        });
      } else if (kind === 'crit') {
        this.playSynthVoice(ctx, {
          type: 'sawtooth',
          startTime: now,
          duration: 0.22,
          freqStart: 175,
          freqEnd: 36,
          gainPeak: 0.105,
        });
        this.playSynthVoice(ctx, {
          type: 'square',
          startTime: now + 0.04,
          duration: 0.16,
          freqStart: 310,
          freqEnd: 68,
          gainPeak: 0.075,
        });
      } else {
        this.playSynthVoice(ctx, {
          type: 'sawtooth',
          startTime: now,
          duration: 0.16,
          freqStart: 155,
          freqEnd: 42,
          gainPeak: 0.09,
        });
      }
      return;
    }

    if (preset === 'imperial') {
      if (kind === 'roll') {
        [880, 1174.66].forEach((freq, idx) => {
          this.playSynthVoice(ctx, {
            type: 'triangle',
            startTime: now + idx * 0.045,
            duration: 0.09,
            freqStart: freq,
            freqEnd: freq * 1.02,
            gainPeak: 0.06,
            slideMode: 'linear',
          });
        });
      } else if (kind === 'crit') {
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
          this.playSynthVoice(ctx, {
            type: 'triangle',
            startTime: now + idx * 0.032,
            duration: 0.18,
            freqStart: freq,
            freqEnd: freq * 0.99,
            gainPeak: 0.065,
            slideMode: 'linear',
          });
        });
      } else {
        this.playSynthVoice(ctx, {
          type: 'square',
          startTime: now,
          duration: 0.11,
          freqStart: 740,
          freqEnd: 240,
          gainPeak: 0.065,
        });
        this.playSynthVoice(ctx, {
          type: 'sine',
          startTime: now + 0.02,
          duration: 0.13,
          freqStart: 1110,
          freqEnd: 880,
          gainPeak: 0.05,
        });
      }
      return;
    }

    if (preset === 'soulfire') {
      if (kind === 'roll') {
        this.playSynthVoice(ctx, {
          type: 'sine',
          startTime: now,
          duration: 0.11,
          freqStart: 587,
          freqEnd: 440,
          gainPeak: 0.055,
          filterFreq: 720,
        });
        this.playSynthVoice(ctx, {
          type: 'sine',
          startTime: now + 0.035,
          duration: 0.11,
          freqStart: 596,
          freqEnd: 448,
          gainPeak: 0.045,
          filterFreq: 760,
        });
      } else if (kind === 'crit') {
        this.playSynthVoice(ctx, {
          type: 'triangle',
          startTime: now,
          duration: 0.14,
          freqStart: 440,
          freqEnd: 880,
          gainPeak: 0.07,
          slideMode: 'linear',
          filterFreq: 980,
        });
        this.playSynthVoice(ctx, {
          type: 'sine',
          startTime: now + 0.08,
          duration: 0.2,
          freqStart: 888,
          freqEnd: 330,
          gainPeak: 0.065,
          filterFreq: 680,
        });
      } else {
        this.playSynthVoice(ctx, {
          type: 'triangle',
          startTime: now,
          duration: 0.17,
          freqStart: 520,
          freqEnd: 170,
          gainPeak: 0.07,
          filterFreq: 640,
        });
      }
      return;
    }

    // 'standard' tactical fallback
    if (kind === 'roll') {
      this.playSynthVoice(ctx, {
        type: 'triangle',
        startTime: now,
        duration: 0.055,
        freqStart: 480,
        freqEnd: 220,
        gainPeak: 0.06,
      });
    } else if (kind === 'crit') {
      this.playCritChime();
    } else {
      this.playSynthVoice(ctx, {
        type: 'square',
        startTime: now,
        duration: 0.09,
        freqStart: 420,
        freqEnd: 140,
        gainPeak: 0.065,
      });
    }
  }
}

export const sfx = new PixelSoundEngine();
