const END_SLACK_MS = 1_500;
// Speech rarely has a mean level above a quarter of the largest possible one.
const LEVEL_GAIN = 4;

/** Plays one clip at a time. */
export class ClipPlayer {
  private readonly meter: AnalyserNode;
  private readonly samples: Uint8Array<ArrayBuffer>;
  private end: (() => void) | null = null;

  constructor(private readonly context: AudioContext) {
    this.meter = context.createAnalyser();
    this.meter.fftSize = 512;
    this.samples = new Uint8Array(this.meter.fftSize);
    this.meter.connect(context.destination);
  }

  /** Resolves when the clip ends or is stopped. Rejects when no sound can be played now. */
  async play(buffer: AudioBuffer): Promise<void> {
    this.stop();
    if (this.context.state !== "running") throw new Error("Sound is not running");
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.meter);
    await new Promise<void>((resolve) => {
      // A phone call or a locked screen can stop the sound clock, and then `ended` never comes.
      const timer = setTimeout(() => finish(), buffer.duration * 1000 + END_SLACK_MS);
      const finish = () => {
        clearTimeout(timer);
        source.onended = null;
        source.stop();
        source.disconnect();
        if (this.end === finish) this.end = null;
        resolve();
      };
      this.end = finish;
      source.onended = finish;
      source.start();
    });
  }

  stop(): void {
    this.end?.();
  }

  /** How loud it is now, from 0 to 1. */
  level(): number {
    if (!this.end) return 0;
    this.meter.getByteTimeDomainData(this.samples);
    const power = this.samples.reduce((sum, sample) => sum + ((sample - 128) / 128) ** 2, 0) / this.samples.length;
    return Math.min(1, Math.sqrt(power) * LEVEL_GAIN);
  }
}
