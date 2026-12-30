import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { AvatarStageHandle } from './AvatarStage';

interface JunoStageProps {
  modelUrl: string;
  onReady?: () => void;
  onError?: (message: string) => void;
}

/**
 * Stage for Juno's own character model.
 *
 * The model is a rigged GLB (Blender armature, baked smooth weighted
 * normals) with four baked clips: idle (loop), wave, bounce, talk.
 * The stage plays idle by default and exposes the same imperative
 * handle as the VRM stage, so the app's wave / gesture buttons drive
 * Juno too. `window.__junoStage.play(name)` is available for the
 * omni wiring and for testing.
 */
export const JunoStage = forwardRef<AvatarStageHandle, JunoStageProps>(function JunoStage(
  { modelUrl, onReady, onError },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const callbacks = useRef({ onReady, onError });
  callbacks.current = { onReady, onError };
  const playRef = useRef<(name: string) => void>(() => {});

  useImperativeHandle(ref, () => ({
    wave: () => playRef.current('wave'),
    gesture: (name) => {
      if (name === 'wave') playRef.current('wave');
      else if (name === 'excited_bounce') playRef.current('bounce');
      else playRef.current('talk');
    },
  }));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.3;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.85;

    const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x1a1408, 2.1);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 3.1);
    key.position.set(2.5, 4, 3);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xfff2df, 1.5);
    fill.position.set(0, 1.5, 5);
    scene.add(fill);
    const uplight = new THREE.DirectionalLight(0xffe9c9, 0.9);
    uplight.position.set(0, 0.2, 4);
    scene.add(uplight);
    const rim = new THREE.DirectionalLight(0x7cf7d4, 1.2);
    rim.position.set(-3, 2, -2.5);
    scene.add(rim);

    const group = new THREE.Group();
    scene.add(group);

    const pointer = new THREE.Vector2(0, 0);
    const pointerTarget = new THREE.Vector2(0, 0);
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointerTarget.set(
        THREE.MathUtils.clamp((event.clientX / Math.max(1, window.innerWidth)) * 2 - 1, -1, 1),
        THREE.MathUtils.clamp((event.clientY / Math.max(1, window.innerHeight)) * 2 - 1, -1, 1)
      );
    };
    const onPointerReset = () => pointerTarget.set(0, 0);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('blur', onPointerReset);

    const resize = () => {
      const w = canvas.clientWidth || 1;
      const h = canvas.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let mixer: THREE.AnimationMixer | null = null;
    const actions = new Map<string, THREE.AnimationAction>();
    let current: THREE.AnimationAction | null = null;

    const playClip = (name: string, once = false) => {
      if (!mixer) return;
      const next = actions.get(name);
      if (!next) return;
      next.reset();
      next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
      next.clampWhenFinished = once;
      next.fadeIn(0.25).play();
      if (current && current !== next) current.fadeOut(0.25);
      current = next;
    };
    playRef.current = (name: string) => playClip(name, name !== 'idle');
    (window as unknown as { __junoStage?: unknown }).__junoStage = {
      play: (name: string) => playRef.current(name),
      clips: () => Array.from(actions.keys()),
    };

    const loader = new GLTFLoader();
    loader.load(
      modelUrl,
      (gltf) => {
        if (disposed) return;
        const model = gltf.scene;
        // Frame: center on origin, base on y=0.
        const box = new THREE.Box3().setFromObject(model);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        model.position.x -= center.x;
        model.position.z -= center.z;
        model.position.y -= box.min.y;
        group.add(model);

        const fitH = size.y * 1.34;
        const dist = fitH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
        camera.position.set(0, size.y * 0.52, dist);
        camera.lookAt(0, size.y * 0.48, 0);

        mixer = new THREE.AnimationMixer(model);
        for (const clip of gltf.animations) {
          actions.set(clip.name, mixer.clipAction(clip));
        }
        (window as unknown as { __junoClips?: string[] }).__junoClips = Array.from(actions.keys());
        mixer.addEventListener('finished', (e) => {
          const done = e.action as THREE.AnimationAction;
          if (done !== actions.get('idle')) playClip('idle');
        });
        if (actions.has('idle')) playClip('idle');
        (window as unknown as { __junoOmniAvatarReady?: boolean }).__junoOmniAvatarReady = true;
        callbacks.current.onReady?.();
      },
      undefined,
      (err) => {
        if (disposed) return;
        callbacks.current.onError?.(err instanceof Error ? err.message : 'Juno model failed to load');
      }
    );

    const clock = new THREE.Clock();
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(clock.getDelta(), 0.05);
      pointer.lerp(pointerTarget, 0.06);
      group.rotation.y = pointer.x * 0.14;
      group.rotation.x = pointer.y * 0.04;
      mixer?.update(dt);
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('blur', onPointerReset);
      mixer?.stopAllAction();
      renderer.dispose();
    };
  }, [modelUrl]);

  return <canvas ref={canvasRef} className="avatar-canvas" aria-hidden="true" />;
});
