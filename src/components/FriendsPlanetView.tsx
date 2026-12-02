import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { apiFetch } from '../lib/api';
import { Avatar } from './Avatar';
import type { SelfUser } from '../types';
import { Crosshair, LocateFixed, MapPin, Navigation, RefreshCw, ShieldCheck, Users, X } from 'lucide-react';

type FriendLocation = {
  id: number; full_name: string; username: string; avatar_url: string;
  latitude: number; longitude: number; accuracy: number; updated_at: string;
};

type Props = { currentUser: SelfUser; onOpenProfile: (id: number) => void };

function makeGlobeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048; canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 1024);
  grad.addColorStop(0, '#07152c'); grad.addColorStop(.5, '#102a49'); grad.addColorStop(1, '#050d20');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 2048, 1024);
  ctx.strokeStyle = 'rgba(95,190,255,.19)'; ctx.lineWidth = 2;
  for (let x=0; x<=2048; x+=128) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,1024); ctx.stroke(); }
  for (let y=0; y<=1024; y+=64) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(2048,y); ctx.stroke(); }
  // Soft, abstract continent-like land masses: a decorative globe, not a navigation map.
  ctx.fillStyle = 'rgba(38,118,137,.34)';
  const shapes = [
    [[260,220],[390,150],[520,190],[570,300],[500,390],[430,480],[350,420],[300,330]],
    [[520,520],[610,560],[650,700],[590,850],[520,760],[490,630]],
    [[900,180],[1040,130],[1170,210],[1120,320],[1010,350],[930,290]],
    [[980,390],[1110,410],[1190,560],[1130,760],[1030,850],[970,660],[920,500]],
    [[1350,190],[1510,160],[1660,260],[1590,390],[1450,370],[1370,290]],
    [[1510,530],[1650,500],[1750,620],[1680,760],[1540,720]]
  ];
  for (const pts of shapes) { ctx.beginPath(); pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y)); ctx.closePath(); ctx.fill(); }
  return new THREE.CanvasTexture(canvas);
}

function xyz(lat: number, lon: number, radius: number) {
  const phi = (90-lat) * Math.PI/180, theta = (lon+180) * Math.PI/180;
  return new THREE.Vector3(-radius*Math.sin(phi)*Math.cos(theta), radius*Math.cos(phi), radius*Math.sin(phi)*Math.sin(theta));
}

export function FriendsPlanetView({ currentUser, onOpenProfile }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const globeRef = useRef<THREE.Group | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const watchRef = useRef<number | null>(null);
  const [friends, setFriends] = useState<FriendLocation[]>([]);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Включи геолокацию, чтобы появиться на планете');
  const [selected, setSelected] = useState<FriendLocation | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const loadFriends = useCallback(async () => {
    try {
      const data = await apiFetch<{sharingEnabled:boolean;friends:FriendLocation[]}>('/api/friends/locations');
      setFriends(data.friends || []);
      setSharing(Boolean(data.sharingEnabled));
      const own = await apiFetch<any>('/api/contacts');
      // The endpoint's own sharing state is authoritative; last own timestamp is intentionally not exposed.
      void own;
    } catch { setMessage('Не удалось загрузить друзей. Проверь подключение.'); }
  }, []);

  const sendPosition = useCallback(async (pos: GeolocationPosition) => {
    try {
      await apiFetch('/api/friends/location', { method:'POST', body: JSON.stringify({
        enabled:true, latitude:pos.coords.latitude, longitude:pos.coords.longitude, accuracy:pos.coords.accuracy
      }) });
      setLastUpdated(new Date().toISOString());
      setMessage('Твоя геопозиция обновляется');
      await loadFriends();
    } catch { setMessage('Не удалось сохранить геопозицию'); }
  }, [loadFriends]);

  const enableSharing = () => {
    if (!navigator.geolocation) { setMessage('Геолокация не поддерживается этим браузером'); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(async pos => {
      await sendPosition(pos);
      setSharing(true); setBusy(false);
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = navigator.geolocation.watchPosition(sendPosition, () => setMessage('Нет доступа к геолокации'), { enableHighAccuracy:true, maximumAge:10000, timeout:20000 });
    }, err => {
      setBusy(false);
      setMessage(err.code === 1 ? 'Разреши доступ к геолокации в настройках браузера' : 'Не удалось определить местоположение');
    }, { enableHighAccuracy:true, timeout:20000, maximumAge:0 });
  };

  const disableSharing = async () => {
    if (watchRef.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null;
    try { await apiFetch('/api/friends/location', { method:'POST', body:JSON.stringify({enabled:false}) }); }
    finally { setSharing(false); setMessage('Передача геопозиции выключена'); await loadFriends(); }
  };

  useEffect(() => { loadFriends(); const timer=window.setInterval(loadFriends,15000); return ()=>window.clearInterval(timer); }, [loadFriends]);
  useEffect(() => () => { if (watchRef.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchRef.current); }, []);

  useEffect(() => {
    const host=mountRef.current; if(!host) return;
    let renderer:THREE.WebGLRenderer;
    try { renderer=new THREE.WebGLRenderer({antialias:true,alpha:true}); } catch { return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
    renderer.setSize(host.clientWidth,host.clientHeight);
    renderer.setClearColor(0x000000,0);
    host.appendChild(renderer.domElement);
    const scene=new THREE.Scene();
    const camera=new THREE.PerspectiveCamera(38,host.clientWidth/host.clientHeight,.1,100);
    camera.position.set(0,0,5.3);
    const group=new THREE.Group(); globeRef.current=group; scene.add(group);
    const sphere=new THREE.Mesh(new THREE.SphereGeometry(1.55,96,64),new THREE.MeshPhongMaterial({map:makeGlobeTexture(),shininess:18,specular:new THREE.Color('#4384bd')}));
    group.add(sphere);
    const atmosphere=new THREE.Mesh(new THREE.SphereGeometry(1.62,64,48),new THREE.MeshBasicMaterial({color:0x268cff,transparent:true,opacity:.075,side:THREE.BackSide}));
    group.add(atmosphere);
    const ambient=new THREE.AmbientLight(0x9abfff,1.2); scene.add(ambient);
    const light=new THREE.PointLight(0x72caff,42); light.position.set(3,2,4); scene.add(light);
    const starGeo=new THREE.BufferGeometry(); const positions=[];
    for(let i=0;i<900;i++){ const r=7+Math.random()*18, a=Math.random()*Math.PI*2, z=Math.random()*2-1, q=Math.sqrt(1-z*z); positions.push(r*q*Math.cos(a),r*z,r*q*Math.sin(a)); }
    starGeo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    scene.add(new THREE.Points(starGeo,new THREE.PointsMaterial({color:0x9bcfff,size:.025,transparent:true,opacity:.7})));
    const markerGroup=new THREE.Group(); group.add(markerGroup);
    const rebuildMarkers=()=>{
      markerGroup.clear();
      friends.forEach(friend=>{
        const p=xyz(friend.latitude,friend.longitude,1.59);
        const dot=new THREE.Mesh(new THREE.SphereGeometry(.035,16,16),new THREE.MeshBasicMaterial({color:0x65e5ff}));
        dot.position.copy(p); markerGroup.add(dot);
        const ring=new THREE.Mesh(new THREE.RingGeometry(.055,.075,32),new THREE.MeshBasicMaterial({color:0x65e5ff,side:THREE.DoubleSide,transparent:true,opacity:.8}));
        ring.position.copy(p.clone().multiplyScalar(1.012)); ring.lookAt(p.clone().multiplyScalar(2)); markerGroup.add(ring);
      });
    };
    rebuildMarkers();
    let down=false,px=0,py=0,dragged=false;
    const downFn=(e:PointerEvent)=>{down=true;px=e.clientX;py=e.clientY;dragged=false;renderer.domElement.setPointerCapture(e.pointerId);};
    const moveFn=(e:PointerEvent)=>{if(!down)return;const dx=e.clientX-px,dy=e.clientY-py;if(Math.abs(dx)+Math.abs(dy)>2)dragged=true;group.rotation.y+=dx*.006;group.rotation.x=Math.max(-1.1,Math.min(1.1,group.rotation.x+dy*.004));px=e.clientX;py=e.clientY;};
    const upFn=()=>{down=false;};
    const wheelFn=(e:WheelEvent)=>{camera.position.z=Math.max(3.2,Math.min(8,camera.position.z+e.deltaY*.003));};
    renderer.domElement.addEventListener('pointerdown',downFn);renderer.domElement.addEventListener('pointermove',moveFn);renderer.domElement.addEventListener('pointerup',upFn);renderer.domElement.addEventListener('pointercancel',upFn);renderer.domElement.addEventListener('wheel',wheelFn,{passive:true});
    let frame=0,raf=0;
    const animate=()=>{raf=requestAnimationFrame(animate);if(!down)group.rotation.y+=.00055;renderer.render(scene,camera);};
    animate();
    const resize=()=>{if(!host.clientWidth||!host.clientHeight)return;camera.aspect=host.clientWidth/host.clientHeight;camera.updateProjectionMatrix();renderer.setSize(host.clientWidth,host.clientHeight);};
    const observer=new ResizeObserver(resize);observer.observe(host);
    rendererRef.current=renderer;
    return ()=>{cancelAnimationFrame(raf);observer.disconnect();renderer.domElement.removeEventListener('pointerdown',downFn);renderer.domElement.removeEventListener('pointermove',moveFn);renderer.domElement.removeEventListener('pointerup',upFn);renderer.domElement.removeEventListener('pointercancel',upFn);renderer.domElement.removeEventListener('wheel',wheelFn);renderer.dispose();sphere.geometry.dispose();(sphere.material as THREE.Material).dispose();host.removeChild(renderer.domElement);globeRef.current=null;};
  }, [friends]);

  const focusFriend=(friend:FriendLocation)=>{setSelected(friend);const group=globeRef.current;if(group){const phi=(90-friend.latitude)*Math.PI/180,theta=(friend.longitude+180)*Math.PI/180;group.rotation.y=-theta;group.rotation.x=Math.max(-1,Math.min(1,phi-Math.PI/2));}};
  const ago=(value:string)=>{const mins=Math.max(0,Math.floor((Date.now()-new Date(value+'Z').getTime())/60000));return mins<1?'только что':mins<60?mins+' мин. назад':Math.floor(mins/60)+' ч. назад';};

  return <section className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#030711] text-white">
    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_40%,rgba(20,74,130,.25),transparent_62%)]"/>
    <header className="relative z-10 flex items-center justify-between px-5 pt-5">
      <div><p className="text-[10px] font-bold uppercase tracking-[.35em] text-cyan-300/70">NEX • SOCIAL ORBIT</p><h1 className="mt-1 text-2xl font-black tracking-tight">Friends<span className="text-cyan-300">.</span></h1><p className="text-xs text-slate-400">{friends.length} друзей делятся геопозицией</p></div>
      <button onClick={()=>onOpenProfile(currentUser.id)} className="rounded-full ring-2 ring-cyan-300/20"><Avatar name={currentUser.full_name} src={currentUser.avatar_url} size="md" decoration={currentUser.avatar_decoration}/></button>
    </header>
    <div className="relative min-h-[280px] flex-1">
      <div ref={mountRef} className="absolute inset-0 touch-none"/>
      <div className="pointer-events-none absolute left-4 top-5 rounded-full border border-white/10 bg-white/[.06] px-3 py-1.5 text-[10px] tracking-wide text-cyan-100/70 backdrop-blur">3D PLANET • DRAG TO ROTATE</div>
      <div className="pointer-events-none absolute bottom-4 right-4 flex items-center gap-2 text-[10px] text-slate-500"><Crosshair className="h-3.5 w-3.5"/> Свободное вращение</div>
    </div>
    <div className="relative z-10 space-y-3 rounded-t-[28px] border-t border-white/10 bg-[#0b1221]/95 px-4 pb-[max(18px,env(safe-area-inset-bottom))] pt-4 shadow-[0_-20px_60px_rgba(0,0,0,.4)] backdrop-blur-xl">
      <div className="flex items-center justify-between gap-3"><div className="flex items-center gap-2"><span className={'h-2 w-2 rounded-full '+(sharing?'bg-emerald-400 shadow-[0_0_12px_#34d399]':'bg-slate-500')}/><span className="text-xs font-semibold text-slate-200">{sharing?'Геопозиция включена':'Геопозиция выключена'}</span></div><button onClick={loadFriends} className="rounded-full border border-white/10 p-2 text-slate-400"><RefreshCw className="h-4 w-4"/></button></div>
      <button disabled={busy} onClick={sharing?disableSharing:enableSharing} className={'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold transition active:scale-[.98] disabled:opacity-50 '+(sharing?'border border-rose-300/20 bg-rose-400/10 text-rose-200':'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-lg shadow-blue-950/40')}>
        {sharing?<X className="h-4 w-4"/>:<LocateFixed className="h-4 w-4"/>}{busy?'Определяем местоположение…':sharing?'Выключить передачу':'Включить мою геолокацию'}
      </button>
      <p className="text-center text-[10px] leading-relaxed text-slate-500"><ShieldCheck className="mr-1 inline h-3 w-3 text-emerald-400"/>{message}. Доступна только взаимным контактам NEX. При закрытии сайта останется последняя точка.</p>
      {friends.length>0&&<div className="space-y-2"><div className="flex items-center gap-2 text-xs font-bold text-slate-300"><Users className="h-4 w-4 text-cyan-300"/> Друзья на планете</div><div className="flex gap-2 overflow-x-auto pb-1">{friends.map(friend=><button key={friend.id} onClick={()=>focusFriend(friend)} className={'flex min-w-[125px] items-center gap-2 rounded-2xl border p-2 text-left '+(selected?.id===friend.id?'border-cyan-300/50 bg-cyan-300/10':'border-white/10 bg-white/[.04]')}><Avatar name={friend.full_name} src={friend.avatar_url} size="sm"/><span className="min-w-0"><span className="block truncate text-xs font-bold">{friend.full_name}</span><span className="block text-[10px] text-slate-500">{ago(friend.updated_at)}</span></span></button>)}</div></div>}
      {selected&&<div className="flex items-center justify-between rounded-xl border border-cyan-300/15 bg-cyan-300/[.06] px-3 py-2"><span className="text-xs text-cyan-100">{selected.full_name} • последняя точка {ago(selected.updated_at)}</span><button onClick={()=>onOpenProfile(selected.id)} className="text-xs font-bold text-cyan-300">Профиль</button></div>}
      {friends.length===0&&<div className="rounded-xl border border-white/5 bg-white/[.025] px-3 py-3 text-center text-xs text-slate-500">Пока никто из взаимных контактов не включил передачу геолокации</div>}
    </div>
  </section>;
}
