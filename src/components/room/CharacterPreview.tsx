import { Canvas } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { Character, type CharacterLook } from "./Character";

/** Same Character model + look data as the rooms; drag to rotate, wheel to zoom. */
export default function CharacterPreview({ look }: { look: CharacterLook }) {
  return (
    <Canvas camera={{ position: [0, 1.1, 2.6], fov: 40 }} dpr={[1, 2]}>
      {/* same warm light setup as the rooms so the preview matches the in-room look */}
      <ambientLight intensity={0.5} />
      <directionalLight position={[2, 4, 3]} intensity={1.6} color="#fff1dc" />
      <Environment resolution={64}>
        <Lightformer intensity={1.5} position={[0, 5, 0]} scale={[10, 10, 1]} rotation-x={Math.PI / 2} color="#fff1dc" />
        <Lightformer intensity={0.8} position={[5, 2, 5]} scale={[10, 2, 1]} color="#ffffff" />
      </Environment>
      <hemisphereLight args={["#fff8ee", "#f3d9c8", 0.5]} />
      {/* preview-only warm front fill: the front-on camera sees faces the room's top-down view never does */}
      <directionalLight position={[0, 1.4, 4]} intensity={1.2} color="#ffdcc2" />
      <Character look={look} />
      <ContactShadows position={[0, 0.01, 0]} opacity={0.3} scale={3} blur={2.5} />
      <OrbitControls target={[0, 0.7, 0]} enablePan={false} minDistance={1.4} maxDistance={4.5} minPolarAngle={0.4} maxPolarAngle={Math.PI / 2} />
    </Canvas>
  );
}
