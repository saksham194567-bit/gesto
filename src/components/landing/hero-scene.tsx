"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

/**
 * Isolated emerald hero visual. Loaded lazily on the client only, after the
 * page is interactive, so Three.js never blocks first paint. When WebGL is
 * unavailable or the visitor prefers reduced motion, this component is not
 * mounted and the CSS fallback in HeroVisual remains visible instead.
 */
export function HeroScene() {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    const canvas = renderer.domElement;
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    canvas.setAttribute("aria-hidden", "true");
    mount.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0, 7.4);

    // ── Lighting ────────────────────────────────────────────────────────────
    scene.add(new THREE.AmbientLight(0x1b4d36, 1.6));

    const keyLight = new THREE.PointLight(0x00e676, 110, 40, 2);
    keyLight.position.set(3.2, 2.8, 4.2);
    const rimLight = new THREE.PointLight(0x38bdf8, 55, 40, 2);
    rimLight.position.set(-4.2, -2.4, -1.5);
    const fillLight = new THREE.PointLight(0x8cffb0, 40, 40, 2);
    fillLight.position.set(-2.6, 3.2, 3.4);
    scene.add(keyLight, rimLight, fillLight);

    // ── Crystal core ────────────────────────────────────────────────────────
    const group = new THREE.Group();
    scene.add(group);

    const coreGeometry = new THREE.IcosahedronGeometry(1.5, 1);
    const coreMaterial = new THREE.MeshStandardMaterial({
      color: 0x0a3b25,
      emissive: 0x00a355,
      emissiveIntensity: 0.42,
      metalness: 0.55,
      roughness: 0.2,
      flatShading: true,
      transparent: true,
      opacity: 0.94,
    });
    const core = new THREE.Mesh(coreGeometry, coreMaterial);
    group.add(core);

    const edgeGeometry = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.53, 1));
    const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x8cffb0, transparent: true, opacity: 0.5 });
    const edges = new THREE.LineSegments(edgeGeometry, edgeMaterial);
    group.add(edges);

    const innerGeometry = new THREE.IcosahedronGeometry(0.66, 2);
    const innerMaterial = new THREE.MeshBasicMaterial({ color: 0x8cffb0, transparent: true, opacity: 0.6 });
    const inner = new THREE.Mesh(innerGeometry, innerMaterial);
    group.add(inner);

    // Orbits
    const ring1Geometry = new THREE.TorusGeometry(2.55, 0.014, 8, 180);
    const ring1Material = new THREE.MeshBasicMaterial({ color: 0x8cffb0, transparent: true, opacity: 0.32 });
    const ring1 = new THREE.Mesh(ring1Geometry, ring1Material);
    ring1.rotation.x = Math.PI * 0.42;
    ring1.rotation.y = 0.18;
    group.add(ring1);

    const ring2Geometry = new THREE.TorusGeometry(3.05, 0.01, 8, 180);
    const ring2Material = new THREE.MeshBasicMaterial({ color: 0x00e676, transparent: true, opacity: 0.24 });
    const ring2 = new THREE.Mesh(ring2Geometry, ring2Material);
    ring2.rotation.x = Math.PI * 0.56;
    ring2.rotation.y = -0.42;
    group.add(ring2);

    // Orbiting satellite ideas
    const satelliteGeometry = new THREE.SphereGeometry(0.075, 16, 16);
    const satellitePalette = [0x00e676, 0x8cffb0, 0x38bdf8, 0xffffff, 0x8cffb0, 0x00e676];
    const satellites: { mesh: THREE.Mesh; radius: number; speed: number; phase: number; tilt: number; flatten: number }[] = [];
    for (let i = 0; i < 7; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: satellitePalette[i % satellitePalette.length],
        transparent: true,
        opacity: 0.92,
      });
      const mesh = new THREE.Mesh(satelliteGeometry, material);
      const radius = 2.15 + (i % 4) * 0.32;
      const tilt = 0.35 + (i % 3) * 0.4;
      const flatten = 0.5 + (i % 3) * 0.16;
      const speed = (i % 2 === 0 ? 1 : -1) * (0.24 + (i % 3) * 0.07);
      satellites.push({ mesh, radius, speed, phase: (i / 7) * Math.PI * 2, tilt, flatten });
      group.add(mesh);
    }

    // Dust field
    const particleCount = 520;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i += 1) {
      const r = 3.4 + Math.random() * 5.2;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.72;
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const particleMaterial = new THREE.PointsMaterial({
      color: 0x8cffb0,
      size: 0.038,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const particles = new THREE.Points(particleGeometry, particleMaterial);
    scene.add(particles);

    // ── Interaction ─────────────────────────────────────────────────────────
    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;

    const onPointerMove = (event: PointerEvent) => {
      const rect = mount.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      targetX = ((event.clientX - rect.left) / rect.width - 0.5) * 0.55;
      targetY = ((event.clientY - rect.top) / rect.height - 0.5) * 0.36;
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    // ── Sizing & visibility ─────────────────────────────────────────────────
    const resize = () => {
      const width = mount.clientWidth;
      const height = mount.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (!running) renderer.render(scene, camera);
    };

    let running = true;
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(mount);
    resize();

    let inView = true;
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.01 },
    );
    intersectionObserver.observe(mount);

    // ── Animation loop ──────────────────────────────────────────────────────
    const clock = new THREE.Clock();
    let raf = 0;

    const frame = () => {
      raf = window.requestAnimationFrame(frame);
      if (!inView) return;
      const t = clock.getElapsedTime();
      currentX += (targetX - currentX) * 0.045;
      currentY += (targetY - currentY) * 0.045;

      group.rotation.y = t * 0.16 + currentX;
      group.rotation.x = Math.sin(t * 0.22) * 0.14 + currentY;
      inner.scale.setScalar(1 + Math.sin(t * 1.7) * 0.07);
      innerMaterial.opacity = 0.52 + Math.sin(t * 1.7) * 0.1;
      ring1.rotation.z = t * 0.1;
      ring2.rotation.z = -t * 0.075;

      for (const s of satellites) {
        const a = t * s.speed + s.phase;
        s.mesh.position.set(
          Math.cos(a) * s.radius,
          Math.sin(a) * s.radius * Math.sin(s.tilt) * s.flatten,
          Math.sin(a) * s.radius * Math.cos(s.tilt) * s.flatten,
        );
      }

      particles.rotation.y = -t * 0.028;
      particles.rotation.x = Math.sin(t * 0.08) * 0.08;
      renderer.render(scene, camera);
    };
    raf = window.requestAnimationFrame(frame);

    // ── Cleanup ─────────────────────────────────────────────────────────────
    return () => {
      running = false;
      window.cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointerMove);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      scene.traverse((object) => {
        const candidate = object as THREE.Mesh;
        if (candidate.geometry) candidate.geometry.dispose();
        const material = candidate.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else if (material) material.dispose();
      });
      renderer.dispose();
      if (canvas.parentNode === mount) mount.removeChild(canvas);
    };
  }, []);

  return <div ref={mountRef} className="absolute inset-0" aria-hidden="true" />;
}
