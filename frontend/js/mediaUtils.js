/**
 * Captures microphone at 16kHz and streams raw PCM16 base64 to Gemini
 */
class AudioStreamer {
  constructor(client) {
    this.client = client;
    this.audioContext = null;
    this.audioWorklet = null;
    this.mediaStream = null;
    this.isStreaming = false;
    this.sampleRate = 16000;
  }

  async start(deviceId = null) {
    try {
      const constraints = {
        sampleRate: this.sampleRate,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };
      if (deviceId) constraints.deviceId = { exact: deviceId };

      this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: this.sampleRate });

      // Load captured AudioWorklet
      await this.audioContext.audioWorklet.addModule("audio-processors/capture.worklet.js");
      this.audioWorklet = new AudioWorkletNode(this.audioContext, "audio-capture-processor");

      this.audioWorklet.port.onmessage = (e) => {
        if (!this.isStreaming) return;
        if (e.data.type === "audio") {
          const pcmBuffer = this.convertToPCM16(e.data.data);
          const base64 = this.arrayBufferToBase64(pcmBuffer);
          this.client.sendRealtimeMedia(base64, "audio/pcm");
        }
      };

      const source = this.audioContext.createMediaStreamSource(this.mediaStream);
      source.connect(this.audioWorklet);
      this.isStreaming = true;
    } catch (err) {
      console.error("AudioStreamer Start Failed:", err);
      throw err;
    }
  }

  stop() {
    this.isStreaming = false;
    if (this.audioWorklet) {
      this.audioWorklet.disconnect();
      this.audioWorklet.port.close();
      this.audioWorklet = null;
    }
    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(t => t.stop());
      this.mediaStream = null;
    }
  }

  convertToPCM16(float32Array) {
    const int16Array = new Int16Array(float32Array.length);
    for (let i = 0; i < float32Array.length; i++) {
      const sample = Math.max(-1, Math.min(1, float32Array[i]));
      int16Array[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    }
    return int16Array.buffer;
  }

  arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
  }
}

/**
 * Captures camera video and dispatches JPEG frame blobs to Gemini (1-2 FPS)
 */
class VideoStreamer {
  constructor(client) {
    this.client = client;
    this.video = null;
    this.canvas = null;
    this.ctx = null;
    this.mediaStream = null;
    this.isStreaming = false;
    this.intervalId = null;
    this.fps = 1;
  }

  async start(deviceId = null, videoElement) {
    try {
      const constraints = {
        width: { ideal: 640 },
        height: { ideal: 480 },
      };
      if (deviceId) constraints.deviceId = { exact: deviceId };

      this.mediaStream = await navigator.mediaDevices.getUserMedia({ video: constraints });
      
      this.video = videoElement;
      this.video.srcObject = this.mediaStream;
      this.video.autoplay = true;
      this.video.playsInline = true;
      this.video.muted = true;
      this.video.hidden = false;

      await new Promise((resolve) => {
        this.video.onloadedmetadata = resolve;
      });
      this.video.play();

      // Set up off-screen canvas
      this.canvas = document.createElement("canvas");
      this.canvas.width = 640;
      this.canvas.height = 480;
      this.ctx = this.canvas.getContext("2d");

      this.isStreaming = true;
      this.intervalId = setInterval(() => this.captureFrame(), 1000 / this.fps);
    } catch (err) {
      console.error("VideoStreamer Start Failed:", err);
      throw err;
    }
  }

  captureFrame() {
    if (!this.isStreaming || !this.video) return;
    
    this.ctx.drawImage(this.video, 0, 0, this.canvas.width, this.canvas.height);
    this.canvas.toBlob((blob) => {
      if (!blob) return;
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = reader.result.split(",")[1];
        this.client.sendRealtimeMedia(base64, "image/jpeg");
      };
      reader.readAsDataURL(blob);
    }, "image/jpeg", 0.75);
  }

  stop() {
    this.isStreaming = false;
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(t => t.stop());
      this.mediaStream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video.hidden = true;
    }
  }
}

/**
 * Plays low-latency PCM24 audio responses from Gemini Live
 */
class AudioPlayer {
  constructor() {
    this.audioContext = null;
    this.workletNode = null;
    this.gainNode = null;
    this.isInitialized = false;
    this.sampleRate = 24000;
  }

  async init() {
    if (this.isInitialized) return;
    try {
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: this.sampleRate });
      await this.audioContext.audioWorklet.addModule("audio-processors/playback.worklet.js");
      
      this.workletNode = new AudioWorkletNode(this.audioContext, "pcm-processor");
      this.gainNode = this.audioContext.createGain();
      
      this.workletNode.connect(this.gainNode);
      this.gainNode.connect(this.audioContext.destination);
      
      this.isInitialized = true;
    } catch (err) {
      console.error("AudioPlayer Init Failed:", err);
    }
  }

  async play(base64PCM) {
    if (!this.isInitialized) await this.init();
    
    if (this.audioContext.state === "suspended") {
      await this.audioContext.resume();
    }

    const binaryString = atob(base64PCM);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    const int16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }

    this.workletNode.port.postMessage(float32);
  }

  interrupt() {
    if (this.workletNode) {
      this.workletNode.port.postMessage("interrupt");
    }
  }

  destroy() {
    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }
    this.isInitialized = false;
  }
}
