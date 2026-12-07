import React, { useEffect, useRef, useState } from 'react';
import { formatNexTime } from '../lib/dateFormat';
import {
  X,
  Music,
  Type,
  PenTool,
  Smile,
  Send,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Archive,
  Eye,
  Volume2,
  VolumeX,
  Download,
  Lock,
  Check,
  Image as ImageIcon,
  Video as VideoIcon,
  Camera,
  Crop,
  RotateCw,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Sparkles,
  Search,
  Pause,
  Play,
  Scissors,
  Sliders,
} from 'lucide-react';
import { apiFetch, uploadFileWithProgress } from '../lib/api';
import { nexAudio } from '../lib/audioSynth';
import { Avatar } from './Avatar';
import type { PublicUser, SelfUser, StoryFeed, StoryOverlay, StorySettings, StoryTrack } from '../types';

const BG_STYLES: { id: string; label: string; className: string }[] = [
  { id: 'obsidian-violet', label: 'Obsidian Violet', className: 'bg-gradient-to-br from-[#13161E] via-[#2A1B52] to-[#0B0D12]' },
  { id: 'cyan-midnight', label: 'Cyan Midnight', className: 'bg-gradient-to-br from-[#0B192C] via-[#0F3F52] to-[#0B0D12]' },
  { id: 'velvet-plum', label: 'Velvet Plum', className: 'bg-gradient-to-br from-[#2B1228] via-[#4A1942] to-[#13161E]' },
  { id: 'emerald-slate', label: 'Emerald Slate', className: 'bg-gradient-to-br from-[#0F241E] via-[#134237] to-[#0B0D12]' },
  { id: 'solar-amber', label: 'Solar Amber', className: 'bg-gradient-to-br from-[#26180B] via-[#4D2C0C] to-[#0B0D12]' },
];

const TEXT_COLORS = ['#FFFFFF', '#A78BFA', '#22D3EE', '#34D399', '#FBBF24', '#FB7185'];
const FONTS: { id: 'display' | 'sans' | 'mono'; label: string; className: string }[] = [
  { id: 'display', label: 'Outfit', className: 'font-display' },
  { id: 'sans', label: 'Jakarta', className: 'font-sans' },
  { id: 'mono', label: 'Mono', className: 'font-mono-nums' },
];
const TEXT_EFFECTS: { id: NonNullable<StorySettings['textEffect']>; label: string }[] = [
  { id: 'none', label: 'Clean' },
  { id: 'glow', label: 'Glow' },
  { id: 'float', label: 'Float' },
  { id: 'neon', label: 'Neon' },
  { id: 'outline', label: 'Outline' },
];
const STORY_STICKERS = ['🔥', '💜', '⚡', '✨', '🎯', '🚀', '🫶', '🌙', '👑', '💎'];

function getEffectClass(effect?: string): string {
  if (effect === 'glow') return 'story-effect-glow';
  if (effect === 'float') return 'story-effect-float';
  if (effect === 'neon') return 'story-effect-neon';
  if (effect === 'outline') return 'story-effect-outline';
  return '';
}

interface StoryCreatorModalProps {
  currentUser: SelfUser;
  contacts: PublicUser[];
  onClose: () => void;
  onPublished: () => void;
}

export const StoryCreatorModal: React.FC<StoryCreatorModalProps> = ({
  currentUser,
  contacts,
  onClose,
  onPublished,
}) => {
  const [mediaType, setMediaType] = useState<'image' | 'video' | 'text'>('image');
  const [mediaUrl, setMediaUrl] = useState('');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [textContent, setTextContent] = useState('');
  const [caption, setCaption] = useState('');
  const [bgStyle, setBgStyle] = useState('obsidian-violet');
  const [textColor, setTextColor] = useState('#FFFFFF');
  const [fontId, setFontId] = useState<'display' | 'sans' | 'mono'>('display');
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right'>('center');
  const [textEffect, setTextEffect] = useState<'none' | 'glow' | 'float' | 'neon' | 'outline'>('none');

  // Video trim & audio mix settings
  const [videoDuration, setVideoDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [videoVolume, setVideoVolume] = useState(1);
  const [musicVolume, setMusicVolume] = useState(0.65);

  const [durationHours, setDurationHours] = useState(24);
  const [maxDurationAllowed, setMaxDurationAllowed] = useState(currentUser.is_premium ? 72 : 24);
  const [privacy, setPrivacy] = useState<'everyone' | 'contacts' | 'close_friends' | 'selected' | 'except'>('everyone');
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);

  const [overlays, setOverlays] = useState<StoryOverlay[]>([]);
  const [activeTool, setActiveTool] = useState<'none' | 'text' | 'draw' | 'sticker' | 'music' | 'privacy'>('none');
  const [overlayTextInput, setOverlayTextInput] = useState('');

  // Interactive Camera Capture / Recording Modal
  const [cameraMode, setCameraMode] = useState<'none' | 'photo' | 'video'>('none');
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [cameraRecording, setCameraRecording] = useState(false);
  const [cameraSec, setCameraSec] = useState(0);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraRecorderRef = useRef<MediaRecorder | null>(null);
  const cameraChunksRef = useRef<BlobPart[]>([]);
  const cameraTimerRef = useRef<number | null>(null);

  // Canvas Crop & Rotate Tool for Photo
  const [showCropModal, setShowCropModal] = useState(false);
  const [cropRotateDeg, setCropRotateDeg] = useState<0 | 90 | 180 | 270>(0);
  const [cropAspect, setCropAspect] = useState<'9:16' | '1:1' | 'free'>('9:16');
  const [cropBusy, setCropBusy] = useState(false);

  // Music picker
  const [musicQuery, setMusicQuery] = useState('');
  const [tracks, setTracks] = useState<StoryTrack[]>([]);
  const [musicNote, setMusicNote] = useState('');
  const [selectedMusic, setSelectedMusic] = useState<StoryTrack | null>(null);
  const [clipStartSec, setClipStartSec] = useState(0);
  const [previewPlayingId, setPreviewPlayingId] = useState<string | null>(null);

  // Drawing canvas
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawColor, setDrawColor] = useState('#22D3EE');
  const currentStrokeRef = useRef<{ x: number; y: number }[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/api/stories')
      .then((d) => {
        if (d.storySettings?.maxDurationHours) {
          setMaxDurationAllowed(d.storySettings.maxDurationHours);
        }
      })
      .catch(() => {});
    return () => {
      nexAudio.stop();
      stopCameraStream();
    };
  }, []);

  useEffect(() => {
    if (activeTool === 'music') {
      apiFetch(`/api/stories/music/search?q=${encodeURIComponent(musicQuery)}`)
        .then((d) => {
          setTracks(d.tracks || []);
          setMusicNote(d.sourceNote || '');
        })
        .catch(() => {});
    }
  }, [activeTool, musicQuery]);

  // Enforce trim preview & volume mix during video preview
  useEffect(() => {
    const v = previewVideoRef.current;
    if (!v) return;
    v.volume = videoVolume;
  }, [videoVolume, mediaUrl]);

  // Redraw canvas strokes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const ov of overlays) {
      if (ov.kind === 'draw' && ov.points && ov.points.length > 1) {
        ctx.strokeStyle = ov.color || '#22D3EE';
        ctx.lineWidth = ov.strokeWidth || 4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(ov.points[0].x * canvas.width, ov.points[0].y * canvas.height);
        for (let i = 1; i < ov.points.length; i++) {
          ctx.lineTo(ov.points[i].x * canvas.width, ov.points[i].y * canvas.height);
        }
        ctx.stroke();
      }
    }
  }, [overlays]);

  const stopCameraStream = () => {
    if (cameraTimerRef.current) {
      clearInterval(cameraTimerRef.current);
      cameraTimerRef.current = null;
    }
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    setCameraRecording(false);
    setCameraSec(0);
    setCameraMode('none');
  };

  const openCamera = async (mode: 'photo' | 'video') => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: cameraFacing, width: { ideal: 1080 }, height: { ideal: 1920 } },
        audio: mode === 'video',
      });
      cameraStreamRef.current = stream;
      setCameraMode(mode);
      setTimeout(() => {
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
        }
      }, 60);
    } catch {
      setError('Camera permission denied or unavailable on this browser.');
    }
  };

  const switchCamera = async () => {
    const nextFacing = cameraFacing === 'environment' ? 'user' : 'environment';
    try {
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: nextFacing, width: { ideal: 1080 }, height: { ideal: 1920 } }, audio: cameraMode === 'video' });
      cameraStreamRef.current = stream;
      setCameraFacing(nextFacing);
      if (cameraVideoRef.current) cameraVideoRef.current.srcObject = stream;
    } catch { setError('Could not switch camera on this device.'); }
  };

  const captureCameraPhoto = async () => {
    const vid = cameraVideoRef.current;
    if (!vid) return;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth || 720;
    canvas.height = vid.videoHeight || 1280;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    stopCameraStream();

    canvas.toBlob(
      async (blob) => {
        if (!blob) return;
        setUploadPct(0);
        try {
          const res = await uploadFileWithProgress('/api/upload', blob, `story-cam-${Date.now()}.jpg`, (p) => setUploadPct(p));
          setMediaUrl(res.url);
          setMediaType('image');
        } catch (err: any) {
          setError(err.message || 'Upload failed');
        } finally {
          setUploadPct(null);
        }
      },
      'image/jpeg',
      0.92
    );
  };

  const startCameraVideo = () => {
    const stream = cameraStreamRef.current;
    if (!stream) return;
    const mime = MediaRecorder.isTypeSupported('video/webm') ? 'video/webm' : 'video/mp4';
    const mr = new MediaRecorder(stream, { mimeType: mime });
    cameraChunksRef.current = [];
    mr.ondataavailable = (ev) => {
      if (ev.data.size > 0) cameraChunksRef.current.push(ev.data);
    };
    mr.onstop = async () => {
      const blob = new Blob(cameraChunksRef.current, { type: mr.mimeType || 'video/webm' });
      stopCameraStream();
      setUploadPct(0);
      try {
        const res = await uploadFileWithProgress('/api/upload', blob, `story-vid-${Date.now()}.webm`, (p) => setUploadPct(p));
        setMediaUrl(res.url);
        setMediaType('video');
      } catch (err: any) {
        setError(err.message || 'Video upload failed');
      } finally {
        setUploadPct(null);
      }
    };
    mr.start(250);
    cameraRecorderRef.current = mr;
    setCameraRecording(true);
    setCameraSec(0);
    cameraTimerRef.current = window.setInterval(() => setCameraSec((s) => s + 1), 1000);
  };

  const stopCameraVideo = () => {
    if (cameraRecorderRef.current && cameraRecorderRef.current.state !== 'inactive') {
      cameraRecorderRef.current.stop();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, expectedType?: 'image' | 'video') => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploadPct(0);
    try {
      const res = await uploadFileWithProgress('/api/upload', file, file.name, (p) => setUploadPct(p));
      setMediaUrl(res.url);
      setMediaType(expectedType || (file.type.startsWith('video/') ? 'video' : 'image'));
      setTrimStart(0);
      setTrimEnd(0);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setUploadPct(null);
      e.target.value = '';
    }
  };

  const applyCropAndRotate = async () => {
    if (!mediaUrl) return;
    setCropBusy(true);
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not load image for cropping'));
        img.src = mediaUrl;
      });

      const rotRad = (cropRotateDeg * Math.PI) / 180;
      const rotW = cropRotateDeg === 90 || cropRotateDeg === 270 ? img.height : img.width;
      const rotH = cropRotateDeg === 90 || cropRotateDeg === 270 ? img.width : img.height;

      const rotCanvas = document.createElement('canvas');
      rotCanvas.width = rotW;
      rotCanvas.height = rotH;
      const rCtx = rotCanvas.getContext('2d')!;
      rCtx.translate(rotW / 2, rotH / 2);
      rCtx.rotate(rotRad);
      rCtx.drawImage(img, -img.width / 2, -img.height / 2);

      let outW = rotW;
      let outH = rotH;
      let sx = 0;
      let sy = 0;
      if (cropAspect === '9:16') {
        const targetRatio = 9 / 16;
        if (rotW / rotH > targetRatio) {
          outW = Math.round(rotH * targetRatio);
          sx = Math.round((rotW - outW) / 2);
        } else {
          outH = Math.round(rotW / targetRatio);
          sy = Math.round((rotH - outH) / 2);
        }
      } else if (cropAspect === '1:1') {
        const side = Math.min(rotW, rotH);
        outW = side;
        outH = side;
        sx = Math.round((rotW - side) / 2);
        sy = Math.round((rotH - side) / 2);
      }

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      outCanvas.getContext('2d')!.drawImage(rotCanvas, sx, sy, outW, outH, 0, 0, outW, outH);

      const blob = await new Promise<Blob | null>((resolve) => outCanvas.toBlob(resolve, 'image/jpeg', 0.92));
      if (blob) {
        const res = await uploadFileWithProgress('/api/upload', blob, `story-crop-${Date.now()}.jpg`);
        setMediaUrl(res.url);
      }
      setShowCropModal(false);
      setCropRotateDeg(0);
    } catch (err: any) {
      setError(err.message || 'Crop failed');
    } finally {
      setCropBusy(false);
    }
  };

  const getRelPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTool !== 'draw') return;
    setIsDrawing(true);
    currentStrokeRef.current = [getRelPoint(e)];
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing || activeTool !== 'draw') return;
    const pt = getRelPoint(e);
    currentStrokeRef.current.push(pt);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pts = currentStrokeRef.current;
    if (pts.length >= 2) {
      ctx.strokeStyle = drawColor;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[pts.length - 2].x * canvas.width, pts[pts.length - 2].y * canvas.height);
      ctx.lineTo(pt.x * canvas.width, pt.y * canvas.height);
      ctx.stroke();
    }
  };

  const onPointerUp = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    if (currentStrokeRef.current.length > 1) {
      setOverlays((prev) => [
        ...prev,
        {
          id: `draw-${Date.now()}`,
          kind: 'draw',
          color: drawColor,
          strokeWidth: 4,
          points: [...currentStrokeRef.current],
        },
      ]);
    }
    currentStrokeRef.current = [];
  };

  const addTextOverlay = () => {
    if (!overlayTextInput.trim()) return;
    setOverlays((prev) => [
      ...prev,
      {
        id: `txt-${Date.now()}`,
        kind: 'text',
        text: overlayTextInput.trim(),
        color: textColor,
        font: fontId,
        effect: textEffect,
        x: 50,
        y: 28 + (prev.length % 4) * 14,
      },
    ]);
    setOverlayTextInput('');
    setActiveTool('none');
  };

  const addStickerOverlay = (emoji: string) => {
    setOverlays((prev) => [
      ...prev,
      {
        id: `stk-${Date.now()}`,
        kind: 'sticker',
        text: emoji,
        x: 25 + ((prev.length * 17) % 55),
        y: 25 + ((prev.length * 19) % 50),
      },
    ]);
    setActiveTool('none');
  };

  const handlePublish = async () => {
    setError('');
    if (mediaType === 'text' && !textContent.trim()) {
      setError('Enter text for your Text Story.');
      return;
    }
    if ((mediaType === 'image' || mediaType === 'video') && !mediaUrl) {
      setError(`Upload or capture a ${mediaType === 'image' ? 'photo' : 'video'} first, or switch to Text mode.`);
      return;
    }
    setSubmitting(true);
    try {
      const musicPayload = selectedMusic
        ? { ...selectedMusic, clipStartSec }
        : null;
      const settingsPayload: StorySettings = {
        textAlign,
        textEffect,
        fontId,
        textColor,
        trimStart: mediaType === 'video' ? trimStart : 0,
        trimEnd: mediaType === 'video' ? trimEnd : 0,
        videoVolume: mediaType === 'video' ? videoVolume : 1,
        musicVolume,
      };
      await apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          media_type: mediaType,
          media_url: mediaType === 'text' ? '' : mediaUrl,
          text_content: textContent,
          caption,
          overlays,
          settings: settingsPayload,
          bg_style: bgStyle,
          music: musicPayload,
          privacy,
          privacy_user_ids: selectedUserIds,
          duration_hours: durationHours,
        }),
      });
      nexAudio.stop();
      onPublished();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const activeBg = BG_STYLES.find((b) => b.id === bgStyle)?.className || BG_STYLES[0].className;
  const activeFont = FONTS.find((f) => f.id === fontId)?.className || 'font-display';

  return (
    <div className="nex-story-creator nex-claude-story-creator fixed inset-0 z-50 bg-black flex items-center justify-center p-0 sm:p-4">
      <div className="nex-story-creator-panel w-full max-w-5xl h-[100dvh] sm:h-[92vh] sm:rounded-3xl nex-glass-floating text-white overflow-hidden flex flex-col md:flex-row">
        {/* Left: Live Story Preview Canvas */}
        <div
          className={`nex-story-preview relative flex-1 min-h-0 flex items-center justify-center overflow-hidden ${
            mediaType === 'text' ? activeBg : 'bg-[#07090D]'
          }`}
        >
          {/* Mode Empty State for Photo / Video */}
          {mediaType === 'image' && !mediaUrl && (
            <div className="text-center p-6 space-y-4 max-w-xs z-10">
              <div className="w-16 h-16 rounded-3xl bg-violet-500/15 border border-violet-500/30 text-violet-300 flex items-center justify-center mx-auto">
                <ImageIcon className="w-8 h-8" />
              </div>
              <div>
                <h4 className="font-display font-bold text-base">Photo Story</h4>
                <p className="text-xs text-slate-400 mt-1">
                  Choose a photo from your device gallery or snap one live with your camera, then crop or rotate.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 justify-center">
                <label className="cursor-pointer min-h-[44px] px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-semibold flex items-center justify-center gap-2">
                  <ImageIcon className="w-4 h-4" />
                  <span>{uploadPct !== null ? `${uploadPct}%` : 'Phone Gallery'}</span>
                  <input type="file" accept="image/*" onChange={(e) => handleFileChange(e, 'image')} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={() => openCamera('photo')}
                  className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Camera className="w-4 h-4 text-cyan-400" /> Camera
                </button>
              </div>
            </div>
          )}

          {mediaType === 'video' && !mediaUrl && (
            <div className="text-center p-6 space-y-4 max-w-xs z-10">
              <div className="w-16 h-16 rounded-3xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 flex items-center justify-center mx-auto">
                <VideoIcon className="w-8 h-8" />
              </div>
              <div>
                <h4 className="font-display font-bold text-base">Video Story</h4>
                <p className="text-xs text-slate-400 mt-1">
                  Pick a clip from your phone or record with camera, then trim and mix video & music audio.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 justify-center">
                <label className="cursor-pointer min-h-[44px] px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold flex items-center justify-center gap-2">
                  <VideoIcon className="w-4 h-4" />
                  <span>{uploadPct !== null ? `${uploadPct}%` : 'Choose Video'}</span>
                  <input type="file" accept="video/*" onChange={(e) => handleFileChange(e, 'video')} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={() => openCamera('video')}
                  className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Camera className="w-4 h-4 text-rose-400" /> Record Video
                </button>
              </div>
            </div>
          )}

          {mediaType === 'image' && mediaUrl && (
            <img src={mediaUrl} alt="Story preview" className="w-full h-full object-contain select-none" />
          )}

          {mediaType === 'video' && mediaUrl && (
            <video
              ref={previewVideoRef}
              src={mediaUrl}
              controls
              playsInline
              onLoadedMetadata={(e) => {
                const dur = Math.floor(e.currentTarget.duration || 0);
                setVideoDuration(dur);
                if (trimEnd === 0 || trimEnd > dur) setTrimEnd(dur);
              }}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (trimEnd > trimStart && (v.currentTime < trimStart || v.currentTime >= trimEnd)) {
                  v.currentTime = trimStart;
                }
              }}
              className="w-full h-full object-contain"
            />
          )}

          {mediaType === 'text' && (
            <textarea
              value={textContent}
              onChange={(e) => setTextContent(e.target.value)}
              placeholder="Write your story..."
              style={{ color: textColor, textAlign }}
              className={`relative z-10 w-4/5 bg-transparent text-2xl sm:text-3xl font-bold resize-none focus:outline-none placeholder:text-white/30 ${activeFont} ${getEffectClass(textEffect)}`}
              rows={5}
            />
          )}

          {/* Drawing Canvas */}
          <canvas
            ref={canvasRef}
            width={540}
            height={960}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            className={`absolute inset-0 w-full h-full z-20 ${activeTool === 'draw' ? 'cursor-crosshair touch-none' : 'pointer-events-none'}`}
          />

          {/* Overlays */}
          {overlays
            .filter((o) => o.kind !== 'draw')
            .map((ov) => (
              <div
                key={ov.id}
                style={{ left: `${ov.x || 50}%`, top: `${ov.y || 50}%`, color: ov.color || '#FFF' }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none select-none ${
                  ov.kind === 'sticker'
                    ? 'text-5xl'
                    : `text-xl font-bold px-3 py-1 rounded-xl bg-black/45 ${FONTS.find((f) => f.id === ov.font)?.className || 'font-display'} ${getEffectClass(ov.effect)}`
                }`}
              >
                {ov.text}
              </div>
            ))}

          {/* Selected Music Pill */}
          {selectedMusic && (
            <div className="absolute top-4 left-4 z-30 flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-md text-xs text-white border border-white/10">
              <Music className="w-3.5 h-3.5 text-cyan-400" />
              <span className="truncate max-w-[180px]">
                {selectedMusic.title} · {selectedMusic.artist}
              </span>
              <button onClick={() => setSelectedMusic(null)} className="text-slate-400 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Compact vertical media modes replace the removed bottom mode tray. */}
          {!mediaUrl && (
            <div className="absolute right-3 top-1/2 z-40 flex -translate-y-1/2 flex-col gap-2">
              {[
                { id: 'image', icon: ImageIcon, label: 'Photo' },
                { id: 'video', icon: VideoIcon, label: 'Video' },
                { id: 'text', icon: Type, label: 'Text' },
              ].map((mode) => {
                const ModeIcon = mode.icon;
                const active = mediaType === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => { setMediaType(mode.id as any); setError(''); }}
                    className={`grid h-11 w-11 place-items-center rounded-full border backdrop-blur-xl shadow-lg ${active ? 'border-white bg-white text-black' : 'border-white/35 bg-black/50 text-white'}`}
                    aria-label={mode.label}
                    title={mode.label}
                  >
                    <ModeIcon className="h-5 w-5" />
                  </button>
                );
              })}
            </div>
          )}

          {/* Instagram-style vertical creator tools */}
          {(mediaType === 'image' || mediaType === 'video') && mediaUrl && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2 z-40 flex flex-col gap-2">
              {[
                { id: 'sticker', icon: Smile, label: 'Emoji' },
                { id: 'draw', icon: PenTool, label: 'Draw' },
                { id: 'text', icon: Type, label: 'Text' },
                { id: 'music', icon: Music, label: 'Music' },
              ].map((tool) => {
                const ToolIcon = tool.icon;
                const active = activeTool === tool.id;
                return (
                  <button key={tool.id} type="button" onClick={() => setActiveTool(active ? 'none' : tool.id as any)}
                    className={`w-11 h-11 rounded-full border flex items-center justify-center backdrop-blur-xl shadow-lg ${active ? 'bg-white text-black border-white' : 'bg-black/45 text-white border-white/35'}`}
                    aria-label={tool.label} title={tool.label}>
                    <ToolIcon className="w-5 h-5" />
                  </button>
                );
              })}
            </div>
          )}

          {(mediaType === 'image' || mediaType === 'video' || mediaType === 'text') && (
            <button
              type="button"
              onClick={handlePublish}
              disabled={submitting || uploadPct !== null}
              className="nex-story-publish-float absolute bottom-6 right-3 z-50 grid h-12 w-12 place-items-center rounded-full border border-white/25 bg-gradient-to-br from-violet-500 to-cyan-500 text-white shadow-[0_8px_28px_rgba(88,80,220,.45)] disabled:opacity-50"
              aria-label={submitting ? 'Publishing story' : 'Publish story'}
              title="Publish Story"
            >
              <Sparkles className="h-5 w-5" />
            </button>
          )}

          {/* Top Toolbar */}
          <div className="absolute top-4 right-4 z-30 flex items-center gap-2">
            {mediaType === 'image' && mediaUrl && (
              <button
                onClick={() => setShowCropModal(true)}
                className="min-h-[40px] px-3 rounded-xl bg-black/65 hover:bg-black/85 text-white text-xs font-medium flex items-center gap-1.5 border border-white/15"
              >
                <Crop className="w-4 h-4 text-cyan-400" /> Crop / Rotate
              </button>
            )}
            {(mediaType === 'image' || mediaType === 'video') && mediaUrl && (
              <label className="cursor-pointer min-h-[40px] px-3 rounded-xl bg-black/65 hover:bg-black/85 text-white text-xs font-medium flex items-center gap-1.5 border border-white/15">
                <ImageIcon className="w-4 h-4" />
                <span>{uploadPct !== null ? `${uploadPct}%` : 'Replace'}</span>
                <input
                  type="file"
                  accept={mediaType === 'video' ? 'video/*' : 'image/*'}
                  onChange={(e) => handleFileChange(e, mediaType)}
                  className="hidden"
                />
              </label>
            )}
            <button
              onClick={() => {
                nexAudio.stop();
                stopCameraStream();
                onClose();
              }}
              className="w-10 h-10 rounded-xl bg-black/65 hover:bg-black/85 text-white flex items-center justify-center border border-white/15"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Right: Controls & Tools */}
        <div className="nex-story-controls w-full md:w-96 bg-[#09090b]/96 border-t md:border-t-0 md:border-l border-white/15 p-4 sm:p-5 flex flex-col justify-between gap-4 overflow-y-auto">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Create Story</h3>
              <span className="text-[11px] text-slate-400">Up to {maxDurationAllowed}h</span>
            </div>

            {/* Mode Switcher: Photo / Video / Text */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#0B0D12] border border-white/10">
              {(
                [
                  { id: 'image', label: 'Photo', icon: ImageIcon },
                  { id: 'video', label: 'Video', icon: VideoIcon },
                  { id: 'text', label: 'Text', icon: Type },
                ] as const
              ).map((mode) => {
                const Icon = mode.icon;
                const active = mediaType === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      setMediaType(mode.id);
                      setError('');
                    }}
                    className={`min-h-[38px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      active ? 'bg-gradient-to-r from-violet-600 to-cyan-500 text-white shadow' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {mode.label}
                  </button>
                );
              })}
            </div>

            {error && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-300">{error}</div>
            )}

            {/* Video Trim & Mix Controls */}
            {mediaType === 'video' && mediaUrl && (
              <div className="space-y-3 p-3.5 rounded-2xl bg-[#0B0D12] border border-white/10 text-xs">
                <div className="flex items-center gap-2 font-semibold text-cyan-400">
                  <Scissors className="w-3.5 h-3.5" /> Video Trim & Mix
                </div>
                {videoDuration > 1 && (
                  <div className="space-y-2">
                    <div className="flex justify-between text-[11px] text-slate-400 font-mono-nums">
                      <span>Start: {trimStart}s</span>
                      <span>End: {trimEnd || videoDuration}s ({videoDuration}s total)</span>
                    </div>
                    <div className="flex gap-2 items-center">
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, (trimEnd || videoDuration) - 1)}
                        value={trimStart}
                        onChange={(e) => setTrimStart(Number(e.target.value))}
                        className="flex-1 accent-cyan-400"
                      />
                      <input
                        type="range"
                        min={trimStart + 1}
                        max={videoDuration}
                        value={trimEnd || videoDuration}
                        onChange={(e) => setTrimEnd(Number(e.target.value))}
                        className="flex-1 accent-violet-500"
                      />
                    </div>
                  </div>
                )}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px] text-slate-300">
                    <span>Video Volume</span>
                    <span className="font-mono-nums">{Math.round(videoVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={videoVolume}
                    onChange={(e) => setVideoVolume(Number(e.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </div>
              </div>
            )}

            {/* Tool Selector */}
            <div className="grid grid-cols-5 gap-1.5">
              {[
                { id: 'text', icon: Type, label: 'Text' },
                { id: 'draw', icon: PenTool, label: 'Draw' },
                { id: 'sticker', icon: Smile, label: 'Sticker' },
                { id: 'music', icon: Music, label: 'Music' },
                { id: 'privacy', icon: Lock, label: 'Privacy' },
              ].map((tool) => {
                const Icon = tool.icon;
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => setActiveTool(active ? 'none' : (tool.id as any))}
                    className={`flex flex-col items-center gap-1 py-2.5 rounded-xl text-[11px] font-medium transition-colors ${
                      active ? 'bg-violet-600 text-white' : 'bg-white/5 hover:bg-white/10 text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{tool.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Tool Panel */}
            {(activeTool === 'text' || mediaType === 'text') && activeTool !== 'music' && activeTool !== 'privacy' && activeTool !== 'draw' && activeTool !== 'sticker' && (
              <div className="space-y-3 p-3.5 rounded-2xl bg-[#0B0D12] border border-white/10">
                <div className="flex gap-1.5">
                  {FONTS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFontId(f.id)}
                      className={`flex-1 py-1.5 rounded-lg text-xs ${
                        fontId === f.id ? 'bg-violet-600 text-white' : 'bg-white/5 text-slate-400'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Alignment + Effects */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1">
                    {(
                      [
                        { id: 'left', icon: AlignLeft },
                        { id: 'center', icon: AlignCenter },
                        { id: 'right', icon: AlignRight },
                      ] as const
                    ).map((al) => {
                      const AIcon = al.icon;
                      return (
                        <button
                          key={al.id}
                          type="button"
                          onClick={() => setTextAlign(al.id)}
                          className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                            textAlign === al.id ? 'bg-violet-600 text-white' : 'bg-white/5 text-slate-400'
                          }`}
                        >
                          <AIcon className="w-3.5 h-3.5" />
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-1 overflow-x-auto">
                    {TEXT_EFFECTS.map((ef) => (
                      <button
                        key={ef.id}
                        type="button"
                        onClick={() => setTextEffect(ef.id)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-medium ${
                          textEffect === ef.id ? 'bg-cyan-500 text-slate-950 font-semibold' : 'bg-white/5 text-slate-300'
                        }`}
                      >
                        {ef.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {TEXT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setTextColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-6 h-6 rounded-full border-2 ${textColor === c ? 'border-white scale-110' : 'border-transparent'}`}
                    />
                  ))}
                </div>

                {activeTool === 'text' && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={overlayTextInput}
                      onChange={(e) => setOverlayTextInput(e.target.value)}
                      placeholder="Add floating text label..."
                      className="flex-1 h-9 px-3 rounded-lg bg-white/5 border border-white/10 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={addTextOverlay}
                      className="px-3 h-9 rounded-lg bg-violet-600 text-xs font-semibold text-white"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeTool === 'draw' && (
              <div className="space-y-2 p-3.5 rounded-2xl bg-[#0B0D12] border border-white/10">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>Draw directly on preview</span>
                  <button
                    type="button"
                    onClick={() => setOverlays((prev) => prev.filter((o) => o.kind !== 'draw'))}
                    className="text-rose-400 hover:underline"
                  >
                    Clear ink
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  {TEXT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDrawColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-6 h-6 rounded-full border-2 ${drawColor === c ? 'border-white scale-110' : 'border-transparent'}`}
                    />
                  ))}
                </div>
              </div>
            )}

            {activeTool === 'sticker' && (
              <div className="grid grid-cols-5 gap-2 p-3 rounded-2xl bg-[#0B0D12] border border-white/10">
                {STORY_STICKERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => addStickerOverlay(s)}
                    className="h-10 rounded-lg bg-white/5 hover:bg-white/10 text-xl flex items-center justify-center"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {activeTool === 'music' && (
              <div className="space-y-3 p-3.5 rounded-2xl bg-[#0B0D12] border border-white/10">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={musicQuery}
                    onChange={(e) => setMusicQuery(e.target.value)}
                    placeholder="Search story music..."
                    className="w-full h-8 pl-8 pr-3 rounded-lg bg-white/5 border border-white/10 text-xs text-white"
                  />
                </div>
                {musicNote && <p className="text-[11px] text-slate-400 leading-snug">{musicNote}</p>}
                <div className="max-h-36 overflow-y-auto space-y-1.5">
                  {tracks.map((tr) => {
                    const isPreviewing = previewPlayingId === tr.id;
                    const isSelected = selectedMusic?.id === tr.id;
                    return (
                      <div
                        key={tr.id}
                        className={`flex items-center justify-between gap-2 p-2 rounded-lg border ${
                          isSelected ? 'bg-violet-600/20 border-violet-500/40' : 'bg-white/5 border-transparent'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (isPreviewing) {
                              nexAudio.stop();
                              setPreviewPlayingId(null);
                            } else {
                              nexAudio.setVolume(musicVolume);
                              nexAudio.playStoryTrack({ ...tr, clipStartSec });
                              setPreviewPlayingId(tr.id);
                            }
                          }}
                          className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center text-white shrink-0"
                        >
                          {isPreviewing ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        </button>
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-medium text-white truncate">{tr.title}</div>
                          <div className="text-[11px] text-slate-400 truncate">{tr.artist}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedMusic(tr)}
                          className="px-2.5 py-1 rounded-md bg-violet-600 text-[11px] font-semibold text-white"
                        >
                          {isSelected ? 'Selected' : 'Use'}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {selectedMusic && (
                  <div className="space-y-2 pt-2 border-t border-white/10 text-[11px]">
                    <div className="flex justify-between text-slate-300">
                      <span className="flex items-center gap-1"><Sliders className="w-3 h-3" /> Clip Start Offset</span>
                      <span className="font-mono-nums">{clipStartSec}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(5, (selectedMusic.durationSec || 30) - 5)}
                      value={clipStartSec}
                      onChange={(e) => setClipStartSec(Number(e.target.value))}
                      className="w-full accent-cyan-400"
                    />
                    <div className="flex justify-between text-slate-300">
                      <span>Music Volume</span>
                      <span className="font-mono-nums">{Math.round(musicVolume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={musicVolume}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setMusicVolume(v);
                        nexAudio.setVolume(v);
                      }}
                      className="w-full accent-violet-500"
                    />
                  </div>
                )}
              </div>
            )}

            {activeTool === 'privacy' && (
              <div className="space-y-2.5 p-3.5 rounded-2xl bg-[#0B0D12] border border-white/10">
                <label className="text-xs font-medium text-slate-300">Who can view this story</label>
                <select
                  value={privacy}
                  onChange={(e) => setPrivacy(e.target.value as any)}
                  className="w-full h-9 px-3 rounded-lg bg-white/5 border border-white/10 text-xs text-white"
                >
                  <option value="everyone">Everyone</option>
                  <option value="contacts">My Contacts</option>
                  <option value="close_friends">Close Friends</option>
                  <option value="selected">Selected Users Only</option>
                  <option value="except">Hide From Selected Users</option>
                </select>

                {(privacy === 'selected' || privacy === 'except') && (
                  <div className="max-h-32 overflow-y-auto space-y-1 pt-1">
                    {contacts.map((c) => {
                      const checked = selectedUserIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            setSelectedUserIds((prev) =>
                              checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                            )
                          }
                          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/5 text-xs text-slate-200"
                        >
                          <span>{c.full_name}</span>
                          {checked && <Check className="w-3.5 h-3.5 text-cyan-400" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Background selector for text stories */}
            {mediaType === 'text' && (
              <div className="flex items-center gap-2">
                {BG_STYLES.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBgStyle(b.id)}
                    className={`flex-1 h-8 rounded-lg ${b.className} border ${
                      bgStyle === b.id ? 'border-white scale-105' : 'border-white/10'
                    }`}
                    title={b.label}
                  />
                ))}
              </div>
            )}

            <input
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add a caption..."
              className="w-full h-10 px-3.5 rounded-xl bg-[#0B0D12] border border-white/10 text-xs text-white"
            />

            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Expires after</span>
              <select
                value={durationHours}
                onChange={(e) => setDurationHours(Number(e.target.value))}
                className="h-9 px-3 rounded-lg bg-[#0B0D12] border border-white/10 text-xs text-white"
              >
                <option value={6}>6 hours</option>
                <option value={12}>12 hours</option>
                <option value={24}>24 hours</option>
                {currentUser.is_premium && maxDurationAllowed >= 48 && <option value={48}>48 hours (Premium)</option>}
                {currentUser.is_premium && maxDurationAllowed >= 72 && <option value={72}>72 hours (Premium)</option>}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={handlePublish}
            disabled={submitting || uploadPct !== null}
            className="w-full h-11 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 hover:brightness-110 text-white text-sm font-semibold transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg"
          >
            <Sparkles className="w-4 h-4" />
            <span>{submitting ? 'Publishing...' : 'Publish Story'}</span>
          </button>
        </div>
      </div>

      {/* Interactive Camera Capture / Record Sub-Modal */}
      {cameraMode !== 'none' && (
        <div className="nex-story-camera fixed inset-0 z-[100] bg-black flex items-center justify-center p-0">
          <div className="relative w-full h-[100dvh] max-w-none bg-black overflow-hidden flex flex-col">
            <div className="absolute top-0 inset-x-0 z-20 px-5 pt-[max(18px,env(safe-area-inset-top))] pb-4 flex items-center justify-between bg-gradient-to-b from-black/65 to-transparent">
              <span className="text-xs font-semibold text-white">
                {cameraMode === 'photo' ? 'Take Story Photo' : `Record Story Video ${cameraRecording ? `· ${cameraSec}s` : ''}`}
              </span>
              <button onClick={stopCameraStream} className="w-10 h-10 rounded-full border border-white/30 bg-black/35 flex items-center justify-center" aria-label="Close camera">
                <X className="w-5 h-5 text-white" />
              </button>
            </div>
            <video ref={cameraVideoRef} autoPlay muted playsInline className="absolute inset-0 w-full h-full object-cover bg-black" />
            <div className="absolute bottom-0 inset-x-0 z-20 px-6 pt-12 pb-[max(28px,env(safe-area-inset-bottom))] flex items-center justify-between gap-4 bg-gradient-to-t from-black/75 to-transparent">
              <label className="w-14 h-14 rounded-2xl border border-white/35 bg-white/10 text-white flex flex-col items-center justify-center text-[9px] gap-1">
                <ImageIcon className="w-5 h-5" />Gallery
                <input type="file" accept={cameraMode === 'video' ? 'video/*' : 'image/*'} onChange={async (e) => { await handleFileChange(e, cameraMode === 'video' ? 'video' : 'image'); stopCameraStream(); }} className="hidden" />
              </label>
              {cameraMode === 'photo' ? (
                <button onClick={captureCameraPhoto} aria-label="Take photo" className="w-[76px] h-[76px] rounded-full border-[5px] border-white bg-white/20 shadow-[0_0_0_3px_rgba(255,255,255,.25)]" />
              ) : cameraRecording ? (
                <button onClick={stopCameraVideo} className="px-5 h-12 rounded-full bg-rose-600 text-white text-xs font-bold">Stop · {cameraSec}s</button>
              ) : (
                <button onClick={startCameraVideo} aria-label="Start recording" className="w-[76px] h-[76px] rounded-full border-[5px] border-white bg-rose-500 shadow-[0_0_0_3px_rgba(255,255,255,.25)]" />
              )}
              <button type="button" onClick={switchCamera} disabled={cameraRecording} className="w-14 h-14 rounded-2xl border border-white/35 bg-white/10 text-white flex flex-col items-center justify-center text-[9px] gap-1 disabled:opacity-40">
                <RotateCw className="w-5 h-5" />Flip
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Photo Crop & Rotate Sub-Modal */}
      {showCropModal && mediaUrl && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#13161E] border border-white/15 p-5 space-y-4 text-white">
            <div className="flex items-center justify-between">
              <h4 className="font-display font-bold text-sm">Crop & Rotate Story Photo</h4>
              <button onClick={() => setShowCropModal(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="h-64 rounded-2xl bg-black flex items-center justify-center overflow-hidden">
              <img
                src={mediaUrl}
                alt="Crop preview"
                style={{ transform: `rotate(${cropRotateDeg}deg)` }}
                className="max-h-full max-w-full object-contain transition-transform"
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => setCropRotateDeg((d) => (((d + 90) % 360) as 0 | 90 | 180 | 270))}
                className="h-10 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 flex items-center gap-1.5 font-semibold"
              >
                <RotateCw className="w-4 h-4 text-cyan-400" /> Rotate ({cropRotateDeg}°)
              </button>
              <div className="flex gap-1">
                {(['9:16', '1:1', 'free'] as const).map((ar) => (
                  <button
                    key={ar}
                    type="button"
                    onClick={() => setCropAspect(ar)}
                    className={`h-10 px-3 rounded-xl font-semibold ${
                      cropAspect === ar ? 'bg-violet-600 text-white' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    {ar.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowCropModal(false)}
                className="flex-1 h-10 rounded-xl bg-white/5 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyCropAndRotate}
                disabled={cropBusy}
                className="flex-1 h-10 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 text-xs font-semibold"
              >
                {cropBusy ? 'Processing...' : 'Apply Changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface StoryViewerModalProps {
  feeds: StoryFeed[];
  initialFeedIndex: number;
  currentUser: SelfUser;
  onClose: () => void;
  onMutated: () => void;
}

export const StoryViewerModal: React.FC<StoryViewerModalProps> = ({
  feeds,
  initialFeedIndex,
  currentUser,
  onClose,
  onMutated,
}) => {
  const [feedIdx, setFeedIdx] = useState(initialFeedIndex);
  const [storyIdx, setStoryIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replySent, setReplySent] = useState(false);
  const [viewers, setViewers] = useState<any[] | null>(null);
  const [mediaFailed, setMediaFailed] = useState(false);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        nexAudio.stop();
        onClose();
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const feed = feeds[feedIdx];
  const story = feed?.stories[storyIdx];
  const isOwner = story?.user_id === currentUser.id;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!story) {
      onClose();
      return;
    }
    setProgress(0);
    setMediaFailed(false);
    setViewers(null);
    apiFetch(`/api/stories/${story.id}/view`, { method: 'POST' }).catch(() => {});

    if (story.music && !muted && !paused) {
      nexAudio.setVolume(story.settings?.musicVolume ?? 0.65);
      nexAudio.playStoryTrack(story.music);
    } else {
      nexAudio.stop();
    }

    return () => nexAudio.stop();
  }, [story?.id, muted]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) {
      if (paused) v.pause();
      else v.play().catch(() => {});
      v.volume = muted ? 0 : story?.settings?.videoVolume ?? 1;
    }
    if (paused) {
      nexAudio.stop();
    } else if (story?.music && !muted) {
      nexAudio.setVolume(story.settings?.musicVolume ?? 0.65);
      nexAudio.playStoryTrack(story.music);
    }
  }, [paused, muted, story?.id]);

  // Draw stored ink strokes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !story) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const ov of story.overlays || []) {
      if (ov.kind === 'draw' && ov.points && ov.points.length > 1) {
        ctx.strokeStyle = ov.color || '#22D3EE';
        ctx.lineWidth = ov.strokeWidth || 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ov.points[0].x * canvas.width, ov.points[0].y * canvas.height);
        for (let i = 1; i < ov.points.length; i++) {
          ctx.lineTo(ov.points[i].x * canvas.width, ov.points[i].y * canvas.height);
        }
        ctx.stroke();
      }
    }
  }, [story?.id]);

  const goNext = () => {
    if (!feed) return;
    if (storyIdx + 1 < feed.stories.length) {
      setStoryIdx(storyIdx + 1);
    } else if (feedIdx + 1 < feeds.length) {
      setFeedIdx(feedIdx + 1);
      setStoryIdx(0);
    } else {
      nexAudio.stop();
      onMutated();
      onClose();
    }
  };

  const goPrev = () => {
    if (storyIdx > 0) {
      setStoryIdx(storyIdx - 1);
    } else if (feedIdx > 0) {
      const prevFeed = feeds[feedIdx - 1];
      setFeedIdx(feedIdx - 1);
      setStoryIdx(Math.max(0, prevFeed.stories.length - 1));
    }
  };

  useEffect(() => {
    if (paused || !story || viewers) return;
    const iv = setInterval(() => {
      setProgress((p) => {
        if (p >= 100) {
          goNext();
          return 0;
        }
        return p + 1.4;
      });
    }, 100);
    return () => clearInterval(iv);
  }, [paused, story?.id, feedIdx, storyIdx, viewers]);

  if (!feed || !story) return null;

  const bgClass = BG_STYLES.find((b) => b.id === story.bg_style)?.className || BG_STYLES[0].className;
  const stSettings = story.settings || {};
  const fontCls = FONTS.find((f) => f.id === stSettings.fontId)?.className || 'font-display';

  const handleReact = async (emoji: string) => {
    await apiFetch(`/api/stories/${story.id}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
    onMutated();
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    await apiFetch(`/api/stories/${story.id}/reply`, {
      method: 'POST',
      body: JSON.stringify({ text: replyText }),
    });
    setReplyText('');
    setReplySent(true);
    setTimeout(() => setReplySent(false), 1800);
  };

  const openViewers = async () => {
    setPaused(true);
    const data = await apiFetch(`/api/stories/${story.id}/viewers`);
    setViewers(data.viewers || []);
  };

  const handleDelete = async () => {
    await apiFetch(`/api/stories/${story.id}`, { method: 'DELETE' });
    onMutated();
    onClose();
  };

  const handleArchive = async () => {
    await apiFetch(`/api/stories/${story.id}/archive`, {
      method: 'PATCH',
      body: JSON.stringify({ is_archived: true }),
    });
    onMutated();
    onClose();
  };

  return (
    <div className="nex-story-viewer fixed inset-0 z-50 bg-black/95 flex items-center justify-center sm:p-4">
      <div
        className={`relative w-full max-w-md h-full sm:h-[88vh] sm:rounded-3xl overflow-hidden flex flex-col justify-between border border-white/10 ${
          story.media_type === 'text' ? bgClass : 'bg-black'
        }`}
      >
        {/* Top Progress Bars + Author Header */}
        <div className="nex-story-viewer-header relative z-30 p-4 bg-gradient-to-b from-black/75 to-transparent space-y-3">
          <div className="flex gap-1">
            {feed.stories.map((s, idx) => (
              <div key={s.id} className="flex-1 h-1 rounded-full bg-white/25 overflow-hidden">
                <div
                  className="h-full bg-white transition-all duration-100"
                  style={{ width: idx < storyIdx ? '100%' : idx === storyIdx ? `${progress}%` : '0%' }}
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar name={feed.user.full_name} src={feed.user.avatar_url} size="sm" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white truncate">{feed.user.full_name}</div>
                <div className="text-[11px] text-slate-300">
                  {formatNexTime(story.created_at)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setPaused((p) => !p)}
                className="w-9 h-9 rounded-xl bg-black/45 text-white flex items-center justify-center"
                title={paused ? 'Resume' : 'Pause'}
              >
                {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
              {(story.music || story.media_type === 'video') && (
                <button
                  onClick={() => setMuted(!muted)}
                  className="w-9 h-9 rounded-xl bg-black/45 text-white flex items-center justify-center"
                  title={muted ? 'Unmute' : 'Mute'}
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              )}
              {story.media_url && (
                <a
                  href={story.media_url}
                  download
                  className="w-9 h-9 rounded-xl bg-black/45 text-white flex items-center justify-center"
                  title="Save media"
                >
                  <Download className="w-4 h-4" />
                </a>
              )}
              {isOwner && (
                <>
                  <button
                    onClick={handleArchive}
                    className="w-9 h-9 rounded-xl bg-black/45 text-white flex items-center justify-center"
                    title="Archive story"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                  <button
                    onClick={handleDelete}
                    className="w-9 h-9 rounded-xl bg-black/45 text-rose-400 flex items-center justify-center"
                    title="Delete story"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  nexAudio.stop();
                  onClose();
                }}
                className="nex-story-viewer-close w-10 h-10 rounded-full bg-black/75 text-white flex items-center justify-center border border-white/30 shadow-lg"
                aria-label="Закрыть историю"
                title="Закрыть историю"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {story.music && (
            <div className="inline-flex items-center gap-1.5 text-xs text-cyan-300">
              <Music className="w-3.5 h-3.5" />
              <span>
                {story.music.title} · {story.music.artist}
              </span>
            </div>
          )}
        </div>

        {/* Center Media / Text + Tap Zones */}
        <div
          className="absolute inset-0 flex items-center justify-center"
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
        >
          {story.media_type === 'image' && (
            <img src={story.media_url} alt={story.caption || 'Story'} onError={() => setMediaFailed(true)} className="w-full h-full object-contain" />
          )}
          {story.media_type === 'video' && (
            <video
              ref={videoRef}
              src={story.media_url}
              autoPlay
              playsInline
              loop
              muted={muted}
              onError={() => setMediaFailed(true)}
              onLoadedMetadata={(e) => {
                if (stSettings.trimStart && stSettings.trimStart > 0) {
                  e.currentTarget.currentTime = stSettings.trimStart;
                }
                e.currentTarget.volume = muted ? 0 : stSettings.videoVolume ?? 1;
              }}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                const ts = stSettings.trimStart || 0;
                const te = stSettings.trimEnd || 0;
                if (te > ts && (v.currentTime < ts || v.currentTime >= te)) {
                  v.currentTime = ts;
                }
              }}
              className="w-full h-full object-contain"
            />
          )}
          {story.media_type !== 'text' && (mediaFailed || !story.media_url || !['image', 'video'].includes(story.media_type)) && (
            <div className="nex-story-media-fallback absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 px-8 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.07] text-white/70">
                <ImageIcon className="h-8 w-8" />
              </div>
              <span className="text-sm font-medium text-white/75">Media unavailable</span>
            </div>
          )}
          {story.media_type === 'text' && (
            <p
              style={{
                color: stSettings.textColor || '#FFFFFF',
                textAlign: stSettings.textAlign || 'center',
              }}
              className={`px-8 w-full text-2xl font-bold whitespace-pre-wrap ${fontCls} ${getEffectClass(stSettings.textEffect)}`}
            >
              {story.text_content}
            </p>
          )}

          <canvas ref={canvasRef} width={540} height={960} className="absolute inset-0 w-full h-full pointer-events-none z-10" />

          {(story.overlays || [])
            .filter((o) => o.kind !== 'draw')
            .map((ov) => (
              <div
                key={ov.id}
                style={{ left: `${ov.x || 50}%`, top: `${ov.y || 50}%`, color: ov.color || '#FFF' }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none ${
                  ov.kind === 'sticker'
                    ? 'text-5xl'
                    : `text-xl font-bold px-3 py-1 rounded-xl bg-black/45 ${getEffectClass(ov.effect)}`
                }`}
              >
                {ov.text}
              </div>
            ))}

          {/* Left/Right Navigation Tap Zones */}
          <button
            onClick={goPrev}
            className="absolute left-0 top-16 bottom-24 w-1/3 z-20 flex items-center justify-start pl-2 opacity-0 hover:opacity-100 transition-opacity"
            aria-label="Previous story"
          >
            <ChevronLeft className="w-7 h-7 text-white/80" />
          </button>
          <button
            onClick={goNext}
            className="absolute right-0 top-16 bottom-24 w-1/3 z-20 flex items-center justify-end pr-2 opacity-0 hover:opacity-100 transition-opacity"
            aria-label="Next story"
          >
            <ChevronRight className="w-7 h-7 text-white/80" />
          </button>
        </div>

        {/* Bottom Caption & Actions */}
        <div className="nex-story-viewer-footer relative z-30 p-4 bg-gradient-to-t from-black/85 via-black/50 to-transparent space-y-3">
          {story.caption && <p className="text-sm text-white text-center">{story.caption}</p>}

          {isOwner ? (
            <button
              onClick={openViewers}
              className="w-full h-11 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium flex items-center justify-center gap-2"
            >
              <Eye className="w-4 h-4" />
              <span className="font-mono-nums">{story.views_count || 0}</span>
              <span>Viewers</span>
            </button>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-center gap-2">
                {['❤️', '🔥', '👏', '😍', '⚡'].map((em) => (
                  <button
                    key={em}
                    onClick={() => handleReact(em)}
                    className={`w-10 h-10 rounded-full text-lg flex items-center justify-center transition-transform active:scale-90 ${
                      story.my_reaction === em ? 'bg-violet-600' : 'bg-white/10 hover:bg-white/20'
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <form onSubmit={handleReply} className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onFocus={() => setPaused(true)}
                  onBlur={() => setPaused(false)}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={replySent ? 'Reply sent!' : 'Reply to story...'}
                  className="flex-1 h-11 px-4 rounded-xl bg-white/10 border border-white/15 text-sm text-white placeholder:text-slate-300 focus:outline-none"
                />
                <button
                  type="submit"
                  className="w-11 h-11 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Viewers Sheet */}
        {viewers && (
          <div className="absolute inset-x-0 bottom-0 z-40 max-h-[60%] rounded-t-3xl bg-[#13161E] border-t border-white/10 p-5 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h4 className="font-display font-semibold text-white">Viewers ({viewers.length})</h4>
              <button
                onClick={() => {
                  setViewers(null);
                  setPaused(false);
                }}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-2">
              {viewers.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">No views yet.</p>
              ) : (
                viewers.map((v) => (
                  <div key={v.id} className="flex items-center justify-between py-2">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={v.full_name} src={v.avatar_url} size="sm" />
                      <div>
                        <div className="text-sm font-medium text-white">{v.full_name}</div>
                        <div className="text-xs text-slate-400">@{v.username}</div>
                      </div>
                    </div>
                    {v.reaction && <span className="text-lg">{v.reaction}</span>}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
