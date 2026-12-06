import { Canvas, useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import type { ThemeId } from "@/lib/catalog";
import { computeAutoFitCamera, measureFurnitureBoundingBox, PREVIEW_CAMERA_OVERRIDES } from "./FurniturePreview";
import { FurnitureModel, STARTER_PALETTE } from "./Models";

function SnapshotStage({
  targetKey,
  furnitureId,
  themeId,
  onCapture,
}: {
  targetKey: string;
  furnitureId: string;
  themeId: ThemeId;
  onCapture: (key: string, dataUrl: string) => void;
}) {
  const modelGroupRef = useRef<THREE.Group>(null);
  const pedestalRef = useRef<THREE.Mesh>(null);
  const capturedKeyRef = useRef<string | null>(null);

  useFrame(({ gl, scene, camera }) => {
    if (capturedKeyRef.current === targetKey) return;
    const group = modelGroupRef.current;
    if (!group || group.children.length === 0) return;

    group.position.set(0, 0, 0);
    const box = measureFurnitureBoundingBox(group);
    if (box.isEmpty()) return;

    const boxSize = new THREE.Vector3();
    const boxCenter = new THREE.Vector3();
    box.getSize(boxSize);
    box.getCenter(boxCenter);

    group.position.set(-boxCenter.x, -box.min.y, -boxCenter.z);
    group.updateMatrixWorld(true);

    // Tighter 13% margin for crisp shop card thumbnails
    const fit = computeAutoFitCamera(
      [boxSize.x, boxSize.y, boxSize.z],
      1,
      34,
      0.13,
      PREVIEW_CAMERA_OVERRIDES[furnitureId],
    );
    const d = fit.distance;
    const cosEl = Math.cos(fit.elevationRad);
    const sinEl = Math.sin(fit.elevationRad);
    const sinAz = Math.sin(fit.azimuthRad);
    const cosAz = Math.cos(fit.azimuthRad);

    if (pedestalRef.current) {
      const padScale = Math.max(0.32, fit.radiusXZ * 1.05);
      pedestalRef.current.scale.set(padScale, 1, padScale);
      pedestalRef.current.updateMatrixWorld(true);
    }

    camera.position.set(
      d * cosEl * sinAz,
      fit.targetY + d * sinEl,
      d * cosEl * cosAz,
    );
    camera.near = Math.max(0.02, d * 0.04);
    camera.far = Math.max(50, d * 10);
    camera.lookAt(0, fit.targetY, 0);
    camera.updateProjectionMatrix();
    scene.updateMatrixWorld(true);

    gl.render(scene, camera);
    const dataUrl = gl.domElement.toDataURL("image/png");
    capturedKeyRef.current = targetKey;
    onCapture(targetKey, dataUrl);
  });

  return (
    <>
      <ambientLight intensity={0.85} />
      <hemisphereLight args={["#fffaf2", "#ecd5be", 0.7]} />
      <directionalLight position={[2.8, 4.8, 3.6]} intensity={1.65} color="#fff4e2" />
      <directionalLight position={[-2.4, 2.2, 1.8]} intensity={0.75} color="#ffe8d8" />

      {/* Soft studio pedestal disc */}
      <mesh ref={pedestalRef} position={[0, -0.006, 0]}>
        <cylinderGeometry args={[1, 1.03, 0.012, 36]} />
        <meshStandardMaterial color={STARTER_PALETTE.cream} roughness={0.92} />
      </mesh>

      <group key={targetKey} ref={modelGroupRef}>
        <FurnitureModel id={furnitureId} themeId={themeId} />
      </group>
    </>
  );
}

/**
 * Single shared offscreen 3D snapshot canvas.
 * Renders one FurnitureModel (for a given themeId) at a time into a cached PNG data URL and unmounts once all thumbnails are baked,
 * avoiding 16 simultaneous real-time WebGL canvases.
 */
export default function FurnitureThumbnailBaker({
  targetKey,
  furnitureId,
  themeId,
  onCapture,
}: {
  targetKey: string;
  furnitureId: string;
  themeId: ThemeId;
  onCapture: (key: string, dataUrl: string) => void;
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed -left-[9999px] -top-[9999px] h-44 w-44 overflow-hidden opacity-0"
    >
      <Canvas
        gl={{ preserveDrawingBuffer: true, alpha: true, antialias: true }}
        camera={{ position: [1.5, 1.2, 2.0], fov: 34 }}
        dpr={2}
      >
        <SnapshotStage
          targetKey={targetKey}
          furnitureId={furnitureId}
          themeId={themeId}
          onCapture={onCapture}
        />
      </Canvas>
    </div>
  );
}
