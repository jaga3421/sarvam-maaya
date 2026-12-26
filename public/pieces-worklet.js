// Hands the sound of the microphone to the page in blocks of about 20 ms. It keeps and sends nothing itself.
registerProcessor("pieces", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(Math.round(sampleRate / 50));
    this.length = 0;
  }
  process([input]) {
    for (const sample of input?.[0] ?? []) {
      this.block[this.length++] = sample;
      if (this.length < this.block.length) continue;
      this.port.postMessage(this.block);   // makes a copy
      this.length = 0;
    }
    return true;
  }
});
