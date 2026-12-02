import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { GiftModelType } from '../types';

interface Gift3DCanvasProps {
  modelType?: GiftModelType | string;
  rarity?: string;
  accentColor?: string;
  secondaryColor?: string;
  materialFinish?: string;
  backdropStyle?: string;
  animationType?: string;
  upgradeLevel?: number;
  isOpened?: boolean;
  isOpening?: boolean;
  size?: 'sm' | 'md' | 'lg';
  interactive?: boolean;
  showGlassCase?: boolean;
  className?: string;
}

const RARITY_COLORS: Record<string, string> = {
  common: '#94A3B8',
  rare: '#06B6D4',
  epic: '#8B5CF6',
  legendary: '#F59E0B',
  limited: '#F43F5E',
};

const BACKDROP_STYLES: Record<string, string> = {
  'violet-nebula': 'radial-gradient(circle at 50% 35%, rgba(124,58,237,0.22), rgba(10,12,18,0.96) 74%)',
  'cyan-aurora': 'radial-gradient(circle at 50% 35%, rgba(6,182,212,0.22), rgba(8,14,24,0.96) 74%)',
  'golden-vault': 'radial-gradient(circle at 50% 35%, rgba(245,158,11,0.22), rgba(16,12,8,0.96) 74%)',
  'obsidian-starfield': 'radial-gradient(circle at 50% 35%, rgba(148,163,184,0.16), rgba(7,9,13,0.98) 74%)',
  'crimson-velvet': 'radial-gradient(circle at 50% 35%, rgba(244,63,94,0.22), rgba(18,9,14,0.96) 74%)',
  'emerald-prism': 'radial-gradient(circle at 50% 35%, rgba(16,185,129,0.22), rgba(8,16,14,0.96) 74%)',
  'prismatic-halo': 'radial-gradient(circle at 50% 35%, rgba(168,85,247,0.25), rgba(6,182,212,0.12) 45%, rgba(9,11,18,0.97) 78%)',
};

const _vec3 = new THREE.Vector3();

function buildGiftCollectibleGroup(
  modelType: string,
  primaryHex: string,
  secondaryHex: string,
  rarityHex: string,
  materialFinish: string,
  upgradeLevel: number
): { collectible: THREE.Group; innerPivot: THREE.Group; glowCoreMat: THREE.MeshStandardMaterial } {
  const collectible = new THREE.Group();
  const innerPivot = new THREE.Group();
  collectible.add(innerPivot);

  const accentColor = new THREE.Color(primaryHex);
  const secondaryColor = new THREE.Color(secondaryHex || rarityHex);
  const rarityColor = new THREE.Color(rarityHex);
  const finishLower = (materialFinish || '').toLowerCase();

  const isObsidian = finishLower.includes('obsidian') || finishLower.includes('matte');
  const isHolo =
    upgradeLevel >= 2 || finishLower.includes('holo') || finishLower.includes('iridescent') || finishLower.includes('diamond') || finishLower.includes('aurora');
  const isGold = finishLower.includes('gold') || finishLower.includes('platinum') || finishLower.includes('sovereign');

  const brushedGold = new THREE.MeshPhysicalMaterial({
    color: isGold ? 0xf5d061 : 0xd4af37,
    metalness: 0.94,
    roughness: isObsidian ? 0.34 : 0.16,
    anisotropy: 0.8,
    clearcoat: 0.65,
    iridescence: upgradeLevel >= 3 ? 0.55 : 0,
  });

  const titaniumMat = new THREE.MeshPhysicalMaterial({
    color: isObsidian ? 0x161922 : 0x262b38,
    metalness: isObsidian ? 0.55 : 0.86,
    roughness: isObsidian ? 0.48 : 0.28,
    clearcoat: isObsidian ? 0.25 : 0.5,
  });

  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    metalness: isGold ? 0.68 : isObsidian ? 0.35 : 0.14,
    roughness: isObsidian ? 0.32 : 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    iridescence: isHolo ? 1.0 : 0.6,
    iridescenceIOR: 1.38,
    emissive: accentColor.clone().multiplyScalar(0.18 + upgradeLevel * 0.05),
  });

  const secondaryMat = new THREE.MeshPhysicalMaterial({
    color: secondaryColor,
    metalness: 0.45,
    roughness: 0.14,
    clearcoat: 0.9,
    iridescence: isHolo ? 0.85 : 0.3,
  });

  const glowCoreMat = new THREE.MeshStandardMaterial({
    color: rarityColor,
    emissive: rarityColor,
    emissiveIntensity: 1.05 + upgradeLevel * 0.22,
    roughness: 0.22,
    metalness: 0.12,
  });

  // 1. Luxury stepped pedestal base (grounded at y=0)
  const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.15, 0.14, 48), titaniumMat);
  baseDisc.position.y = 0.07;
  baseDisc.castShadow = true;
  baseDisc.receiveShadow = true;
  collectible.add(baseDisc);

  const rimRing = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.032, 16, 48), brushedGold);
  rimRing.rotation.x = Math.PI / 2;
  rimRing.position.y = 0.15;
  collectible.add(rimRing);

  const plinthStep = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.9, 0.12, 32), titaniumMat);
  plinthStep.position.y = 0.2;
  plinthStep.castShadow = true;
  collectible.add(plinthStep);

  const accentCollar = new THREE.Mesh(new THREE.TorusGeometry(0.77, 0.022, 12, 40), glowCoreMat);
  accentCollar.rotation.x = Math.PI / 2;
  accentCollar.position.y = 0.265;
  collectible.add(accentCollar);

  if (upgradeLevel >= 1) {
    const tierRing = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.015, 10, 48), secondaryMat);
    tierRing.rotation.x = Math.PI / 2;
    tierRing.position.y = 0.21;
    collectible.add(tierRing);
  }
  if (upgradeLevel >= 2) {
    const haloAscent = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.014, 10, 48), brushedGold);
    haloAscent.position.y = 0.88;
    haloAscent.rotation.x = Math.PI * 0.4;
    haloAscent.rotation.y = Math.PI * 0.22;
    innerPivot.add(haloAscent);
  }

  innerPivot.position.y = 0.28;

  // 2. Hero model built from 3-12 distinct parts across all 12 collectible types
  const m = modelType || 'prism';
  if (m === 'lotus') {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, 0.22, 16), brushedGold);
    stem.position.y = 0.11;
    innerPivot.add(stem);

    for (let i = 0; i < 6; i++) {
      const petal = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.65, 5), crystalMat);
      const angle = (i / 6) * Math.PI * 2;
      petal.position.set(Math.cos(angle) * 0.34, 0.42, Math.sin(angle) * 0.34);
      petal.rotation.z = -Math.cos(angle) * 0.55;
      petal.rotation.x = Math.sin(angle) * 0.55;
      petal.castShadow = true;
      innerPivot.add(petal);
    }

    for (let i = 0; i < 5; i++) {
      const innerPetal = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.54, 4), i % 2 === 0 ? secondaryMat : brushedGold);
      const angle = (i / 5) * Math.PI * 2 + 0.3;
      innerPetal.position.set(Math.cos(angle) * 0.16, 0.58, Math.sin(angle) * 0.16);
      innerPetal.rotation.z = -Math.cos(angle) * 0.28;
      innerPetal.rotation.x = Math.sin(angle) * 0.28;
      innerPivot.add(innerPetal);
    }

    const heartGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), glowCoreMat);
    heartGem.position.y = 0.68;
    innerPivot.add(heartGem);
  } else if (m === 'crown') {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.5, 0.26, 24, 1, true), brushedGold);
    band.material.side = THREE.DoubleSide;
    band.position.y = 0.22;
    innerPivot.add(band);

    const cushion = new THREE.Mesh(new THREE.SphereGeometry(0.46, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), crystalMat);
    cushion.position.y = 0.24;
    innerPivot.add(cushion);

    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.5, 6), brushedGold);
      spire.position.set(Math.cos(angle) * 0.52, 0.5, Math.sin(angle) * 0.52);
      spire.castShadow = true;
      innerPivot.add(spire);

      const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), glowCoreMat);
      jewel.position.set(Math.cos(angle) * 0.52, 0.78, Math.sin(angle) * 0.52);
      innerPivot.add(jewel);
    }

    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), secondaryMat);
    finial.position.y = 0.85;
    innerPivot.add(finial);
  } else if (m === 'helmet') {
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.08, 16, 32), brushedGold);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.14;
    innerPivot.add(collar);

    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.54, 28, 24), titaniumMat);
    shell.position.y = 0.58;
    shell.castShadow = true;
    innerPivot.add(shell);

    const visor = new THREE.Mesh(
      new THREE.SphereGeometry(0.555, 24, 18, -Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.25, Math.PI * 0.42),
      crystalMat
    );
    visor.rotation.y = Math.PI * 0.5;
    visor.position.y = 0.58;
    innerPivot.add(visor);

    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.26, 0.72), brushedGold);
    crest.position.set(0, 1.02, -0.05);
    innerPivot.add(crest);

    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.42, 8), glowCoreMat);
    antenna.position.set(0.48, 0.86, -0.1);
    innerPivot.add(antenna);
  } else if (m === 'rose') {
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.02, 0),
      new THREE.Vector3(-0.08, 0.35, 0.04),
      new THREE.Vector3(0.04, 0.68, -0.02),
    ]);
    const stem = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 20, 0.045, 10, false), brushedGold);
    innerPivot.add(stem);

    for (const side of [-1, 1]) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), titaniumMat);
      leaf.scale.set(1.4, 0.22, 0.7);
      leaf.position.set(side * 0.2, 0.35 + side * 0.05, 0);
      leaf.rotation.z = side * 0.45;
      innerPivot.add(leaf);
    }

    for (let layer = 0; layer < 5; layer++) {
      const angle = (layer / 5) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), crystalMat);
      petal.scale.set(0.95, 1.25, 0.38);
      petal.position.set(Math.cos(angle) * 0.2, 0.76, Math.sin(angle) * 0.2);
      petal.rotation.y = -angle + Math.PI / 2;
      petal.rotation.x = 0.28;
      innerPivot.add(petal);
    }

    const core = new THREE.Mesh(new THREE.DodecahedronGeometry(0.17, 0), glowCoreMat);
    core.position.y = 0.8;
    innerPivot.add(core);
  } else if (m === 'trophy') {
    const cupStem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 0.28, 16), titaniumMat);
    cupStem.position.y = 0.15;
    innerPivot.add(cupStem);

    const cupPoints = [
      new THREE.Vector2(0.14, 0.28),
      new THREE.Vector2(0.42, 0.5),
      new THREE.Vector2(0.48, 0.92),
      new THREE.Vector2(0.42, 0.96),
      new THREE.Vector2(0.35, 0.56),
      new THREE.Vector2(0.08, 0.32),
    ];
    const chalice = new THREE.Mesh(new THREE.LatheGeometry(cupPoints, 32), brushedGold);
    chalice.castShadow = true;
    innerPivot.add(chalice);

    for (const side of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.04, 12, 24, Math.PI * 1.2), brushedGold);
      handle.position.set(side * 0.46, 0.68, 0);
      handle.rotation.z = side === 1 ? -Math.PI * 0.6 : Math.PI * 0.4;
      innerPivot.add(handle);
    }

    const starCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), crystalMat);
    starCrystal.position.y = 1.02;
    innerPivot.add(starCrystal);
  } else if (m === 'lantern') {
    const frameBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.1, 6), titaniumMat);
    frameBottom.position.y = 0.08;
    innerPivot.add(frameBottom);

    const coreGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 1), glowCoreMat);
    coreGlow.position.y = 0.52;
    innerPivot.add(coreGlow);

    const lanternGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.66, 6), crystalMat);
    lanternGlass.position.y = 0.52;
    innerPivot.add(lanternGlass);

    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 8), brushedGold);
      strut.position.set(Math.cos(angle) * 0.35, 0.52, Math.sin(angle) * 0.35);
      innerPivot.add(strut);
    }

    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.28, 6), brushedGold);
    roof.position.y = 0.96;
    innerPivot.add(roof);
  } else if (m === 'orb') {
    const cradle = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 14, 40), brushedGold);
    cradle.position.y = 0.58;
    cradle.rotation.x = Math.PI * 0.28;
    innerPivot.add(cradle);

    const cradle2 = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.03, 14, 40), secondaryMat);
    cradle2.position.y = 0.58;
    cradle2.rotation.y = Math.PI * 0.35;
    cradle2.rotation.x = -Math.PI * 0.25;
    innerPivot.add(cradle2);

    const coreOrb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), crystalMat);
    coreOrb.position.y = 0.58;
    coreOrb.castShadow = true;
    innerPivot.add(coreOrb);

    const innerStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), glowCoreMat);
    innerStar.position.y = 0.58;
    innerPivot.add(innerStar);
  } else if (m === 'ring') {
    const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.14, 24), titaniumMat);
    cushion.position.y = 0.08;
    innerPivot.add(cushion);

    const ringBand = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.08, 20, 48), brushedGold);
    ringBand.position.y = 0.48;
    ringBand.castShadow = true;
    innerPivot.add(ringBand);

    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.11, 0.18, 6), brushedGold);
    gallery.position.y = 0.88;
    innerPivot.add(gallery);

    const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.27, 0), crystalMat);
    diamond.scale.set(1.05, 0.92, 1.05);
    diamond.position.y = 1.02;
    diamond.castShadow = true;
    innerPivot.add(diamond);

    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const microGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), secondaryMat);
      microGem.position.set(Math.cos(angle) * 0.22, 0.94, Math.sin(angle) * 0.22);
      innerPivot.add(microGem);
    }
  } else if (m === 'rocket') {
    const hullPoints = [
      new THREE.Vector2(0.0, 0.18),
      new THREE.Vector2(0.2, 0.22),
      new THREE.Vector2(0.32, 0.5),
      new THREE.Vector2(0.28, 0.84),
      new THREE.Vector2(0.14, 1.08),
      new THREE.Vector2(0.0, 1.24),
    ];
    const fuselage = new THREE.Mesh(new THREE.LatheGeometry(hullPoints, 28), titaniumMat);
    fuselage.castShadow = true;
    innerPivot.add(fuselage);

    const noseCone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.36, 24), crystalMat);
    noseCone.position.y = 1.06;
    innerPivot.add(noseCone);

    const portholeFrame = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 12, 24), brushedGold);
    portholeFrame.position.set(0, 0.68, 0.29);
    innerPivot.add(portholeFrame);

    const portholeGlass = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 16), secondaryMat);
    portholeGlass.position.set(0, 0.68, 0.25);
    innerPivot.add(portholeGlass);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.26), crystalMat);
      fin.position.set(Math.cos(a) * 0.32, 0.34, Math.sin(a) * 0.32);
      fin.rotation.y = -a + Math.PI / 2;
      innerPivot.add(fin);
    }

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.28, 12), glowCoreMat);
    flame.rotation.x = Math.PI;
    flame.position.y = 0.08;
    innerPivot.add(flame);
  } else if (m === 'crystal_heart') {
    const heartShape = new THREE.Shape();
    heartShape.moveTo(0, -0.35);
    heartShape.bezierCurveTo(0.45, -0.05, 0.5, 0.38, 0.22, 0.45);
    heartShape.bezierCurveTo(0.06, 0.48, 0, 0.32, 0, 0.26);
    heartShape.bezierCurveTo(0, 0.32, -0.06, 0.48, -0.22, 0.45);
    heartShape.bezierCurveTo(-0.5, 0.38, -0.45, -0.05, 0, -0.35);

    const heartGeo = new THREE.ExtrudeGeometry(heartShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.1,
      bevelSize: 0.08,
      bevelSegments: 4,
    });
    heartGeo.center();
    const heartMesh = new THREE.Mesh(heartGeo, crystalMat);
    heartMesh.position.y = 0.64;
    heartMesh.castShadow = true;
    innerPivot.add(heartMesh);

    const cradleRing = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.03, 14, 48), brushedGold);
    cradleRing.position.y = 0.64;
    cradleRing.rotation.x = Math.PI * 0.22;
    innerPivot.add(cradleRing);

    const gemHeart = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), glowCoreMat);
    gemHeart.position.set(0, 0.65, 0.18);
    innerPivot.add(gemHeart);
  } else if (m === 'phoenix') {
    const crestPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.22, 0.56, 12), brushedGold);
    crestPillar.position.y = 0.32;
    innerPivot.add(crestPillar);

    const chestGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), crystalMat);
    chestGem.position.y = 0.66;
    chestGem.scale.set(0.85, 1.35, 0.85);
    innerPivot.add(chestGem);

    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.quadraticCurveTo(0.42, 0.14, 0.72, 0.58);
    wingShape.quadraticCurveTo(0.42, 0.42, 0.16, 0.28);
    wingShape.quadraticCurveTo(0.32, 0.12, 0, -0.08);
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.05,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2,
    });

    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(wingGeo, side === 1 ? brushedGold : secondaryMat);
      wing.position.set(side * 0.1, 0.56, -0.04);
      wing.scale.set(side, 1, 1);
      wing.rotation.y = side * -0.22;
      wing.castShadow = true;
      innerPivot.add(wing);
    }

    const crownPlume = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.38, 6), glowCoreMat);
    crownPlume.position.y = 1.06;
    innerPivot.add(crownPlume);
  } else {
    // Default 'prism' — multi-faceted aurora diamond prism
    const cradlePoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.32, 0.0),
      new THREE.Vector2(0.18, 0.16),
      new THREE.Vector2(0.44, 0.26),
      new THREE.Vector2(0.0, 0.26),
    ];
    const cradle = new THREE.Mesh(new THREE.LatheGeometry(cradlePoints, 8), brushedGold);
    innerPivot.add(cradle);

    const mainPrism = new THREE.Mesh(new THREE.OctahedronGeometry(0.44, 0), crystalMat);
    mainPrism.scale.set(0.86, 1.35, 0.86);
    mainPrism.position.y = 0.66;
    mainPrism.castShadow = true;
    innerPivot.add(mainPrism);

    const innerHeart = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), glowCoreMat);
    innerHeart.position.y = 0.66;
    innerPivot.add(innerHeart);

    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.025, 14, 48), secondaryMat);
    haloRing.position.y = 0.66;
    haloRing.rotation.x = Math.PI * 0.34;
    haloRing.rotation.y = Math.PI * 0.15;
    innerPivot.add(haloRing);
  }

  return { collectible, innerPivot, glowCoreMat };
}

export const Gift3DCanvas: React.FC<Gift3DCanvasProps> = ({
  modelType = 'prism',
  rarity = 'rare',
  accentColor = '#8B5CF6',
  secondaryColor = '#22D3EE',
  materialFinish = 'Sapphire Crystal',
  backdropStyle = 'violet-nebula',
  animationType = 'spin',
  upgradeLevel = 0,
  isOpened = true,
  isOpening = false,
  size = 'lg',
  interactive = true,
  showGlassCase = true,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const stateRef = useRef({ isOpened, isOpening, animationType });
  stateRef.current = { isOpened, isOpening, animationType };

  const heightClass = size === 'sm' ? 'h-40' : size === 'md' ? 'h-60' : 'h-72 sm:h-80';
  const stageBackdrop = BACKDROP_STYLES[backdropStyle] || BACKDROP_STYLES['violet-nebula'];

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || '');
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(180, container.clientWidth || 320);
    const height = Math.max(160, container.clientHeight || 280);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    const rarityHex = RARITY_COLORS[rarity] || accentColor || '#8B5CF6';

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40);
    camera.position.set(0, 1.55, 3.65);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.78, 0);
    controls.enablePan = false;
    controls.enableZoom = interactive;
    controls.enableRotate = interactive;
    controls.minDistance = 2.4;
    controls.maxDistance = 5.4;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.autoRotate = !isSoftwareGl;
    controls.autoRotateSpeed = 1.4;
    controls.update();

    // 3-point warm/cool studio rig
    const hemi = new THREE.HemisphereLight(0xc7d2fe, 0x0f172a, 0.88);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1e0, 2.25);
    keyLight.position.set(3.2, 5.2, 3.6);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 14;
      keyLight.shadow.camera.left = -2.2;
      keyLight.shadow.camera.right = 2.2;
      keyLight.shadow.camera.top = 2.5;
      keyLight.shadow.camera.bottom = -2.2;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(new THREE.Color(secondaryColor || rarityHex), 1.95);
    rimLight.position.set(-3.4, 2.4, -3.0);
    scene.add(rimLight);

    // Soft radial contact shadow plane directly below pedestal
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sCtx = shadowCanvas.getContext('2d');
    if (sCtx) {
      const grad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
      grad.addColorStop(0, 'rgba(0,0,0,0.68)');
      grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 128, 128);
    }
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    shadowTex.colorSpace = THREE.SRGBColorSpace;
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(2.7, 2.7),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.72 })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.01;
    scene.add(shadowPlane);

    const { collectible, innerPivot, glowCoreMat } = buildGiftCollectibleGroup(
      modelType,
      accentColor,
      secondaryColor,
      rarityHex,
      materialFinish,
      upgradeLevel
    );
    scene.add(collectible);

    // Outer frosted glass bell dome display case (depthWrite: false, renderOrder: 8)
    let glassDome: THREE.Mesh | null = null;
    if (showGlassCase) {
      const domePoints = [
        new THREE.Vector2(0.96, 0.14),
        new THREE.Vector2(0.96, 1.38),
        new THREE.Vector2(0.88, 1.66),
        new THREE.Vector2(0.64, 1.88),
        new THREE.Vector2(0.32, 2.02),
        new THREE.Vector2(0.0, 2.06),
      ];
      const domeMat = new THREE.MeshPhysicalMaterial({
        color: 0xe2e8f0,
        metalness: 0.04,
        roughness: 0.08,
        transmission: isSoftwareGl ? 0 : 0.85,
        transparent: true,
        opacity: isSoftwareGl ? 0.24 : 0.36,
        ior: 1.5,
        clearcoat: 1.0,
        depthWrite: false,
      });
      glassDome = new THREE.Mesh(new THREE.LatheGeometry(domePoints, 36), domeMat);
      glassDome.renderOrder = 8;
      collectible.add(glassDome);
    }

    // Wrapped Sealed Gift Sleeve/Box shown before opening
    const sealedBoxGroup = new THREE.Group();
    const boxBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.92, 1.15),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(accentColor),
        metalness: 0.35,
        roughness: 0.32,
        clearcoat: 0.7,
      })
    );
    boxBody.position.y = 0.68;
    sealedBoxGroup.add(boxBody);

    const ribbonMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      metalness: 0.85,
      roughness: 0.22,
    });
    const ribbonX = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.94, 0.18), ribbonMat);
    ribbonX.position.y = 0.68;
    sealedBoxGroup.add(ribbonX);
    const ribbonZ = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.94, 1.18), ribbonMat);
    ribbonZ.position.y = 0.68;
    sealedBoxGroup.add(ribbonZ);

    const boxLidGroup = new THREE.Group();
    boxLidGroup.position.set(0, 1.15, 0);
    const lidMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.24, 0.2, 1.24),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(rarityHex),
        metalness: 0.45,
        roughness: 0.25,
        clearcoat: 0.8,
      })
    );
    const bowA = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 10, 24), ribbonMat);
    bowA.position.set(0.14, 0.16, 0);
    bowA.rotation.y = Math.PI / 5;
    const bowB = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 10, 24), ribbonMat);
    bowB.position.set(-0.14, 0.16, 0);
    bowB.rotation.y = -Math.PI / 5;
    boxLidGroup.add(lidMesh, bowA, bowB);
    sealedBoxGroup.add(boxLidGroup);
    collectible.add(sealedBoxGroup);

    // Sparkle orbital ring particles via InstancedMesh
    const sparkleCount = 28;
    const sparkleGeo = new THREE.OctahedronGeometry(0.032, 0);
    const sparkleMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(rarityHex) });
    const sparkles = new THREE.InstancedMesh(sparkleGeo, sparkleMat, sparkleCount);
    sparkles.frustumCulled = false;
    const dummy = new THREE.Object3D();
    const sparkleAngles = Array.from({ length: sparkleCount }, (_, i) => ({
      theta: (i / sparkleCount) * Math.PI * 2,
      radius: 0.85 + (i % 4) * 0.14,
      yBase: 0.35 + (i % 6) * 0.24,
      speed: 0.45 + (i % 3) * 0.22,
    }));
    scene.add(sparkles);

    if (!isSoftwareGl) {
      try {
        renderer.compile(scene, camera);
      } catch {}
    }

    let openMix = stateRef.current.isOpened ? 1 : 0;
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    const updateSceneFrame = (dt: number, elapsed: number) => {
      const targetOpen = stateRef.current.isOpened || stateRef.current.isOpening ? 1 : 0;
      openMix = THREE.MathUtils.damp(openMix, targetOpen, 4.2, dt);

      const anim = stateRef.current.animationType || 'spin';
      const baseScale = 0.35 + openMix * 0.65;
      innerPivot.visible = openMix > 0.08;

      if (anim === 'float') {
        innerPivot.scale.setScalar(baseScale);
        innerPivot.position.y = 0.3 + Math.sin(elapsed * 2.3) * 0.075;
        innerPivot.rotation.y += dt * 0.42;
      } else if (anim === 'pulse') {
        const pulse = 1 + Math.sin(elapsed * 3.1) * 0.038;
        innerPivot.scale.setScalar(baseScale * pulse);
        innerPivot.position.y = 0.28 + Math.sin(elapsed * 1.8) * 0.03;
        innerPivot.rotation.y += dt * 0.48;
        glowCoreMat.emissiveIntensity = 1.0 + upgradeLevel * 0.2 + Math.sin(elapsed * 3.1) * 0.45;
      } else if (anim === 'orbit') {
        innerPivot.scale.setScalar(baseScale);
        innerPivot.position.y = 0.29 + Math.sin(elapsed * 1.9) * 0.04;
        innerPivot.rotation.y += dt * 0.72;
        innerPivot.rotation.z = Math.sin(elapsed * 1.3) * 0.08;
      } else if (anim === 'shimmer') {
        innerPivot.scale.setScalar(baseScale);
        innerPivot.position.y = 0.28 + Math.sin(elapsed * 2.6) * 0.04;
        innerPivot.rotation.y += dt * 0.9;
      } else {
        innerPivot.scale.setScalar(baseScale);
        innerPivot.position.y = 0.28 + Math.sin(elapsed * 1.8) * 0.035;
        innerPivot.rotation.y += dt * 0.58;
      }

      sealedBoxGroup.visible = openMix < 0.96;
      const boxScale = Math.max(0.001, 1 - openMix);
      sealedBoxGroup.scale.setScalar(boxScale);
      boxLidGroup.position.y = 1.15 + openMix * 1.5;
      boxLidGroup.rotation.x = -openMix * 0.7;

      for (let i = 0; i < sparkleCount; i++) {
        const s = sparkleAngles[i];
        const a = s.theta + elapsed * s.speed;
        const r = s.radius * (0.88 + openMix * 0.2);
        dummy.position.set(
          Math.cos(a) * r,
          s.yBase + Math.sin(elapsed * 2 + i) * 0.08 + (stateRef.current.isOpening ? 0.18 : 0),
          Math.sin(a) * r
        );
        dummy.rotation.y = elapsed + i;
        dummy.scale.setScalar(openMix > 0.2 ? 0.8 + Math.sin(elapsed * 3 + i) * 0.35 : 0.45);
        dummy.updateMatrix();
        sparkles.setMatrixAt(i, dummy.matrix);
      }
      sparkles.instanceMatrix.needsUpdate = true;

      if (glassDome) {
        glassDome.visible = openMix > 0.45;
      }

      controls.update();
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl?.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      updateSceneFrame(dt, elapsed);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    const onResize = () => {
      if (!container || disposed) return;
      const w = Math.max(180, container.clientWidth);
      const h = Math.max(160, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      scene.traverse((obj) => {
        if ((obj as any).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material?.dispose();
          }
        }
      });
      shadowTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      _vec3.set(0, 0, 0);
    };
  }, [modelType, rarity, accentColor, secondaryColor, materialFinish, upgradeLevel, interactive, showGlassCase]);

  if (webglFailed) {
    return (
      <div
        style={{ background: stageBackdrop }}
        className={`${heightClass} w-full rounded-2xl flex flex-col items-center justify-center border border-white/10 ${className}`}
      >
        <div
          className="w-20 h-20 rounded-2xl flex items-center justify-center border border-white/15 shadow-2xl"
          style={{ background: `radial-gradient(circle, ${accentColor}44, rgba(15,23,42,0.9))` }}
        >
          <span className="font-display font-bold text-lg text-white uppercase">{modelType.slice(0, 2)}</span>
        </div>
        <span className="text-[11px] text-slate-400 mt-2">3D Display Case</span>
      </div>
    );
  }

  return (
    <div
      style={{ background: stageBackdrop }}
      className={`relative w-full ${heightClass} rounded-2xl overflow-hidden border border-white/10 ${className}`}
    >
      <div ref={mountRef} className="w-full h-full touch-none cursor-grab active:cursor-grabbing" />
    </div>
  );
};
