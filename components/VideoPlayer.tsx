"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type ExportState = "idle" | "recording" | "error";
type FitMode = "contain" | "cover" | "fill";
type AudioGraph = {
  context: AudioContext;
  low: BiquadFilterNode;
  high: BiquadFilterNode;
  gain: GainNode;
  exportDestination: MediaStreamAudioDestinationNode;
};

const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function videoFilter(
  brightness: number,
  contrast: number,
  saturation: number,
  warmth: number,
) {
  return `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%) sepia(${warmth}%)`;
}

export default function VideoPlayer() {
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const objectUrlRef = useRef<string | null>(null);
  const exportUrlRef = useRef<string | null>(null);
  const animationRef = useRef<number | null>(null);
  const audioGraphRef = useRef<AudioGraph | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");
  const [exportUrl, setExportUrl] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [fitMode, setFitMode] = useState<FitMode>("contain");
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(110);
  const [saturation, setSaturation] = useState(110);
  const [warmth, setWarmth] = useState(0);
  const [bass, setBass] = useState(0);
  const [treble, setTreble] = useState(0);
  const [outputHeight, setOutputHeight] = useState("source");
  const [exportState, setExportState] = useState<ExportState>("idle");
  const [exportProgress, setExportProgress] = useState(0);
  const [notice, setNotice] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [videoSize, setVideoSize] = useState({ width: 0, height: 0 });

  const ensureAudioGraph = useCallback(() => {
    const video = videoRef.current;
    if (!video) return null;
    if (audioGraphRef.current) return audioGraphRef.current;

    try {
      const context = new AudioContext();
      const source = context.createMediaElementSource(video);
      const low = context.createBiquadFilter();
      low.type = "lowshelf";
      low.frequency.value = 180;
      low.gain.value = bass;
      const high = context.createBiquadFilter();
      high.type = "highshelf";
      high.frequency.value = 3200;
      high.gain.value = treble;
      const gain = context.createGain();
      gain.gain.value = muted ? 0 : volume;
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 18;
      compressor.ratio.value = 3;
      const exportDestination = context.createMediaStreamDestination();

      source.connect(low);
      low.connect(high);
      high.connect(compressor);
      compressor.connect(gain);
      gain.connect(context.destination);
      gain.connect(exportDestination);

      video.volume = 1;
      video.muted = false;
      audioGraphRef.current = { context, low, high, gain, exportDestination };
      return audioGraphRef.current;
    } catch {
      video.volume = volume;
      video.muted = muted;
      setNotice("Audio tuning is unavailable in this browser; standard video playback is still available.");
      return null;
    }
  }, [bass, muted, treble, volume]);

  const setVideoFile = useCallback((nextFile: File | undefined) => {
    if (!nextFile) return;
    if (!nextFile.type.startsWith("video/")) {
      setNotice("Choose a video file to start playback.");
      return;
    }

    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
    const url = URL.createObjectURL(nextFile);
    objectUrlRef.current = url;
    exportUrlRef.current = null;
    setFile(nextFile);
    setSourceUrl(url);
    setExportUrl("");
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setVideoSize({ width: 0, height: 0 });
    setNotice("");
  }, []);

  useEffect(
    () => () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
      void audioGraphRef.current?.context.close();
    },
    [],
  );

  const togglePlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      const audioGraph = ensureAudioGraph();
      if (audioGraph) void audioGraph.context.resume();
      void video.play();
    } else {
      video.pause();
    }
  }, [ensureAudioGraph]);

  const seek = useCallback((value: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(value)) return;
    video.currentTime = value;
    setCurrentTime(value);
  }, []);

  const changeVolume = (value: number) => {
    const nextVolume = Math.max(0, Math.min(1, value));
    setVolume(nextVolume);
    setMuted(nextVolume === 0);
    if (audioGraphRef.current) audioGraphRef.current.gain.gain.value = nextVolume;
    else if (videoRef.current) {
      videoRef.current.volume = nextVolume;
      videoRef.current.muted = nextVolume === 0;
    }
  };

  const toggleFullscreen = () => {
    const stage = videoRef.current?.parentElement;
    if (!stage) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stage.requestFullscreen();
  };

  const resetAdjustments = () => {
    setBrightness(100);
    setContrast(110);
    setSaturation(110);
    setWarmth(0);
    setBass(0);
    setTreble(0);
    if (audioGraphRef.current) {
      audioGraphRef.current.low.gain.value = 0;
      audioGraphRef.current.high.gain.value = 0;
    }
  };

  const exportEnhancedVideo = async () => {
    const video = videoRef.current;
    if (!video || !file || exportState === "recording") return;
    if (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream) {
      setExportState("error");
      setNotice("This browser does not support local video export. Try a current desktop browser.");
      return;
    }
    if (!video.videoWidth || !video.videoHeight || !video.duration) {
      setExportState("error");
      setNotice("Wait for the video to finish loading before exporting.");
      return;
    }

    const capture = video as HTMLVideoElement & {
      captureStream?: () => MediaStream;
      mozCaptureStream?: () => MediaStream;
    };
    const captureVideo = capture.captureStream ?? capture.mozCaptureStream;
    if (!captureVideo) {
      setExportState("error");
      setNotice("This browser cannot capture the video's audio for export.");
      return;
    }

    const canvas = document.createElement("canvas");
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    const requestedHeight = outputHeight === "source" ? sourceHeight : Number(outputHeight);
    const scale = Math.min(1, requestedHeight / sourceHeight);
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      setExportState("error");
      setNotice("Could not initialize the browser's video export canvas.");
      return;
    }

    const canvasStream = canvas.captureStream(30);
    let sourceStream: MediaStream;
    try {
      sourceStream = captureVideo.call(video);
    } catch {
      setExportState("error");
      setNotice("The browser could not capture this video's audio for export.");
      return;
    }
    const audioGraph = ensureAudioGraph();
    if (!audioGraph) {
      sourceStream.getTracks().forEach((track) => track.stop());
      canvasStream.getTracks().forEach((track) => track.stop());
      setExportState("error");
      setNotice("Audio processing could not be initialized for export.");
      return;
    }
    for (const track of audioGraph.exportDestination.stream.getAudioTracks()) canvasStream.addTrack(track);
    if (!canvasStream.getVideoTracks().length) {
      setExportState("error");
      setNotice("The browser could not prepare a video stream for export.");
      return;
    }

    const mimeType = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
      .find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(canvasStream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: outputHeight === "source" ? 6_000_000 : 3_500_000,
    });
    const chunks: BlobPart[] = [];
    const originalTime = video.currentTime;
    const wasPlaying = !video.paused;
    let stopped = false;
    const drawFrame = () => {
      if (stopped) return;
      context.filter = videoFilter(brightness, contrast, saturation, warmth);
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      animationRef.current = requestAnimationFrame(drawFrame);
    };

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = () => {
      stopped = true;
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
      sourceStream.getTracks().forEach((track) => track.stop());
      canvasStream.getTracks().forEach((track) => track.stop());
      setExportState("error");
      setNotice("Export stopped because the browser reported a recording error.");
    };
    recorder.onstop = () => {
      stopped = true;
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
      sourceStream.getTracks().forEach((track) => track.stop());
      canvasStream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
      if (blob.size === 0) {
        setExportState("error");
        setNotice("The browser did not produce an export. Try playing the video in a current desktop browser.");
      } else {
        if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
        const url = URL.createObjectURL(blob);
        exportUrlRef.current = url;
        setExportUrl(url);
        setExportState("idle");
        setNotice(`Enhanced copy ready · ${formatSize(blob.size)} · WebM`);
      }
      video.currentTime = originalTime;
      if (wasPlaying) void video.play();
    };

    setExportUrl("");
    setExportProgress(0);
    setExportState("recording");
    setNotice("Export runs in real time. Keep this tab open until recording finishes.");
    const updateProgress = () => {
      if (video.duration > 0) {
        setExportProgress(Math.min(100, Math.round((video.currentTime / video.duration) * 100)));
      }
    };
    video.addEventListener("timeupdate", updateProgress);
    const cleanProgress = () => video.removeEventListener("timeupdate", updateProgress);
    recorder.addEventListener("stop", cleanProgress, { once: true });

    try {
      video.pause();
      video.currentTime = 0;
      await audioGraph.context.resume();
      await new Promise<void>((resolve) => {
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) resolve();
        else video.addEventListener("seeked", () => resolve(), { once: true });
      });
      drawFrame();
      recorder.start(1000);
      video.addEventListener("ended", () => {
        if (recorder.state === "recording") recorder.stop();
      }, { once: true });
      await video.play();
    } catch {
      if (recorder.state === "recording") recorder.stop();
      else {
        sourceStream.getTracks().forEach((track) => track.stop());
        canvasStream.getTracks().forEach((track) => track.stop());
        setExportState("error");
        setNotice("Playback could not start for export. Press play once and try again.");
      }
    }
  };

  const activeFilter = videoFilter(brightness, contrast, saturation, warmth);
  const hasVideo = Boolean(file);

  return (
    <main className="studio">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Frameforge home">
          <span className="brand-mark"><span /></span>
          <span>FRAMEFORGE</span>
          <span className="brand-divider" />
          <span className="brand-subtitle">VIDEO STUDIO</span>
        </a>
        <div className="topbar-right">
          <span className="local-badge"><span /> LOCAL &amp; PRIVATE</span>
          <a className="orb-link" href="/orb">ULTRON ORB <span aria-hidden="true">↗</span></a>
        </div>
      </header>

      <section className="workspace">
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">YOUR PERSONAL PLAYBACK SUITE</p>
            <h1>Make every frame <span>feel better.</span></h1>
            <p className="heading-copy">A private video studio with the controls you need. Your files never leave this device.</p>
          </div>
          {hasVideo && <span className="session-state"><i /> SESSION READY</span>}
        </div>

        <div className="studio-grid">
          <section className="player-column" aria-label="Video player">
            <div
              className={`video-stage fit-${fitMode}${isDragging ? " is-dragging" : ""}${hasVideo ? " has-video" : ""}`}
              onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setIsDragging(false);
                setVideoFile(event.dataTransfer.files[0]);
              }}
            >
              {hasVideo ? (
                <>
                  <video
                    ref={videoRef}
                    src={sourceUrl}
                    className="video-frame"
                    style={{ filter: activeFilter }}
                    playsInline
                    onClick={togglePlayback}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
                    onLoadedMetadata={(event) => {
                      setDuration(event.currentTarget.duration);
                      setVideoSize({
                        width: event.currentTarget.videoWidth,
                        height: event.currentTarget.videoHeight,
                      });
                      if (!audioGraphRef.current) {
                        event.currentTarget.volume = volume;
                        event.currentTarget.muted = muted;
                      }
                    }}
                    onError={() => setNotice("This video format could not be played by your browser. Try MP4 (H.264).")}
                  />
                  {!isPlaying && <button className="big-play" type="button" onClick={togglePlayback} aria-label="Play video"><span /></button>}
                  <span className="stage-tag">LIVE PREVIEW</span>
                  {videoSize.width > 0 && <span className="resolution-tag">{videoSize.width} × {videoSize.height}</span>}
                </>
              ) : (
                <button className="empty-player" type="button" onClick={() => inputRef.current?.click()}>
                  <span className="upload-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7 9m5-5 5 5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></svg></span>
                  <strong>Drop a video to begin</strong>
                  <span>or <u>browse files</u> on your device</span>
                  <small>MP4 · MOV · WEBM · MKV · and more</small>
                </button>
              )}
              {isDragging && <div className="drop-overlay">DROP VIDEO TO OPEN</div>}
            </div>

            <div className="transport">
              <div className="timeline-row">
                <span className="timecode">{formatTime(currentTime)}</span>
                <input
                  aria-label="Seek video"
                  className="range timeline"
                  type="range"
                  min="0"
                  max={duration || 0}
                  step="0.1"
                  value={Math.min(currentTime, duration || 0)}
                  disabled={!hasVideo || !duration}
                  style={{ "--range-progress": `${duration ? (currentTime / duration) * 100 : 0}%` } as React.CSSProperties}
                  onChange={(event) => seek(Number(event.target.value))}
                />
                <span className="timecode">{formatTime(duration)}</span>
              </div>
              <div className="control-row">
                <div className="control-group">
                  <button className="icon-btn play-control" type="button" onClick={togglePlayback} disabled={!hasVideo} aria-label={isPlaying ? "Pause" : "Play"}>
                    {isPlaying ? <span className="pause-icon" /> : <span className="play-icon" />}
                  </button>
                  <button className="icon-btn" type="button" onClick={() => seek(Math.max(0, currentTime - 10))} disabled={!hasVideo} aria-label="Back 10 seconds"><span className="skip-icon">10</span></button>
                  <button className="icon-btn" type="button" onClick={() => seek(Math.min(duration, currentTime + 10))} disabled={!hasVideo} aria-label="Forward 10 seconds"><span className="skip-icon forward">10</span></button>
                  <span className="control-separator" />
                  <button className="icon-btn volume-icon" type="button" onClick={() => {
                    const nextMuted = !muted;
                    setMuted(nextMuted);
                                  if (audioGraphRef.current) audioGraphRef.current.gain.gain.value = nextMuted ? 0 : volume;
                                  else if (videoRef.current) videoRef.current.muted = nextMuted;
                  }} disabled={!hasVideo} aria-label={muted ? "Unmute" : "Mute"}>{muted ? "×" : "♪"}</button>
                  <input aria-label="Volume" className="range volume-range" type="range" min="0" max="1" step="0.01" value={muted ? 0 : volume} onChange={(event) => changeVolume(Number(event.target.value))} disabled={!hasVideo} style={{ "--range-progress": `${(muted ? 0 : volume) * 100}%` } as React.CSSProperties} />
                </div>
                <div className="control-group">
                  <label className="compact-select-label"><span>SPEED</span>
                    <select aria-label="Playback speed" value={playbackRate} disabled={!hasVideo} onChange={(event) => {
                      const rate = Number(event.target.value);
                      setPlaybackRate(rate);
                      if (videoRef.current) videoRef.current.playbackRate = rate;
                    }}>
                      {PLAYBACK_RATES.map((rate) => <option value={rate} key={rate}>{rate}×</option>)}
                    </select>
                  </label>
                  <button className="icon-btn fullscreen-button" type="button" onClick={toggleFullscreen} disabled={!hasVideo} aria-label="Toggle fullscreen">⛶</button>
                </div>
              </div>
            </div>

            {hasVideo ? (
              <div className="file-strip">
                <div className="file-meta">
                  <span className="file-type">{file?.name.split(".").pop()?.slice(0, 4).toUpperCase() ?? "VIDEO"}</span>
                  <div><strong title={file?.name}>{file?.name}</strong><span>{formatSize(file?.size ?? 0)} <i /> {videoSize.width} × {videoSize.height}</span></div>
                </div>
                <div className="file-actions">
                  <a className="text-action" href={sourceUrl} download={file?.name} title="Download the original video">↓ <span>Original</span></a>
                  <button className="text-action change-file" type="button" onClick={() => inputRef.current?.click()}>＋ <span>Change</span></button>
                </div>
              </div>
            ) : (
              <p className="privacy-note"><span>◈</span> Files stay in your browser. Nothing is uploaded.</p>
            )}
          </section>

          <aside className="adjustments-panel">
            <div className="panel-title-row"><div><p className="eyebrow">TUNE YOUR VIEW</p><h2>Picture &amp; sound</h2></div><span className="sliders-glyph">☷</span></div>
            <div className="panel-section">
              <div className="section-label"><span>DISPLAY FIT</span><span className="section-hint">PREVIEW</span></div>
              <div className="segmented-control">
                {(["contain", "cover", "fill"] as FitMode[]).map((fit) => <button key={fit} type="button" className={fitMode === fit ? "active" : ""} onClick={() => setFitMode(fit)}>{fit === "contain" ? "Fit" : fit === "cover" ? "Fill" : "Stretch"}</button>)}
              </div>
              <p className="helper-text">Changes only how the video is displayed.</p>
            </div>
            <div className="panel-section adjustment-section">
              <div className="section-label"><span>IMAGE ADJUSTMENTS</span><button type="button" className="reset-link" onClick={resetAdjustments}>RESET</button></div>
              <SliderControl label="Brightness" value={brightness} min={50} max={150} suffix="%" disabled={!hasVideo} onChange={setBrightness} />
              <SliderControl label="Contrast" value={contrast} min={50} max={160} suffix="%" disabled={!hasVideo} onChange={setContrast} />
              <SliderControl label="Color" value={saturation} min={0} max={180} suffix="%" disabled={!hasVideo} onChange={setSaturation} />
              <SliderControl label="Warmth" value={warmth} min={0} max={100} suffix="%" disabled={!hasVideo} onChange={setWarmth} />
              <p className="helper-text">Real-time browser filters; they do not restore lost detail or upscale pixels.</p>
            </div>
            <div className="panel-section sound-section">
              <div className="section-label"><span>SOUND TUNING</span><span className="section-hint">BROWSER EQ</span></div>
              <SliderControl label="Bass" value={bass} min={-12} max={12} suffix=" dB" disabled={!hasVideo} onChange={(value) => {
                setBass(value);
                if (audioGraphRef.current) audioGraphRef.current.low.gain.value = value;
              }} />
              <SliderControl label="Treble" value={treble} min={-12} max={12} suffix=" dB" disabled={!hasVideo} onChange={(value) => {
                setTreble(value);
                if (audioGraphRef.current) audioGraphRef.current.high.gain.value = value;
              }} />
              <p className="helper-text">Simple bass/treble EQ and gentle peak compression. Results depend on your speakers and source.</p>
            </div>
            <div className="panel-section export-section">
              <div className="section-label"><span>LOCAL EXPORT</span><span className="export-dot" /></div>
              <label className="select-field"><span>Max output height</span>
                <select value={outputHeight} disabled={!hasVideo || exportState === "recording"} onChange={(event) => setOutputHeight(event.target.value)}>
                  <option value="source">Keep source size</option>
                  <option value="1080">Up to 1080p</option>
                  <option value="720">Up to 720p</option>
                  <option value="480">Up to 480p</option>
                </select>
              </label>
              <button className="export-button" type="button" onClick={() => void exportEnhancedVideo()} disabled={!hasVideo || exportState === "recording"}>
                {exportState === "recording" ? <><span className="spinner" /> EXPORTING {exportProgress}%</> : <><span>✦</span> Export adjusted video</>}
              </button>
              {exportUrl && <a className="download-export" href={exportUrl} download={`${file?.name.replace(/\.[^.]+$/, "") ?? "video"}-adjusted.webm`}>↓ Download enhanced copy</a>}
              {notice && <p className={`export-notice${exportState === "error" ? " error" : ""}`} role="status">{notice}</p>}
              <p className="export-disclaimer">Exports are recorded in real time as WebM. Output cannot exceed the source resolution; re-encoding may make the file larger. No AI upscaling or motion enhancement.</p>
            </div>
          </aside>
        </div>
        <footer className="studio-footer"><span>FRAMEFORGE <i>·</i> BROWSER VIDEO PLAYER</span><span>BUILT FOR YOUR DEVICE <i>·</i> NO UPLOADS</span></footer>
      </section>
      <input ref={inputRef} className="visually-hidden" type="file" accept="video/*" onChange={(event) => {
        setVideoFile(event.target.files?.[0]);
        event.currentTarget.value = "";
      }} />
    </main>
  );
}

function SliderControl({
  label,
  value,
  min,
  max,
  suffix,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix: string;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className="slider-control">
      <span className="slider-label">{label}<output>{value}{suffix}</output></span>
      <input className="range" type="range" min={min} max={max} value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))} style={{ "--range-progress": `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} />
    </label>
  );
}
