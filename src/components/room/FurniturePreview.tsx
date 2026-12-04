import { ContactShadows, Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { ThemeId } from "@/lib/catalog";
import { FurnitureModel, STARTER_PALETTE } from "./Models";

export interface AutoFitCameraResult {
  /** Vertical center of the bounding box in meters (after bottom is aligned to y = 0) */
  targetY: number;
  /** Horizontal bounding cylinder radius for 360-degree Y-axis rotation */
  radiusXZ: number;
  /** Camera distance from target [0, targetY, 0] that guarantees 15~20% margin on all 4 sides */
  distance: number;
  /** Minimum zoom distance tailored to furniture size */
  minDistance: number;
  /** Maximum zoom distance tailored to furniture size */
  maxDistance: number;
  /** Initial camera elevation angle in radians */
  elevationRad: number;
  /** Initial camera azimuth angle in radians */
  azimuthRad: number;
}

/** Optional per-furniture preview camera angle overrides so 1-person themed chairs show rich front-diagonal quarter-view depth. */
export const PREVIEW_CAMERA_OVERRIDES: Record<string, { elevationRad?: number; azimuthRad?: number }> = {
  bunnybeanbag: { elevationRad: 0.28, azimuthRad: 0.56 },
  bearbeanbag: { elevationRad: 0.28, azimuthRad: 0.56 },
  leafchair: { elevationRad: 0.28, azimuthRad: 0.56 },
};

/**
 * Computes the exact camera framing from a 3D model's Bounding Box size [width, height, depth]
 * and the viewport aspect ratio (width / height).
 *
 * Guarantees ~18% margin (within the 15~20% specification) on top, bottom, left, and right
 * across a full 360-degree horizontal rotation, accounting for perspective foreshortening of the front-most edge.
 */
export function computeAutoFitCamera(
  boxSize: [number, number, number],
  aspect: number,
  fovDeg = 36,
  marginRatio = 0.18,
  angleOverride?: { elevationRad?: number; azimuthRad?: number },
): AutoFitCameraResult {
  const w = Math.max(0.15, boxSize[0]);
  const rawH = Math.max(0.005, boxSize[1]);
  const h = Math.max(0.06, rawH);
  const d = Math.max(0.15, boxSize[2]);

  const targetY = rawH / 2;
  const halfH = h / 2;
  // Outer horizontal radius so 360° rotation never clips corners
  const radiusXZ = Math.hypot(w, d) / 2;

  // Use a slightly higher elevation angle for flat items (like rug/cushion) and a balanced 20° angle for tall/standard furniture
  const elevationRad = angleOverride?.elevationRad ?? (h < 0.22 ? 0.58 : 0.35);
  const azimuthRad = angleOverride?.azimuthRad ?? 0.64; // ~36.7° 3/4 front-side view

  const sinEl = Math.sin(elevationRad);
  const cosEl = Math.cos(elevationRad);

  // Projected half-height and half-width perpendicular to the camera ray across 360° Y rotation
  const projectedHalfHeight = halfH * cosEl + radiusXZ * sinEl;
  const projectedHalfWidth = radiusXZ;

  // Front-most depth offset toward the camera in perspective projection
  const frontDepthOffset = halfH * sinEl + radiusXZ * cosEl;

  // Usable viewport fraction after reserving marginRatio (default 18%) on each side
  const clampedMargin = Math.min(0.3, Math.max(0.1, marginRatio));
  const usableFraction = Math.max(0.35, 1 - clampedMargin * 2);

  const safeAspect = Number.isFinite(aspect) && aspect > 0.1 ? aspect : 1;
  const halfFovV = (fovDeg * Math.PI) / 360;
  const tanHalfFovV = Math.max(0.1, Math.tan(halfFovV));
  const tanHalfFovH = Math.max(0.1, safeAspect * tanHalfFovV);

  const distVertical = projectedHalfHeight / (usableFraction * tanHalfFovV) + frontDepthOffset;
  const distHorizontal = projectedHalfWidth / (usableFraction * tanHalfFovH) + frontDepthOffset;
  const distance = Math.max(distVertical, distHorizontal, 0.9);

  return {
    targetY,
    radiusXZ,
    distance,
    minDistance: distance * 0.52,
    maxDistance: distance * 1.85,
    elevationRad,
    azimuthRad,
  };
}

/** Measures only visible mesh geometries inside the furniture group (ignoring lights/helpers). */
export function measureFurnitureBoundingBox(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const tempBox = new THREE.Box3();
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        tempBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        box.union(tempBox);
      }
    }
  });
  return box;
}

function AutoFitScene({
  furnitureId,
  themeId,
}: {
  furnitureId: string;
  themeId: ThemeId;
}) {
  const { camera, size } = useThree();
  const modelGroupRef = useRef<THREE.Group>(null);
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const lastFurnitureIdRef = useRef<string | null>(null);
  const measuredSizeRef = useRef<[number, number, number]>([1, 1, 1]);

  const [fit, setFit] = useState<AutoFitCameraResult>(() =>
    computeAutoFitCamera([1.2, 1.0, 1.0], 1, 36, 0.18),
  );

  // 1. Measure actual 3D model Bounding Box whenever furnitureId or themeId changes
  useLayoutEffect(() => {
    const group = modelGroupRef.current;
    if (!group) return;

    // Reset offset before measuring local bounding box in world units
    group.position.set(0, 0, 0);
    const box = measureFurnitureBoundingBox(group);
    if (!box.isEmpty()) {
      const boxSize = new THREE.Vector3();
      const boxCenter = new THREE.Vector3();
      box.getSize(boxSize);
      box.getCenter(boxCenter);

      // Center model horizontally at (0, 0) and rest bottom at y = 0
      group.position.set(-boxCenter.x, -box.min.y, -boxCenter.z);
      group.updateMatrixWorld(true);
      measuredSizeRef.current = [boxSize.x, boxSize.y, boxSize.z];
    } else {
      measuredSizeRef.current = [1, 1, 1];
    }

    const aspect = size.width > 0 && size.height > 0 ? size.width / size.height : 1;
    const nextFit = computeAutoFitCamera(
      measuredSizeRef.current,
      aspect,
      36,
      0.18,
      PREVIEW_CAMERA_OVERRIDES[furnitureId],
    );
    setFit(nextFit);

    const d = nextFit.distance;
    const isSameFurniture = lastFurnitureIdRef.current === `${furnitureId}:${themeId}`;

    if (isSameFurniture && controlsRef.current) {
      // Viewport resized while viewing the same item: keep current orbit angle, adjust distance & bounds
      const dir = camera.position
        .clone()
        .sub(controlsRef.current.target)
        .normalize();
      if (dir.lengthSq() < 0.001) {
        dir.set(0.5, 0.35, 0.78).normalize();
      }
      camera.position.set(
        dir.x * d,
        nextFit.targetY + dir.y * d,
        dir.z * d,
      );
    } else {
      // Switched to a new furniture item: start from the ideal 3/4 front-side elevation
      const cosEl = Math.cos(nextFit.elevationRad);
      const sinEl = Math.sin(nextFit.elevationRad);
      const sinAz = Math.sin(nextFit.azimuthRad);
      const cosAz = Math.cos(nextFit.azimuthRad);

      camera.position.set(
        d * cosEl * sinAz,
        nextFit.targetY + d * sinEl,
        d * cosEl * cosAz,
      );
    }

    camera.near = Math.max(0.02, d * 0.04);
    camera.far = Math.max(50, d * 10);
    camera.lookAt(0, nextFit.targetY, 0);
    camera.updateProjectionMatrix();

    if (controlsRef.current) {
      controlsRef.current.target.set(0, nextFit.targetY, 0);
      controlsRef.current.minDistance = nextFit.minDistance;
      controlsRef.current.maxDistance = nextFit.maxDistance;
      controlsRef.current.update();
    }
    lastFurnitureIdRef.current = `${furnitureId}:${themeId}`;
  }, [furnitureId, themeId, camera, size.width, size.height]);

  const padRadius = Math.max(0.38, fit.radiusXZ * 1.12);

  return (
    <>
      {/* Subtle circular studio turntable floor pad proportional to the furniture footprint */}
      <mesh position={[0, -0.005, 0]} receiveShadow>
        <cylinderGeometry args={[padRadius, padRadius * 1.03, 0.01, 48]} />
        <meshStandardMaterial color={STARTER_PALETTE.ivory} roughness={0.92} />
      </mesh>
      <mesh position={[0, -0.012, 0]}>
        <cylinderGeometry args={[padRadius * 1.04, padRadius * 1.06, 0.006, 48]} />
        <meshStandardMaterial color={STARTER_PALETTE.cream} roughness={0.9} />
      </mesh>

      {/* Actual 3D furniture model centered by its Bounding Box */}
      <group key={`${furnitureId}-${themeId}`} ref={modelGroupRef}>
        <FurnitureModel id={furnitureId} themeId={themeId} />
      </group>

      <ContactShadows
        position={[0, 0.001, 0]}
        opacity={0.26}
        scale={Math.max(1.4, padRadius * 2.6)}
        blur={2.2}
        far={Math.max(1.5, fit.targetY * 2.4)}
      />

      <OrbitControls
        ref={controlsRef}
        target={[0, fit.targetY, 0]}
        enablePan={false}
        enableRotate
        enableZoom
        minDistance={fit.minDistance}
        maxDistance={fit.maxDistance}
        minPolarAngle={0.15}
        maxPolarAngle={Math.PI / 2 - 0.02}
      />
    </>
  );
}

export interface FurniturePreviewProps {
  furnitureId: string;
  themeId?: ThemeId | undefined;
}

/**
 * Reusable 3D furniture preview canvas using the exact in-room FurnitureModel.
 * Automatically measures the 3D Bounding Box and adjusts camera distance & zoom bounds
 * so no furniture (including tall items like wardrobe, bookshelf, indoor tree, partition, fullmirror, lamp) is ever clipped.
 */
export default function FurniturePreview({
  furnitureId,
  themeId = "basic",
}: FurniturePreviewProps) {
  return (
    <Canvas shadows camera={{ position: [1.8, 1.4, 2.4], fov: 36 }} dpr={[1, 2]}>
      {/* Warm miniature studio lighting matching the personal room */}
      <ambientLight intensity={0.65} />
      <directionalLight
        position={[3.0, 5.2, 3.8]}
        intensity={1.55}
        color="#fff4e4"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <directionalLight position={[-2.6, 2.4, -2.2]} intensity={0.55} color="#ffe4d6" />
      <Environment resolution={64}>
        <Lightformer intensity={1.35} position={[0, 5, 0]} scale={[10, 10, 1]} rotation-x={Math.PI / 2} color="#fff3e0" />
        <Lightformer intensity={0.75} position={[4, 2, 4]} scale={[8, 2, 1]} color="#ffffff" />
      </Environment>
      <hemisphereLight args={["#fff9f0", "#f0d9c4", 0.55]} />

      <AutoFitScene furnitureId={furnitureId} themeId={themeId} />
    </Canvas>
  );
}
