import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { apiFetch } from '../lib/api';
import { Avatar } from './Avatar';
import type { SelfUser } from '../types';
import { LocateFixed, ShieldCheck, X, Heart, MessageCircle, UserRound } from 'lucide-react';

type FriendLocation = {
  id: number; full_name: string; username: string; avatar_url: string;
  latitude: number; longitude: number; accuracy: number; updated_at: string;
};
type Props = { currentUser: SelfUser; onOpenProfile: (id: number) => void };

function xyz(lat: number, lon: number, radius: number) {
  const phi = (90 - lat) * Math.PI / 180;
  const theta = (lon + 180) * Math.PI / 180;
  return new THREE.Vector3(-radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta));
}

function avatarTexture(friend: FriendLocation) {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const draw = (img?: HTMLImageElement) => {
    ctx.clearRect(0, 0, 128, 128);
    ctx.save(); ctx.beginPath(); ctx.arc(64, 64, 59, 0, Math.PI * 2); ctx.clip();
    const grad = ctx.createLinearGradient(0, 0, 128, 128);
    grad.addColorStop(0, '#22d3ee'); grad.addColorStop(1, '#4f46e5');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, 128, 128);
    if (img) ctx.drawImage(img, 0, 0, 128, 128);
    else {
      ctx.fillStyle = '#fff'; ctx.font = 'bold 52px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((friend.full_name || 'N').split(' ').map(v => v[0]).slice(0, 2).join('').toUpperCase(), 64, 67);
    }
    ctx.restore();
    ctx.beginPath(); ctx.arc(64, 64, 61, 0, Math.PI * 2); ctx.strokeStyle = '#8be9ff'; ctx.lineWidth = 6; ctx.stroke();
  };
  draw();
  const texture = new THREE.CanvasTexture(canvas);
  if (friend.avatar_url) {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => { draw(img); texture.needsUpdate = true; };
    img.src = friend.avatar_url;
  }
  return texture;
}

export function FriendsPlanetView({ currentUser, onOpenProfile }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const globeRef = useRef<THREE.Group | null>(null);
  const markerGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const watchRef = useRef<number | null>(null);
  const friendsRef = useRef<FriendLocation[]>([]);
  const pointerMap = useRef(new Map<number, { x: number; y: number }>());
  const [friends, setFriends] = useState<FriendLocation[]>([]);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState<FriendLocation | null>(null);
  const [reaction, setReaction] = useState('');

  const loadFriends = useCallback(async () => {
    try {
      const data = await apiFetch<{ sharingEnabled: boolean; friends: FriendLocation[] }>('/api/friends/locations');
      setFriends(data.friends || []);
      setSharing(Boolean(data.sharingEnabled));
    } catch {
      setMessage('Не удалось загрузить друзей. Проверь подключение.');
    }
  }, []);

  const sendPosition = useCallback(async (pos: GeolocationPosition) => {
    try {
      await apiFetch('/api/friends/location', { method: 'POST', body: JSON.stringify({
        enabled: true, latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy,
      }) });
      setMessage('Геопозиция обновляется');
      await loadFriends();
      return true;
    } catch (err: any) {
      setMessage(err?.message || 'Сервер не сохранил геопозицию. Попробуй ещё раз.');
      return false;
    }
  }, [loadFriends]);

  const enableSharing = () => {
    if (!window.isSecureContext) {
      setMessage('Открой NEX по HTTPS — браузер не разрешает геолокацию на обычном HTTP.');
      return;
    }
    if (!navigator.geolocation) {
      setMessage('Этот браузер не поддерживает геолокацию.');
      return;
    }
    setBusy(true); setMessage('Запрашиваем разрешение на геолокацию…');
    navigator.geolocation.getCurrentPosition(async pos => {
      const saved = await sendPosition(pos);
      setBusy(false);
      if (saved) setSharing(true);
    }, err => {
      setBusy(false);
      setMessage(err.code === 1
        ? 'Доступ запрещён. Разреши геолокацию для сайта в настройках Safari.'
        : err.code === 3 ? 'Не удалось получить координаты вовремя. Нажми ещё раз.'
        : 'Не удалось определить местоположение. Проверь разрешение и GPS.');
    }, { enableHighAccuracy: true, timeout: 25000, maximumAge: 0 });
  };

  const disableSharing = async () => {
    if (watchRef.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null;
    try {
      await apiFetch('/api/friends/location', { method: 'POST', body: JSON.stringify({ enabled: false }) });
      setSharing(false); setMessage('Передача геопозиции выключена'); await loadFriends();
    } catch (err: any) {
      setMessage(err?.message || 'Не получилось выключить передачу. Попробуй ещё раз.');
    }
  };

  useEffect(() => { friendsRef.current = friends; }, [friends]);
  useEffect(() => { loadFriends(); const timer = window.setInterval(loadFriends, 15000); return () => window.clearInterval(timer); }, [loadFriends]);
  useEffect(() => {
    if (!sharing || !navigator.geolocation) return;
    watchRef.current = navigator.geolocation.watchPosition(sendPosition, err => {
      setMessage(err.code === 1 ? 'Разрешение на геолокацию отозвано.' : 'Не удалось обновить геопозицию.');
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
    return () => {
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    };
  }, [sharing, sendPosition]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
    catch { setMessage('3D-графика не поддерживается этим браузером.'); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, Math.max(.1, host.clientWidth / Math.max(1, host.clientHeight)), .1, 100);
    camera.position.set(0, 0, 5.0); cameraRef.current = camera;
    const group = new THREE.Group(); globeRef.current = group; scene.add(group);
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.58, 96, 64),
      new THREE.MeshPhongMaterial({ color: 0x102d50, shininess: 24, specular: new THREE.Color('#5ba9e8') })
    );
    group.add(sphere);
    const wire = new THREE.Mesh(
      new THREE.SphereGeometry(1.592, 48, 32),
      new THREE.MeshBasicMaterial({ color: 0x48bfff, wireframe: true, transparent: true, opacity: .09 })
    );
    group.add(wire);
    group.add(new THREE.Mesh(new THREE.SphereGeometry(1.66, 64, 48), new THREE.MeshBasicMaterial({
      color: 0x268cff, transparent: true, opacity: .075, side: THREE.BackSide,
    })));
    scene.add(new THREE.AmbientLight(0x9abfff, 1.25));
    const light = new THREE.PointLight(0x72caff, 44); light.position.set(3, 2, 4); scene.add(light);
    const starGeo = new THREE.BufferGeometry(); const starPositions: number[] = [];
    for (let i = 0; i < 1100; i++) {
      const r = 7 + Math.random() * 18, a = Math.random() * Math.PI * 2, z = Math.random() * 2 - 1, q = Math.sqrt(1 - z * z);
      starPositions.push(r * q * Math.cos(a), r * z, r * q * Math.sin(a));
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0x9bcfff, size: .022, transparent: true, opacity: .72 })));
    const markers = new THREE.Group(); markerGroupRef.current = markers; group.add(markers);

    const rebuildMarkers = () => {
      markers.clear();
      friendsRef.current.forEach(friend => {
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: avatarTexture(friend), transparent: true, depthWrite: false }));
        sprite.position.copy(xyz(friend.latitude, friend.longitude, 1.64));
        sprite.scale.set(.22, .22, 1);
        sprite.userData.friendId = friend.id;
        markers.add(sprite);
        const halo = new THREE.Mesh(new THREE.RingGeometry(.12, .145, 40), new THREE.MeshBasicMaterial({ color: 0x58ddff, side: THREE.DoubleSide, transparent: true, opacity: .8 }));
        halo.position.copy(xyz(friend.latitude, friend.longitude, 1.625));
        halo.lookAt(halo.position.clone().multiplyScalar(2));
        halo.userData.friendId = friend.id;
        markers.add(halo);
      });
    };
    rebuildMarkers();

    let dragging = false, moved = false, lastX = 0, lastY = 0, pinchDistance = 0;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const zoom = (delta: number) => { camera.position.z = THREE.MathUtils.clamp(camera.position.z + delta, 2.05, 9); };
    const downFn = (e: PointerEvent) => {
      pointerMap.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointerMap.current.size === 1) { dragging = true; moved = false; lastX = e.clientX; lastY = e.clientY; }
      if (pointerMap.current.size === 2) {
        const pts = Array.from(pointerMap.current.values());
        pinchDistance = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        dragging = false;
      }
      try { renderer.domElement.setPointerCapture(e.pointerId); } catch {}
    };
    const moveFn = (e: PointerEvent) => {
      if (!pointerMap.current.has(e.pointerId)) return;
      pointerMap.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointerMap.current.size >= 2) {
        const pts = Array.from(pointerMap.current.values());
        const distance = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (pinchDistance) zoom((pinchDistance - distance) * .012);
        pinchDistance = distance; moved = true; return;
      }
      if (!dragging) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
      group.rotation.y += dx * .006;
      group.rotation.x = THREE.MathUtils.clamp(group.rotation.x + dy * .004, -1.25, 1.25);
      lastX = e.clientX; lastY = e.clientY;
    };
    const upFn = (e: PointerEvent) => {
      pointerMap.current.delete(e.pointerId);
      if (pointerMap.current.size < 2) pinchDistance = 0;
      if (pointerMap.current.size === 0) {
        if (!moved) {
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          const hit = raycaster.intersectObjects(markers.children, false)[0];
          const id = hit?.object.userData.friendId;
          const friend = friendsRef.current.find(item => item.id === id);
          if (friend) {
            setSelected(friend);
            const phi = (90 - friend.latitude) * Math.PI / 180;
            const theta = (friend.longitude + 180) * Math.PI / 180;
            group.rotation.y = -theta;
            group.rotation.x = THREE.MathUtils.clamp(phi - Math.PI / 2, -1, 1);
            zoom(-.65);
          }
        }
        dragging = false;
      }
    };
    const wheelFn = (e: WheelEvent) => { e.preventDefault(); zoom(e.deltaY * .006); };
    renderer.domElement.addEventListener('pointerdown', downFn);
    renderer.domElement.addEventListener('pointermove', moveFn);
    renderer.domElement.addEventListener('pointerup', upFn);
    renderer.domElement.addEventListener('pointercancel', upFn);
    renderer.domElement.addEventListener('wheel', wheelFn, { passive: false });
    let raf = 0;
    const animate = () => { raf = requestAnimationFrame(animate); if (!dragging) group.rotation.y += .00022; renderer.render(scene, camera); };
    animate();
    const resize = () => {
      if (!host.clientWidth || !host.clientHeight) return;
      camera.aspect = host.clientWidth / host.clientHeight; camera.updateProjectionMatrix();
      renderer.setSize(host.clientWidth, host.clientHeight);
    };
    const observer = new ResizeObserver(resize); observer.observe(host);
    return () => {
      cancelAnimationFrame(raf); observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', downFn);
      renderer.domElement.removeEventListener('pointermove', moveFn);
      renderer.domElement.removeEventListener('pointerup', upFn);
      renderer.domElement.removeEventListener('pointercancel', upFn);
      renderer.domElement.removeEventListener('wheel', wheelFn);
      markers.children.forEach(obj => {
        const mat = (obj as THREE.Sprite | THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach(m => { if ('map' in m && (m as THREE.SpriteMaterial).map) (m as THREE.SpriteMaterial).map!.dispose(); m.dispose(); });
        else { if ('map' in mat && (mat as THREE.SpriteMaterial).map) (mat as THREE.SpriteMaterial).map!.dispose(); mat.dispose(); }
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
      });
      renderer.dispose(); sphere.geometry.dispose(); (sphere.material as THREE.Material).dispose();
      wire.geometry.dispose(); (wire.material as THREE.Material).dispose();
      if (host.contains(renderer.domElement)) host.removeChild(renderer.domElement);
      globeRef.current = null; markerGroupRef.current = null; cameraRef.current = null;
    };
  }, []);

  useEffect(() => {
    const markers = markerGroupRef.current;
    if (!markers) return;
    markers.clear();
    friends.forEach(friend => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: avatarTexture(friend), transparent: true, depthWrite: false }));
      sprite.position.copy(xyz(friend.latitude, friend.longitude, 1.64));
      sprite.scale.set(.22, .22, 1); sprite.userData.friendId = friend.id; markers.add(sprite);
      const halo = new THREE.Mesh(new THREE.RingGeometry(.12, .145, 40), new THREE.MeshBasicMaterial({ color: 0x58ddff, side: THREE.DoubleSide, transparent: true, opacity: .8 }));
      halo.position.copy(xyz(friend.latitude, friend.longitude, 1.625)); halo.lookAt(halo.position.clone().multiplyScalar(2));
      halo.userData.friendId = friend.id; markers.add(halo);
    });
  }, [friends]);

  const ago = (value: string) => {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(value.endsWith('Z') ? value : value + 'Z').getTime()) / 60000));
    return mins < 1 ? 'только что' : mins < 60 ? mins + ' мин. назад' : Math.floor(mins / 60) + ' ч. назад';
  };

  return (
    <section className="fixed inset-0 z-40 overflow-hidden bg-[#020611] text-white" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(20,74,130,.24),transparent_58%)]" />
      <div ref={mountRef} className="absolute inset-0 touch-none" />
      <div className="pointer-events-none absolute left-5 top-[max(22px,env(safe-area-inset-top))] z-10">
        <div className="text-[10px] font-bold tracking-[.34em] text-cyan-200/55">NEX ORBIT</div>
        <div className="mt-1 text-sm font-semibold tracking-wide text-white/85">FRIENDS</div>
      </div>
      {sharing ? (
        <div className="absolute right-4 top-[max(18px,env(safe-area-inset-top))] z-20 flex items-center gap-2 rounded-full border border-emerald-300/20 bg-black/40 px-3 py-2 backdrop-blur-xl">
          <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_10px_#34d399]" />
          <span className="text-[11px] text-emerald-100">Геопозиция включена</span>
          <button onClick={disableSharing} aria-label="Выключить геолокацию" className="ml-1 rounded-full p-1 text-white/70"><X className="h-3.5 w-3.5" /></button>
        </div>
      ) : (
        <div className="absolute bottom-[max(28px,env(safe-area-inset-bottom))] left-5 right-5 z-20 flex flex-col items-center gap-3">
          {message && <p className="max-w-sm rounded-2xl bg-black/55 px-4 py-2 text-center text-xs text-rose-200 backdrop-blur-xl">{message}</p>}
          <button disabled={busy} onClick={enableSharing} className="flex min-h-14 w-full max-w-sm items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 px-6 text-sm font-bold shadow-[0_12px_45px_rgba(0,130,255,.28)] disabled:opacity-60">
            <LocateFixed className="h-5 w-5" />{busy ? 'Определяем местоположение…' : 'Включить геолокацию'}
          </button>
          <p className="flex items-center gap-1 text-[10px] text-white/45"><ShieldCheck className="h-3 w-3" /> Только взаимные контакты • можно выключить в любой момент</p>
        </div>
      )}
      {selected && (
        <div className="absolute bottom-0 left-0 right-0 z-30 rounded-t-[30px] border-t border-white/10 bg-[#0a1221]/95 px-5 pb-[max(22px,env(safe-area-inset-bottom))] pt-4 shadow-[0_-20px_70px_rgba(0,0,0,.5)] backdrop-blur-2xl">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
          <div className="flex items-center gap-3">
            <Avatar name={selected.full_name} src={selected.avatar_url} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-base font-bold">{selected.full_name}</div>
              <div className="text-xs text-slate-400">@{selected.username} · {ago(selected.updated_at)}</div>
            </div>
            <button onClick={() => onOpenProfile(selected.id)} className="rounded-full bg-white/10 p-3 text-cyan-200" aria-label="Профиль"><UserRound className="h-5 w-5" /></button>
            <button onClick={() => setSelected(null)} className="rounded-full bg-white/10 p-3 text-white/70" aria-label="Закрыть"><X className="h-5 w-5" /></button>
          </div>
          <div className="mt-4 flex items-center justify-between gap-3">
            <div className="text-xs font-semibold text-white/55">Реакции и стикеры</div>
            <div className="flex items-center gap-2">
              {['❤️', '🔥', '😂', '👍', '✨', '🚀', '🥳'].map(item => (
                <button key={item} onClick={() => setReaction(item)} className={'flex h-10 w-10 items-center justify-center rounded-xl text-xl transition ' + (reaction === item ? 'bg-cyan-400/20 ring-1 ring-cyan-300/50' : 'bg-white/[.06]')}>{item}</button>
              ))}
            </div>
          </div>
          {reaction && <div className="mt-2 text-right text-[11px] text-cyan-200">Выбрана реакция {reaction}</div>}
        </div>
      )}
      {!selected && friends.length > 0 && (
        <div className="absolute bottom-[max(26px,env(safe-area-inset-bottom))] left-0 right-0 z-10 flex justify-center">
          <div className="flex max-w-[92vw] items-center gap-2 overflow-x-auto rounded-full border border-white/10 bg-black/35 px-3 py-2 backdrop-blur-xl">
            {friends.map(friend => (
              <button key={friend.id} onClick={() => {
                setSelected(friend);
                const group = globeRef.current;
                if (group) {
                  const phi = (90 - friend.latitude) * Math.PI / 180;
                  const theta = (friend.longitude + 180) * Math.PI / 180;
                  group.rotation.y = -theta;
                  group.rotation.x = THREE.MathUtils.clamp(phi - Math.PI / 2, -1, 1);
                  if (cameraRef.current) cameraRef.current.position.z = Math.max(2.6, cameraRef.current.position.z - .5);
                }
              }} className="shrink-0 rounded-full ring-2 ring-cyan-300/30"><Avatar name={friend.full_name} src={friend.avatar_url} size="md" /></button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
