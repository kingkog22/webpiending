import { Canvas } from "@react-three/fiber";
import { ContactShadows, OrbitControls } from "@react-three/drei";
import { FurnitureModel } from "./Models";
import { furnitureById } from "@/lib/catalog";

/** Read-only single-furniture viewer (same FurnitureModel as the rooms); drag to rotate. Camera framed from footprint. */
export default function FurniturePreview({ id }: { id: string }) {
  const fp = furnitureById(id)?.footprint ?? [1, 1];
  const size = Math.max(fp[0], fp[1], 0.3);
  const h = size * 0.5;
  return (
    <Canvas camera={{ position: [0, h + size * 0.6, size * 2.4], fov: 40 }} dpr={[1, 2]}>
      <color attach="background" args={["#fbf5e9"]} />
      <ambientLight intensity={0.9} />
      <directionalLight position={[2, 4, 3]} intensity={1.1} />
      <hemisphereLight args={["#fff8ee", "#f3d9c8", 0.5]} />
      <FurnitureModel id={id} />
      <ContactShadows position={[0, 0.001, 0]} opacity={0.3} scale={size * 3} blur={2.5} />
      <OrbitControls target={[0, h, 0]} enablePan={false} enableZoom={false} minPolarAngle={0.5} maxPolarAngle={Math.PI / 2.1} />
    </Canvas>
  );
}
