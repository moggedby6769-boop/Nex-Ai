import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Video, VideoOff, PhoneOff, PhoneIncoming, RefreshCw, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Avatar } from './Avatar';
import { nexAudio } from '../lib/audioSynth';

export interface ActiveCallSession {
  callId: number;
  direction: 'outgoing' | 'incoming';
  callType: 'audio' | 'video';
  peer: {
    id: number;
    full_name: string;
    username: string;
    avatar_url?: string;
  };
  incomingOffer?: RTCSessionDescriptionInit;
}

interface CallOverlayProps {
  call: ActiveCallSession;
  wsSend: (event: string, payload: any) => void;
  wsListenerRef: React.MutableRefObject<((event: string, payload: any) => void) | null>;
  onClose: () => void;
}

export const CallOverlay: React.FC<CallOverlayProps> = ({ call, wsSend, wsListenerRef, onClose }) => {
  const [status, setStatus] = useState<'ringing' | 'connecting' | 'connected' | 'ended' | 'error'>(
    call.direction === 'incoming' ? 'ringing' : 'connecting'
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [turnMissing, setTurnMissing] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(call.callType === 'audio');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [elapsedSec, setElapsedSec] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  const cleanupMedia = () => {
    nexAudio.stop();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
  };

  useEffect(() => {
    if (status === 'connected') {
      const iv = setInterval(() => setElapsedSec((s) => s + 1), 1000);
      return () => clearInterval(iv);
    }
  }, [status]);

  const initPeerConnection = async (mode: 'user' | 'environment' = facingMode) => {
    const iceCfg = await apiFetch('/api/calls/ice-config');
    setTurnMissing(!iceCfg.turnConfigured);

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: call.callType === 'video' ? { facingMode: mode } : false,
    });
    localStreamRef.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }

    const pc = new RTCPeerConnection({ iceServers: iceCfg.iceServers });
    pcRef.current = pc;

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        wsSend('call:ice', {
          callId: call.callId,
          targetUserId: call.peer.id,
          candidate: e.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (e) => {
      const remoteStream = e.streams[0];
      if (call.callType === 'video' && remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      } else if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        setStatus('connected');
      } else if (pc.iceConnectionState === 'failed') {
        setStatus('error');
        setErrorMsg(
          turnMissing
            ? 'Direct peer connection failed behind NAT/firewall. Configure TURN_SERVER_URL, TURN_USERNAME, and TURN_CREDENTIAL on the server.'
            : 'WebRTC media connection failed.'
        );
      } else if (pc.iceConnectionState === 'disconnected') {
        setStatus('connecting');
      }
    };

    return pc;
  };

  useEffect(() => {
    let active = true;

    wsListenerRef.current = async (event: string, payload: any) => {
      if (!active || Number(payload?.callId) !== call.callId) return;

      if (event === 'call:offer' && call.direction === 'incoming') {
        // Store offer if arrived after incoming signal
        call.incomingOffer = payload.offer;
      } else if (event === 'call:answer' && pcRef.current && payload.answer) {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(payload.answer));
        for (const c of pendingIceRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        pendingIceRef.current = [];
        setStatus('connected');
      } else if (event === 'call:ice' && payload.candidate) {
        if (pcRef.current && pcRef.current.remoteDescription) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
        } else {
          pendingIceRef.current.push(payload.candidate);
        }
      } else if (event === 'call:reject') {
        cleanupMedia();
        setStatus('ended');
        setErrorMsg('Call declined.');
        setTimeout(onClose, 1200);
      } else if (event === 'call:end') {
        cleanupMedia();
        setStatus('ended');
        setTimeout(onClose, 800);
      }
    };

    if (call.direction === 'outgoing') {
      (async () => {
        try {
          const pc = await initPeerConnection();
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          wsSend('call:offer', {
            callId: call.callId,
            targetUserId: call.peer.id,
            offer,
          });
        } catch (err: any) {
          setStatus('error');
          setErrorMsg(err?.message || 'Camera/Microphone permission denied or unavailable.');
        }
      })();
    } else {
      nexAudio.playChime('ring');
    }

    return () => {
      active = false;
      wsListenerRef.current = null;
      cleanupMedia();
    };
  }, [call.callId]);

  const handleAccept = async () => {
    try {
      nexAudio.stop();
      setStatus('connecting');
      const pc = await initPeerConnection();
      if (call.incomingOffer) {
        await pc.setRemoteDescription(new RTCSessionDescription(call.incomingOffer));
        for (const c of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        pendingIceRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        wsSend('call:answer', {
          callId: call.callId,
          targetUserId: call.peer.id,
          answer,
        });
      }
    } catch (err: any) {
      setStatus('error');
      setErrorMsg(err?.message || 'Could not access microphone/camera.');
    }
  };

  const handleReject = () => {
    wsSend('call:reject', { callId: call.callId, targetUserId: call.peer.id });
    cleanupMedia();
    onClose();
  };

  const handleEnd = () => {
    wsSend('call:end', { callId: call.callId, targetUserId: call.peer.id });
    cleanupMedia();
    onClose();
  };

  const toggleMic = () => {
    if (!localStreamRef.current) return;
    const next = !micMuted;
    localStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMicMuted(next);
  };

  const toggleCam = () => {
    if (!localStreamRef.current) return;
    const next = !camOff;
    localStreamRef.current.getVideoTracks().forEach((t) => (t.enabled = !next));
    setCamOff(next);
  };

  const switchCamera = async () => {
    if (call.callType !== 'video' || !pcRef.current) return;
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: nextMode } });
      const newTrack = newStream.getVideoTracks()[0];
      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && newTrack) {
        await sender.replaceTrack(newTrack);
      }
      localStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = newStream;
      }
      setFacingMode(nextMode);
    } catch {
      setErrorMsg('Alternate camera not available on this device.');
    }
  };

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');

  return (
    <div className="nex-claude-call-overlay nex-claude-call-light fixed inset-0 z-50 bg-[#0B0D12]/95 backdrop-blur-xl flex flex-col justify-between p-6 text-white">
      <audio ref={remoteAudioRef} autoPlay className="hidden" />

      {/* Top Info */}
      <div className="flex flex-col items-center text-center pt-6 space-y-2">
        <span className="text-xs font-medium text-cyan-400">
          {call.callType === 'video' ? 'NEX Video Call' : 'NEX Voice Call'}
        </span>
        <h2 className="font-display text-2xl font-bold">{call.peer.full_name}</h2>
        <p className="text-sm text-slate-400 font-mono-nums">
          {status === 'ringing' && 'Incoming call...'}
          {status === 'connecting' && (call.direction === 'outgoing' ? 'Ringing / Connecting...' : 'Connecting media...')}
          {status === 'connected' && `${mins}:${secs}`}
          {status === 'ended' && 'Call ended'}
          {status === 'error' && 'Connection issue'}
        </p>

        {turnMissing && status !== 'error' && (
          <p className="text-[11px] text-amber-300/90 max-w-md pt-1">
            Using STUN only. Configure TURN server credentials for strict cellular/corporate NAT networks.
          </p>
        )}

        {errorMsg && (
          <div className="mt-2 max-w-md rounded-xl bg-rose-500/15 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Video / Avatar Stage */}
      <div className="relative flex-1 my-6 flex items-center justify-center overflow-hidden rounded-3xl bg-[#13161E] border border-white/10 max-w-3xl w-full mx-auto">
        {call.callType === 'video' ? (
          <>
            <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="absolute bottom-4 right-4 w-28 h-40 sm:w-36 sm:h-48 rounded-2xl object-cover border border-white/20 bg-black shadow-xl"
            />
          </>
        ) : (
          <div className="flex flex-col items-center gap-4">
            <Avatar name={call.peer.full_name} src={call.peer.avatar_url} size="xl" />
            <span className="text-xs text-slate-400">@{call.peer.username}</span>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center justify-center gap-4 pb-4">
        {status === 'ringing' && call.direction === 'incoming' ? (
          <>
            <button
              onClick={handleReject}
              className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center transition-colors"
              aria-label="Decline call"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
            <button
              onClick={handleAccept}
              className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-500 flex items-center justify-center transition-colors"
              aria-label="Accept call"
            >
              <PhoneIncoming className="w-6 h-6" />
            </button>
          </>
        ) : (
          <>
            <button
              onClick={toggleMic}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                micMuted ? 'bg-white text-slate-900' : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
              aria-label="Toggle microphone"
            >
              {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            {call.callType === 'video' && (
              <>
                <button
                  onClick={toggleCam}
                  className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                    camOff ? 'bg-white text-slate-900' : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                  aria-label="Toggle camera"
                >
                  {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                </button>
                <button
                  onClick={switchCamera}
                  className="w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                  aria-label="Switch camera"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
              </>
            )}

            <button
              onClick={handleEnd}
              className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center transition-colors"
              aria-label="End call"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
          </>
        )}
      </div>
    </div>
  );
};
